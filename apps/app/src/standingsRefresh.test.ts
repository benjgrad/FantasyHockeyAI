import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SeasonForecastView } from '@fha/api';
import { parseRosterStats, parseScoreboard, type Matchup, type Scoreboard } from '@fha/yahoo';
import { getMatchup, getMatchupHistory, type RunContext, type LeagueView } from '@fha/tools';
import { catchUpKey } from './daemon/archiveCatchUp.js';
import { Daemon } from './daemon/daemon.js';
import { executeJob } from './daemon/jobs.js';
import { call, connected, startHarness, type Harness } from './testing.js';

/**
 * D-045, end to end on the harness: when Yahoo's data changes, standings and win probabilities
 * both update with no manual step and their as-of moves; when Yahoo fails, the last good numbers
 * stay, say they are stale, and the failure reaches Ben.
 */
const file = (p: string) => fileURLToPath(new URL(`../../../${p}`, import.meta.url));
const yahoo = (name: string) =>
  (JSON.parse(readFileSync(file(`libs/yahoo/fixtures/${name}.json`), 'utf-8')) as { body: unknown })
    .body;
const WEEK3 = parseScoreboard(yahoo('scoreboard-week3'));
const L = '477.l.48535';
const US = '477.l.48535.t.6';
const asWeek = (sb: Scoreboard, week: number, status = 'postevent'): Scoreboard => ({
  week,
  matchups: sb.matchups.map((m) => ({ ...m, week, status })),
});

let h: Harness;
let d: Daemon;
let userId = '';
let cookie = '';

beforeEach(async () => {
  h = await startHarness();
  cookie = await connected(h);
  userId = h.store.yahooConnections.list()[0]?.userId ?? '';
  // Week 4 is current; weeks 1-2 are final, week 3 has ended but Yahoo has not finalised it.
  h.yahoo.currentWeek = 4;
  for (const w of [1, 2]) h.yahoo.weeks.set(w, asWeek(WEEK3, w));
  h.yahoo.weeks.set(3, asWeek(WEEK3, 3, 'midevent'));
  const week = parseRosterStats(yahoo('roster-stats-week3-t6'));
  const day = parseRosterStats(yahoo('roster-stats-2026-10-13-t6'));
  h.yahoo.rosterStats = (teamKey, at) => ({ ...('week' in at ? week : day), teamKey });
  h.clock.now = new Date('2026-10-19T14:00:00Z'); // Monday 10:00 ET, the day after week 3
  await h.app.services.league.get(userId);
  d = new Daemon(h.app.services, { now: () => h.clock.now });
});

afterEach(async () => {
  await d.stop();
  await h.close();
});

const view = (): LeagueView => {
  const v = h.app.services.league.peek(userId)?.view;
  if (v === undefined) throw new Error('no league');
  return v;
};
const ctx = (): RunContext =>
  ({
    view: view(),
    settings: view().settings,
    store: h.store,
    now: h.clock.now.toISOString(),
  }) as unknown as RunContext;
const history = async () => {
  const r = await getMatchupHistory.execute({}, ctx());
  if (!r.ok) throw new Error(r.error);
  return r.summary ?? '';
};
const matchup = async () => {
  const r = await getMatchup.execute({}, ctx());
  if (!r.ok) throw new Error(r.error);
  return r;
};
const forecast = async () =>
  SeasonForecastView.parse(await (await call(h, '/api/league/forecast', { cookie })).json());
const later = (min: number) => {
  h.clock.now = new Date(h.clock.now.getTime() + min * 60_000);
};
const pull = async (hh: string) => {
  d.enqueue(userId, 'pull', `pull@2026-10-19#${hh}`);
  await d.queue.idle();
};
const weeks = () => h.store.matchupArchive.list(L, 'week').map((r) => r.week);
const archiveRun = () =>
  executeJob(
    { s: h.app.services, now: () => h.clock.now },
    userId,
    'archive',
    new AbortController().signal,
  );

describe('standings follow Yahoo without a manual step', () => {
  it('a pull after Yahoo finalises the week brings it into the standings', async () => {
    await archiveRun(); // the 06:10 run: weeks 1-2 in, week 3 waits
    expect(weeks()).toEqual([1, 2]);
    expect(await history()).toMatch(
      /Standings through week 2 \(archived .*\)\. Week 3 ended and is not in them yet: Yahoo has not made it final/,
    );

    // The hourly pull sees week 3 missing and queues a catch-up archive; still not final.
    later(60);
    await pull('11');
    expect(h.logs.some((l) => l.includes('archive for') && l.includes('catch-up: week 3'))).toBe(
      true,
    );
    expect(weeks()).toEqual([1, 2]);

    // Yahoo makes week 3 final; the next pull (past the retry interval) picks it up.
    h.yahoo.weeks.set(3, asWeek(WEEK3, 3));
    later(60);
    await pull('12');
    expect(weeks()).toEqual([1, 2, 3]);
    const text = await history();
    expect(text).toMatch(/^Standings through week 3 \(archived Oct 19, 12:00 PM ET\)\.$/m);
    expect(text).toContain('Standings over weeks 1, 2, 3');
    expect(text).not.toContain('not in them yet');

    // Up to date: the next pull queues nothing more.
    later(60);
    const reads = h.yahoo.reads.filter((r) => r === 'scoreboard').length;
    await pull('13');
    expect(h.yahoo.reads.filter((r) => r === 'scoreboard').length).toBe(reads + 1); // the pull's own
  });

  it('catch-up attempts are throttled to one per retry interval', async () => {
    await archiveRun();
    later(60);
    await pull('11');
    const marked = h.store.kv.get(catchUpKey(userId));
    expect(marked).toBe(h.clock.now.toISOString());
    later(10); // inside the 55-minute retry interval
    await pull('12');
    expect(h.store.kv.get(catchUpKey(userId))).toBe(marked);
    expect(
      h.logs.filter((l) => l.includes('catch-up: week 3') && l.includes('daemon: archive')),
    ).toHaveLength(1);
  });

  it('repeated and concurrent archive runs write each record once', async () => {
    h.yahoo.weeks.set(3, asWeek(WEEK3, 3));
    await Promise.all([archiveRun(), archiveRun()]);
    await archiveRun();
    const a = h.store.matchupArchive;
    expect(a.list(L, 'week').map((r) => r.week)).toEqual([1, 2, 3]);
    expect(a.list(L, 'teamWeek')).toHaveLength(24);
    expect(a.list(L, 'teamDay')).toHaveLength(21);
  });
});

