import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getGameRows, NhlApiError } from './client.js';
import { mergeGames } from './games.js';

const fixture = (name: string) =>
  (
    JSON.parse(
      readFileSync(new URL(`../fixtures/games-${name}-2026-10-01.json`, import.meta.url), 'utf8'),
    ) as { data: never[] }
  ).data;

describe('per-game rows (recorded 2026-10-01)', () => {
  const pull = mergeGames('20262027', {
    summary: fixture('skater-summary'),
    realtime: fixture('skater-realtime'),
    faceoffs: fixture('skater-faceoffwins'),
    goalies: fixture('goalie-summary'),
  });

  it('merges the four reports into one row per player per game', () => {
    expect(pull.skaters).toHaveLength(6);
    expect(pull.goalies).toHaveLength(4);
    for (const s of pull.skaters) {
      expect(s.season).toBe('20262027');
      expect(s.gameDate).toBe('2026-10-01');
      expect(s.gameId).toBeGreaterThan(2026020000);
      expect(s.toiS).toBeGreaterThan(0);
      expect(s.pts).toBe(s.g + s.a);
    }
    const raw = fixture('skater-realtime') as { playerId: number; hits: number }[];
    const first = pull.skaters[0];
    expect(first?.hit).toBe(raw.find((r) => r.playerId === first?.nhlId)?.hits);
  });

  it('keeps goalie volume so SV% and GAA can be rebuilt', () => {
    for (const g of pull.goalies) {
      expect(g.sv).toBeLessThanOrEqual(g.sa);
      expect(g.ga).toBe(g.sa - g.sv);
      expect(g.toiS).toBeGreaterThan(0);
    }
  });
});

/**
 * A fake stats API that serves `rows` from the `start` offset, at most `cap` a page whatever
 * `limit` asks for, as the live API does since late 2026 (D-046).
 */
function pagedApi(rows: object[], cap: number, total = rows.length) {
  const starts: number[] = [];
  const urls: string[] = [];
  const fetchImpl = ((url: string) => {
    urls.push(url);
    const start = Number(new URL(url).searchParams.get('start'));
    starts.push(start);
    const data = rows.slice(start, start + cap);
    return Promise.resolve(new Response(JSON.stringify({ data, total }), { status: 200 }));
  }) as unknown as typeof fetch;
  return { fetchImpl, starts, urls };
}

const gameRows = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ playerId: 1000 + (i % 25), gameId: Math.floor(i / 25) }));

describe('getGameRows', () => {
  it('asks for the whole window in one sorted per-game request when it fits', async () => {
    const api = pagedApi(gameRows(2), 100);
    const rows = await getGameRows('skater/summary', 'seasonId=1', {
      fetchImpl: api.fetchImpl,
      pageDelayMs: 0,
    });
    expect(rows).toHaveLength(2);
    expect(api.urls).toHaveLength(1);
    expect(api.urls[0]).toContain('isGame=true');
    expect(api.urls[0]).toContain('limit=-1');
    const sort = JSON.parse(new URL(api.urls[0] ?? '').searchParams.get('sort') ?? '[]') as {
      property: string;
    }[];
    expect(sort.map((s) => s.property)).toEqual(['gameId', 'playerId']);
  });

  // Recorded failure, 2026-12-01: "NhlApiError: got 100 of 3708 rows; narrow the window".
  it('pages past a response capped at 100 rows instead of failing', async () => {
    const api = pagedApi(gameRows(250), 100);
    const rows = await getGameRows('skater/summary', 'x', {
      fetchImpl: api.fetchImpl,
      pageDelayMs: 0,
    });
    expect(rows).toHaveLength(250);
    expect(api.starts).toEqual([0, 100, 200]);
  });

  it('keeps a row repeated across pages once', async () => {
    const rows = gameRows(150);
    // An unstable order: page 2 opens with the last 10 rows of page 1, then the 50 still missing.
    const served = [...rows.slice(0, 100), ...rows.slice(90, 150)];
    const api = pagedApi(served, 100, 150);
    const out = await getGameRows('skater/summary', 'x', {
      fetchImpl: api.fetchImpl,
      pageDelayMs: 0,
    });
    expect(out).toHaveLength(150);
    expect(new Set(out.map((r) => `${r.playerId}:${r.gameId}`)).size).toBe(150);
  });

  it('refuses a result short of its total after paging, never returning it partial', async () => {
    const rows = gameRows(150);
    const served = [...rows.slice(0, 100), ...rows.slice(90, 140)]; // 10 lost, 10 repeated
    const api = pagedApi(served, 100, 150);
    await expect(
      getGameRows('skater/summary', 'x', { fetchImpl: api.fetchImpl, pageDelayMs: 0 }),
    ).rejects.toThrow(/got 140 of 150 rows after paging/);
  });

  it('stops with an error when a page comes back empty before the total', async () => {
    const api = pagedApi(gameRows(100), 100, 300);
    await expect(
      getGameRows('skater/summary', 'x', { fetchImpl: api.fetchImpl, pageDelayMs: 0 }),
    ).rejects.toThrow(NhlApiError);
    expect(api.starts).toEqual([0, 100]);
  });
});

describe('rate limiting', () => {
  it('waits and retries on 429 instead of failing', async () => {
    let calls = 0;
    const fetchImpl = (() => {
      calls += 1;
      return Promise.resolve(
        calls === 1
          ? new Response('slow down', { status: 429, headers: { 'retry-after': '0.01' } })
          : new Response(JSON.stringify({ data: [{ playerId: 1, gameId: 1 }], total: 1 }), {
              status: 200,
            }),
      );
    }) as unknown as typeof fetch;
    expect(await getGameRows('skater/summary', 'x', { fetchImpl })).toHaveLength(1);
    expect(calls).toBe(2);
  });

  it('retries a 429 mid-paging and resumes at the same offset', async () => {
    const rows = gameRows(150);
    const starts: number[] = [];
    let limited = false;
    const fetchImpl = ((url: string) => {
      const start = Number(new URL(url).searchParams.get('start'));
      starts.push(start);
      if (start === 100 && !limited) {
        limited = true;
        return Promise.resolve(
          new Response('slow down', { status: 429, headers: { 'retry-after': '0.01' } }),
        );
      }
      const data = rows.slice(start, start + 100);
      return Promise.resolve(new Response(JSON.stringify({ data, total: 150 }), { status: 200 }));
    }) as unknown as typeof fetch;
    const out = await getGameRows('skater/summary', 'x', { fetchImpl, pageDelayMs: 0 });
    expect(out).toHaveLength(150);
    expect(starts).toEqual([0, 100, 100]);
  });
});
