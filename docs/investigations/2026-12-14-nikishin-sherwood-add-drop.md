# The Nikishin / Sherwood add/drop (Q-012)

|                  |                                                                                                                                                                                                                                                           |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Date**         | 2026-12-14                                                                                                                                                                                                                                                |
| **Question**     | Ben flagged that his Alexander Nikishin / Kiefer Sherwood add/drop was still open                                                                                                                                                                         |
| **Data**         | Snapshot `live-2026-12-14.json`, recorded 2026-12-14 18:37 UTC (week 12, Dec 14–20). NHL game rows through 2026-12-13. Decision log in `data/fha.sqlite`, read from a copy. NHL schedule for Dec 14–20 from `api-web.nhle.com`                             |
| **How**          | Read-only. `fha strategy audit` and a throwaway script that calls `pairWinDeltas`, `valueNow` and `inSeasonView` (`libs/tools`) on the same lens the waivers agent uses. Nothing was written to Yahoo or to the production database                       |
| **Evidence tags** | **[V]** read from live data today · **[U]** believed, not verified                                                                                                                                                                                        |

## 1. What the open question was

It is the app's decision card **`48e5bfd0`**: **add Nikishin (D, CAR), drop Sherwood (LW/RW, SJ)** [V].
The waivers agent filed it on 2026-11-09. Its case: +1.0 pt of P(win a typical week), Nikishin's value in contested categories (A, PPP, SOG, +/-), and Sherwood's only plus being HIT, which was already saturated.

Ben pressed **Do it** at 13:53 UTC on 11-09. Yahoo answered `200` with no redirect, so the app recorded it as **`unverified`** ("sent, not confirmed") [V].
No roster read ever showed the move, and the card has sat in Ben's pending list ever since.
An `unverified` card offers only **Open in Yahoo** and **I did it**. It has no Dismiss (`apps/app/src/decisionCard.ts:59`), so Ben had no way to close it (until D-047, §8).

## 2. What happened since [V]

| Date (UTC) | Move                                                                                                                                                                            |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 09-29      | Nikishin (drafted, out: contract dispute) dropped                                                                                                                               |
| 11-03      | Sherwood added for Ovechkin                                                                                                                                                     |
| 11-09      | Card 48e5bfd0 (add Nikishin, drop Sherwood) sent; Yahoo did not make it. Nikishin was a plain free agent, not on waivers, in the 11-09 to 11-13 snapshots, so U-22 (an add filed as a claim) does not explain it. The cause is unknown [U] |
| 11-12      | Sherwood dropped alone, by hand in Yahoo, to make roster room around Ullmark and Morrissey (card 73feb41c, confirmed 11-16)                                                     |
| 11-16–12-03 | Sherwood on IR (upper body); activated 12-04                                                                                                                                   |
| 12-09      | **Nikishin added for Darnell Nurse.** That day Ben asked in chat: "We keep adding and dropping Nikishin and nurse and Crosby and Kadri. Why are we deciding to do this?"        |
| 12-14      | McAvoy added for Zadorov (adds this week: 1 of 3)                                                                                                                               |

**Both halves of the Nov 9 card are now true, but as two separate moves.** The question left is whether to reverse it: re-add Sherwood and drop Nikishin.

## 3. Where the two players stand today [V]

- **Nikishin:** on Ben's team, starting at D. Healthy. 36% owned.
- **Sherwood:** **free agent** (not on waivers), healthy since 12-04. 36% owned. He is free to add.

## 4. The numbers