describe('probabilities follow Yahoo', () => {
  it('a pull after the scores and the roster change recomputes P(win), with the as-of moved', async () => {
    // Week 4 under way: Yahoo's live scoreboard for our matchup.
    const ours = WEEK3.matchups.find((m) => m.teams.some((t) => t.teamKey === US));
    if (ours === undefined) throw new Error('no matchup');
    const live = (us: number): Matchup => ({
      ...ours,
      week: 4,
      weekStart: '2026-10-19',
      weekEnd: '2026-10-25',
      status: 'midevent',
      teams: ours.teams.map((t) => ({
        ...t,
        stats: Object.fromEntries(
          Object.entries(t.stats).map(([k, v]) => [k, t.teamKey === US ? v * us : v]),
        ),
      })),
    });
    h.yahoo.matchup = live(1);
    later(60);
    await pull('11');
    const before = await matchup();
    const f0 = await forecast();
    expect(before.summary).toMatch(/^As of Oct 19, 11:00 AM ET \(Yahoo read\)/);
    expect(f0).toMatchObject({ asOf: '2026-10-19T15:00:00.000Z', stale: false });

    // We pile up counting stats in the evening's games, and four skaters go on IR.
    h.yahoo.matchup = live(3);
    const skaters = view()
      .roster()
      .entries.map((e) => e.player)
      .filter((p) => p.positionType === 'P');
    for (const p of skaters.slice(0, 4)) h.yahoo.status.set(p.playerKey, 'IR');
    later(60);
    await pull('12');

    const after = await matchup();
    expect(after.summary).toMatch(/^As of Oct 19, 12:00 PM ET \(Yahoo read\)/);
    const p = (r: typeof before) =>
      r.ok ? (r.data as { categories: { category: string; pWin: number }[] }).categories : [];
    expect(p(after)).not.toEqual(p(before));
    const f1 = await forecast();
    expect(f1.asOf).toBe('2026-10-19T16:00:00.000Z');
    const us = (f: SeasonForecastView) => f.teams.find((t) => t.us)?.pWinWeek;
    expect(us(f1)).not.toBe(us(f0));
  });
});

describe('a failed refresh is visible', () => {
  it('Yahoo down: the last good probabilities stay, marked stale with their age', async () => {
    const good = await matchup();
    h.yahoo.down = true;
    later(60);
    await pull('11');
    const r = await matchup();
    expect(r.summary).toMatch(
      /^As of Oct 19, 10:00 AM ET \(Yahoo read\)\. STALE: the last Yahoo read failed at Oct 19, 11:00 AM ET/,
    );
    expect(r.ok && good.ok ? r.data : null).toMatchObject({
      stale: true,
      asOf: '2026-10-19T14:00:00.000Z',
    });
    expect(await forecast()).toMatchObject({ asOf: '2026-10-19T14:00:00.000Z', stale: true });
    const status = (await (await call(h, '/api/league/status', { cookie })).json()) as {
      failedAt: string | null;
    };
    expect(status.failedAt).toBe('2026-10-19T15:00:00.000Z');
  });

  it('a failed archive run keeps the last good standings, says STALE, and pushes', async () => {
    await archiveRun();
    h.yahoo.down = true;
    later(60);
    d.enqueue(userId, 'archive', 'archive@2026-10-19#daily');
    await d.queue.idle();
    const text = await history();
    expect(text).toContain('Standings through week 2');
    expect(text).toMatch(
      /STALE: the last archive run failed at Oct 19, 11:00 AM ET \(failed: .*\); these are the last good standings/,
    );
    expect(text).toContain('Standings over weeks 1, 2');
    const pushed = h.store.notifications.unread(userId, 20).filter((n) => n.kind === 'failed');
    expect(pushed.map((n) => n.title)).toEqual(['The archive job failed']);
  });

  it('a week Yahoo never finalises becomes a failed run once overdue', async () => {
    h.clock.now = new Date('2026-10-20T14:00:00Z'); // 34 h after week 3 ended (10-18, 23:59 ET)
    const r = await archiveRun();
    expect(r.status).toBe('failed');
    expect(r.summary).toMatch(
      /^week 3 is still not final in Yahoo 34 h after it ended \(2026-10-18\); standings stop at week 2/,
    );
    expect(weeks()).toEqual([1, 2]); // what was final is still archived
  });
});
