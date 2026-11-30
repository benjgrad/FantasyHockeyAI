import { afterEach, describe, expect, it } from 'vitest';
import { LeagueStatus } from '@fha/api';
import { ConfigError, DEFAULT_FRESHNESS, loadConfig, parsePullHours } from './config.js';
import { PULL_HOURS, pullSlots } from './daemon/schedule.js';
import { call, connected, startHarness, type Harness } from './testing.js';

/** D-045: the refresh cadence and staleness thresholds are configuration, not constants. */
const env = {
  FHA_PUBLIC_URL: 'https://hockey.example.com/',
  FHA_SECRET_KEY: 'k'.repeat(48),
  FHA_ALLOWED_SUBS: 'a',
  FHA_VAPID_FILE: '/nonexistent/web-push.json',
};

let h: Harness | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

describe('freshness config', () => {
  it('defaults to the values that were hard-coded', () => {
    const f = loadConfig(env, '/repo').freshness;
    expect(f).toEqual(DEFAULT_FRESHNESS);
    expect(f.pullHours).toEqual(PULL_HOURS);
    expect(f.snapshotMaxAgeMs).toBe(15 * 60_000);
    expect(f.archiveRetryMs).toBe(55 * 60_000);
    expect(f.standingsOverdueMs).toBe(30 * 3_600_000);
  });

  it('reads every value from the environment', () => {
    const f = loadConfig(
      {
        ...env,
        FHA_PULL_HOURS: '20, 2,20,9',
        FHA_SNAPSHOT_MAX_AGE_MIN: '5',
        FHA_ARCHIVE_RETRY_MIN: '30',
        FHA_STANDINGS_OVERDUE_HOURS: '12',
      },
      '/repo',
    ).freshness;
    expect(f).toEqual({
      pullHours: [2, 9, 20],
      snapshotMaxAgeMs: 5 * 60_000,
      archiveRetryMs: 30 * 60_000,
      standingsOverdueMs: 12 * 3_600_000,
    });
  });

  it('refuses bad values at boot, naming the variable', () => {
    for (const bad of ['25', 'x', ',', '1.5', '-1']) {
      expect(() => parsePullHours(bad)).toThrow(ConfigError);
      expect(() => loadConfig({ ...env, FHA_PULL_HOURS: bad })).toThrow(/FHA_PULL_HOURS/);
    }
    expect(() => loadConfig({ ...env, FHA_SNAPSHOT_MAX_AGE_MIN: '0' })).toThrow(
      /FHA_SNAPSHOT_MAX_AGE_MIN/,
    );
    expect(() => loadConfig({ ...env, FHA_ARCHIVE_RETRY_MIN: 'soon' })).toThrow(
      /FHA_ARCHIVE_RETRY_MIN/,
    );
    expect(() => loadConfig({ ...env, FHA_STANDINGS_OVERDUE_HOURS: '-3' })).toThrow(
      /FHA_STANDINGS_OVERDUE_HOURS/,
    );
  });

  it('the pull schedule follows the configured hours', () => {
    expect(pullSlots('2026-11-30', [2, 20]).map((s) => s.key)).toEqual([
      'pull@2026-11-30#02',
      'pull@2026-11-30#20',
    ]);
    expect(pullSlots('2026-11-30')).toHaveLength(PULL_HOURS.length);
  });

  it('the daemon schedules the configured pull hours', async () => {
    h = await startHarness({ freshness: { pullHours: [3] } });
    await connected(h);
    const { Daemon } = await import('./daemon/daemon.js');
    const d = new Daemon(h.app.services, { now: () => h?.clock.now ?? new Date() });
    await d.queue.stop();
    const userId = h.store.yahooConnections.list()[0]?.userId ?? '';
    const pulls = d.slotsFor(userId, '2026-11-30').filter((s) => s.job === 'pull');
    expect(pulls.map((s) => s.key)).toEqual(['pull@2026-11-30#03']);
  });

  it('the snapshot max age decides when a page sees the data as stale', async () => {
    h = await startHarness({ freshness: { snapshotMaxAgeMs: 2 * 60_000 } });
    const cookie = await connected(h);
    const status = async () =>
      LeagueStatus.parse(await (await call(h as Harness, '/api/league/status', { cookie })).json());
    await h.app.services.league.get(h.store.yahooConnections.list()[0]?.userId ?? '');
    expect((await status()).stale).toBe(false);
    h.clock.now = new Date(h.clock.now.getTime() + 3 * 60_000);
    expect((await status()).stale).toBe(true); // 3 min > the configured 2, < the default 15
  });
});
