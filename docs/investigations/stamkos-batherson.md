# Why Stamkos and Batherson look tied

## December 21, 2026 — the comparison in chat

**Our model gives Stamkos a clear production edge. The near tie measures
the cost of replacing him on this roster.** The agent compared his adjusted
value against free agent Batherson when looking for a goalie slot. The
December 21 rest-of-season records show where the lead goes.

| Player | Raw | Implied baseline | Adjusted VOLS | Typical-week CWA | This-week CWA |
|---|---:|---:|---:|---:|---:|
| Stamkos | −0.507 | −0.061 | −0.446 | −0.067 | +0.259 |
| Batherson | −1.548 | −1.054 | −0.494 | +0.072 | +0.255 |

Stamkos leads by **1.041** raw. Subtracting the difference in effective
replacement baselines (0.993) leaves **0.048**, exactly his value over the
free agent (VOFA) before rounding. Neither has an injury adjustment.
The snapshot retains C for Stamkos and RW for Batherson even though both
qualify at LW and RW and Stamkos also qualifies at C. The seed gap in
baselines was already 0.985. The delta update below preserves historical
offsets. Do not read those offsets as a cost of starting Stamkos at wing.
In particular, libs/tools/src/valueNow.ts compares adjusted values across
eligible free-agent options. A small VOFA does not establish that Batherson
can reproduce Stamkos’s scoring in the same slot.

### Independent checks

Using the December 21 snapshot seed and stored NHL games, I computed each
rate as (40 × seed rate + season count) / (40 + GP). The prior still supplies
54% and 53% respectively. The rows below use the same category order throughout.

| Input or estimate | G | A | +/- | PIM | PPP | SHP | GWG | SOG | HIT |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Stamkos, 34 games through Dec 15 | 18 | 20 | −6 | 12 | 16 | 0 | 1 | 81 | 18 |
| Batherson, 36 through Dec 14 | 13 | 12 | 6 | 18 | 5 | 0 | 1 | 74 | 69 |
| Stamkos per game | .4831 | .4824 | −.2016 | .4752 | .3947 | .0016 | .0630 | 2.4834 | .7518 |
| Batherson per game | .3700 | .4234 | .0469 | .4696 | .2477 | .0018 | .0417 | 2.2026 | 1.6619 |

Over the same 20 starts, that is about **2.3 extra goals, 1.2 assists,
2.9 PPP and 5.6 shots** for Stamkos against **18.2 hits and 5.0 plus/minus**
for Batherson. As a separate check without model priors, actual points per
game were 38/34 versus 25/36, with 18.1 versus 17.2 minutes per game.
Both methods favor Stamkos for scoring. Category wins depend on team needs.
The stored change in expected categories won (CWA) favor Batherson
in a typical week but differ by only 0.0034 this week. These are individual
estimates, not a simulated lineup swap.

### How the agents did

- The initial bench-only argument overlooked roster alternatives. The revised
  comparison correctly reported Stamkos’s +0.05 VOFA and −0.45 VOLS, but
  skipped the raw edge and the effect of the different baselines. Today's
  bench assignment alone cannot establish future starts.
- The reply after the Yahoo challenge correctly acknowledged missing Yahoo
  data and quoted accurate updated scoring rates. Its 19 goals in 35 games
  went beyond the stored 18 in 34. That may reflect newer news. The game
  feed needs checking before relying on a close call. Its −0.003 per game
  matches the seed, whereas updated raw / 81 is −0.0063. Both seed rates
  round to −0.003. Mixing horizons obscured the gap.
- The suggested drop moved from Stamkos to McAvoy to Nikishin. McAvoy
  actually has the stronger immediate case to keep (+0.410 weekly CWA
  vs +0.229), while Nikishin has the larger season replacement cushion
  (+2.07 VOFA vs +0.36). The agent acknowledged the latter tradeoff.
  I would keep Stamkos for scoring and compare the two defensemen on
  usable starts before sacrificing Nikishin for a short-term goalie.
  The evidence does not establish a single best drop across both horizons.

To reproduce privately, read the December 21 live snapshot and run these
queries read-only against the deployment database. The October test below
uses repository fixtures and needs no access to chats.

```sql
SELECT player_key, value, value - vols AS baseline, vols, adjusted, vofa, cwa, week_cwa
FROM valuation_history WHERE date = '2026-12-21' AND lens = 'rest-of-season'
AND player_key IN ('477.p.4471','477.p.7636','477.p.7122','477.p.30905');

SELECT nhl_id, max(game_date), count(*), sum(g), sum(a), sum(pm), sum(pim),
       sum(ppp), sum(shp), sum(gwg), sum(sog), sum(hit), avg(toi_s)/60.0
FROM nhl_skater_games WHERE season = '20262027' AND game_date <= '2026-12-21'
AND nhl_id IN (8474564,8480208) GROUP BY nhl_id;
```

Late backfills may change the counts. Use the recorded inputs above for the
as-seen comparison.

