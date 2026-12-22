import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { openStore } from '@fha/store';
import type { GoalieGame, SkaterGame } from '@fha/nhl';
import { testRun } from './testing.js';
import { getPlayerValue } from './tools/value.js';

/**
 * D-048, from the 2026-12-21 Stamkos / Batherson chat: the near tie between them is the
 * replacement level at their positions, not their scoring. getPlayerValue must show both, so chat
 * can say which one it is quoting. Replayed on the repository's 10-24 fixtures (the same tie,
 * docs/investigations/stamkos-batherson.md); display only, no value changes.
 */
const fixture = (name: string) =>
  fileURLToPath(new URL(`../../../fixtures/league/${name}`, import.meta.url));
const NOW = '2026-10-24T15:22:08.845Z';
const STAMKOS = '477.p.4471';
const BATHERSON = '477.p.7636';

describe('getPlayerValue: scoring against replacement value (D-048)', () => {
  it('scores Stamkos and Batherson almost alike, and says Batherson is measured from a far lower replacement level', async () => {
    const games = JSON.parse(readFileSync(fixture('games-2026-10-24.json'), 'utf-8')) as {
      skaters: SkaterGame[];
      goalies: GoalieGame[];
    };
    const store = openStore(':memory:', { now: () => new Date(NOW) });
    store.nhlGames.upsert(games);
    const { ctx } = testRun({ agent: 'lineup', now: NOW, store, snapshotPath: fixture('live-2026-10-24.json') });
    const r = await getPlayerValue.execute({ playerKeys: [STAMKOS, BATHERSON] }, ctx);
    if (!r.ok) throw new Error(r.error);
    const of = (k: string) => {
      const v = r.data.players.find((p) => p.playerKey === k);
      if (v === undefined) throw new Error(`no value for ${k}`);
      return v;
    };
    const [s, b] = [of(STAMKOS), of(BATHERSON)];
    const baseline = (v: typeof s) => v.value - v.vols;
    // Scoring is close; the replacement level is what pulls them apart.
    expect(Math.abs(s.value - b.value)).toBeLessThan(0.2);
    expect(baseline(s) - baseline(b)).toBeGreaterThan(0.9);
    expect(r.summary).toContain(`replacement level at C ${baseline(s).toFixed(2)}`);
    expect(r.summary).toContain(`replacement level at RW ${baseline(b).toFixed(2)}`);
  });
});