All from the 12-14 snapshot and the rest-of-season lens (preseason projection updated by this season's games).

| Measure                                                     | Nikishin (D)             | Sherwood (LW/RW)                     |
| ----------------------------------------------------------- | ------------------------ | ------------------------------------ |
| This season (GP · G-A · +/- · PIM · PPP · SOG · HIT)        | 13 · 3-3 · +5 · 11 · 1 · 18 · 16 | 28 · 3-6 · −7 · 39 · 2 · 52 · 142 |
| Last 10 games (G-A · PIM · SOG · HIT)                       | 2-1 · 11 · 16 · 14       | 1-0 · 21 · 20 · 45                   |
| Ice time per game                                           | 16.3 min                 | 15.8 min                             |
| Rest-of-season value (VOLS, availability-adjusted)          | −0.14                    | −1.42                                |
| Value over the best free agent at his position (VOFA)       | **+1.94** (bar: Harley, D) | **−0.02** (bar: Kadri, RW)          |
| Season CWA (categories won per week, against the field)     | +0.034                   | −0.073                               |
| Week CWA (this matchup, the rest of week 12)                | +0.268                   | +0.326                               |
| Games this week (Dec 14–20)                                 | 3 (CBJ, UTA, COL)        | 3 (VAN, VGK, VAN)                    |

**The pair:** add Sherwood and drop Nikishin moves P(win a typical week) by **−1.1 pts** (`pairWinDeltas`). In hindsight, the 12-09 Nikishin-for-Nurse move scores +0.6 pts.

**The bar it would have to clear:** +1.5 pts. That is 1 pt × add scarcity (3 adds a week, 2 left, 7 of 7 days left: (3/2)·(7/7) = 1.5; `libs/model/src/waiver.ts`).

**Category context** (`fha strategy audit`, 12-14): HIT is the only saturated category, at 94% for the season and 100% this week (weight 0.56 for the season, 0.03 this week). The categories that move weeks are SOG, W, A, G and PPP. Sherwood was not among the eight best free agents by ΔP(win a week).

## 5. The case for re-adding Sherwood

- He is the bigger counting-stat body: 142 hits and 39 PIM in 28 games, and 52 shots against Nikishin's 18.
- His Week CWA is slightly higher this week (+0.33 against +0.27), and the games are equal (3 each).
- He would add forward depth.

But almost all of his edge is in **HIT**, which we win 94–100% of the time. One more starter's worth of hits buys +0.7 pts at most for the season and +0.0 this week.
His scoring has been cold: three goals and six assists, held off the sheet from early November until his 12-10 goal, with an eight-game injury absence in between.
His preseason-to-now value has slipped (Adj. −0.66 → −1.42).

## 6. The case for keeping Nikishin

- He is **the only one of the two worth more than what the waiver wire offers**: VOFA +1.94 at D, against Sherwood's −0.02 at RW, which is the same as Kadri, who is free.
- His CWA is small but positive (+0.034), mostly from +/- (+0.043) and HIT (+0.042), with small minuses in SOG and PPP. He plays third pair with PP2 time for Carolina [U: role from the 11-08 news, not rechecked today].
- **Positional need:** after the 12-14 McAvoy add we carry five healthy D (Nikishin, Weegar, Walker, Morrissey, McAvoy) for four D seats, and Chychrun is on IR. Dropping Nikishin leaves no spare D. Forwards are already deep: ten healthy forwards for six forward seats and Util, so Sherwood would mostly sit on the bench.
- Undoing a move made five days ago is the churn Ben asked about on 12-09.

## 7. Recommendation

**Keep Nikishin. Don't re-add Sherwood.** The swap scores −1.1 pts of P(win a week), 2.6 pts short of the +1.5 bar, and it trades a D above the free-agent bar for a winger no better than Kadri.

Revisit only if one of these changes: Nikishin loses his lineup spot or gets hurt, HIT stops being saturated (P(win HIT) drops below about 80% in the weekly audit), or another D goes down and we need forward-for-D churn anyway.

The decision is Ben's.

## 8. Closing the stale card

To clear card 48e5bfd0 from the pending list, Ben taps **I did it** on it. Yahoo today shows Nikishin on the roster and Sherwood off it, so the fresh read will confirm it (`apps/app/src/confirmDone.ts`).
The card is then recorded as **executed, done by hand in Yahoo**. That is not quite what happened: the drop (11-12) and the add (12-09, for Nurse) were separate moves.
**Update 2026-12-15 (D-047):** an `unverified` card now has **Dismiss**. Tapping it on card 48e5bfd0 closes
it as `expired` ("Closed by Ben: no longer relevant. Yahoo never confirmed this move; its outcome is unknown.")
without claiming the move was made. That is the better way to close this card.

## 9. Ben's answer

**Closed by Ben, 2026-12-15:** "I still see the question on the platform, but it's no longer relevant -- I don't
have sherwood." The question is closed, and no move follows from it. Card 48e5bfd0 stays in the app's pending
list until Ben taps **Dismiss** on it (D-047, §8), once that change has deployed.