## October 24 — a different reason for a tie

**Stamkos has the stronger scoring line in our October replay, too.** He projects for
5.6 more goals and 6.6 more power-play points over 81 games. But Batherson gains
19 in plus/minus and 49 hits. Those two categories alone erase 2.655 standardized
units, nearly all of Stamkos’s combined 2.800 edge in goals, power-play points,
game-winners and shots. The result is sensitive to what the comparison rewards.
Holding the pool fixed and omitting plus/minus alone would move Stamkos’s raw
margin from −0.024 to +1.596. That illustrates sensitivity, not Yahoo’s formula.

### October rest-of-season replay

The latest paired repository fixtures are the October 24, 2026 league snapshot and NHL games
through October 23. Steven Stamkos (477.p.4471, NHL 8474564) had 9 games and
Drake Batherson (477.p.7636, NHL 8480208) had 11. In libs/model/src/ros.ts the
season gets GP / (GP + 40), leaving 81.6% and 78.4% respectively on the preseason
rates. Stamkos falls below the 10-game confidence threshold. These are updated
rates on the original full-season scale, not games left or a current lineup call.

Each player column gives per game / 81-game total. The last column subtracts
Batherson’s category z from Stamkos’s. The league scores these nine skater
categories equally in raw value. Total points are not an extra category.

| Category | Stamkos | Batherson | Δ z |
|---|---:|---:|---:|
| G | 0.4439 / 35.96 | 0.3749 / 30.36 | +0.5070 |
| A | 0.4428 / 35.87 | 0.4741 / 38.41 | -0.1922 |
| +/- | -0.2229 / -18.05 | 0.0110 / 0.89 | -1.6203 |
| PIM | 0.5136 / 41.60 | 0.5037 / 40.80 | +0.0357 |
| PPP | 0.3716 / 30.10 | 0.2906 / 23.54 | +0.8247 |
| SHP | 0.0024 / 0.20 | 0.0026 / 0.21 | -0.0133 |
| GWG | 0.0748 / 6.06 | 0.0425 / 3.44 | +1.2733 |
| SOG | 2.4239 / 196.34 | 2.3216 / 188.05 | +0.1953 |
| HIT | 0.9109 / 73.78 | 1.5158 / 122.78 | -1.0346 |

### From categories to player value

| Player | Seed raw | Seed VORP | Updated raw | Implied baseline | Updated adjusted VOLS |
|---|---:|---:|---:|---:|---:|
| Stamkos (C) | −0.225061 | −0.130391 | −0.796777 | −0.514487 | −0.282290 |
| Batherson (RW) | −0.226360 | +0.853052 | −0.772362 | −1.613028 | +0.840666 |

The snapshot already contains preseason projections. The seed gives Stamkos
35.95 vs 30.61 goals but only 31.79 vs 40.87 assists. The raw margin starts at
+0.001299. The update narrows his assist deficit but widens his plus/minus deficit
from 13.13 to 18.95. Sum the unrounded z differences to get −0.024414.

In libs/tools/src/valuationLens.ts, revalue adds the change from two valuePlayers
runs on the same Yahoo pool to each seed metric, retaining seed calibration.
The position labels come from the seed. The implied last-starter baseline is raw
minus value over last starter (VOLS), including any carried offsets. Batherson’s
baseline is 1.099 lower, expanding his lead to 1.123. Neither player takes an
availability discount here. Check the displayed metric first. The card’s adjusted
value differs from raw category production, and fit.ts can fall back to preseason
when the store or updated lens is unavailable.

## What Yahoo could settle

The ticket reports a clear Stamkos advantage. The Yahoo-sourced snapshot contains
our model outputs, and the recorded roster stats are actuals. No paired Yahoo
forecast export or authenticated league view was available here. Yahoo overall
rank and draft ADP are distinct (apps/gm/src/commands/market.ts). Neither tells us
the underlying projected lines. The date, filter and size of Yahoo’s edge remain
unknown. This replay explains our tie but cannot establish whether Yahoo expects
different production or values the same production differently.

For a matched check, capture both Yahoo rows on one date with the projection
period, rank column, scoring settings, games and nine stats. Compare against
our snapshot for that date. Divide projected counts by projected games, scale
both to 81 for this replay and substitute the two lines together into the same
pool before rerunning valuePlayers. Compare raw margins first, then positional
values. Keep any games-played difference separate. A persistent Yahoo rank
advantage with similar normalized lines would warrant checking ranking rules.
There is no demonstrated arithmetic defect or basis here for changing weights.

## Reproduce October

From the repository root with dependencies installed, run
`node_modules/.bin/vitest run libs/tools/src/scenarios-2026-10-24.test.ts -t Stamkos`.
The in-memory replay uses fixtures/league/live-2026-10-24.json and
fixtures/league/games-2026-10-24.json. It checks games, rates times games,
the z sums and both adjusted values before display rounding. Inspect the two
keys in the snapshot’s projections and valuations for the seed.
