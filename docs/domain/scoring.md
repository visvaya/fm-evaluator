# Player scoring

Status: Active  
Scope: Attribute, statistic and total scores, gaps in the data  
Owner: Project documentation  
Last Reviewed: 2026-12-26  
See also: `docs/domain/ldc.md`

The rules below are the contract of `src/data/`. Every example is a test in `src/data/scoring.spec.test.ts`; a change of a rule changes both.

## 1. Gaps and zeros

- A zero in the data is a value.
- A rate without attempts is a gap: a shooting rate without a shot, a header rate without a header.
- A missing value is a gap; a cell such as `N/A` or `brak` is missing. A filter shows it as "-", never as 0.
- A duel win rate is derived only from at least 10 headers and 10 tackles. Below that it is a gap.

A count rebuilt from a rounded rate (shots and goals from outside the box, key headers, tackle and penalty attempts, chances created) is rounded to a whole number. For combined files it is rounded in the minutes of the files that carry the matching total, then scaled to all the player's minutes.

Example: a file with 1000 of a player's 1100 minutes has 4 shots, all from outside the box at 0.36 per 90. `Shts In %` is 0.00.

Examples: 4 shots in 1234 minutes, all from outside the box at 0.29 per 90, give `Shts In %` 0.00. No shot gives "-". 9 headers and 30 tackles give no `Duels Win %`.

### Shares of an import

No language configuration reads a percentage column: an import brings counts and rates per 90, and the shares come from them. Where a row already has a share:

- `Pas %` and `Tck %` are rebuilt from the attempted and completed counts. Without the completed count the share of the row stays.
- `Sv %` and `xSv %` are rebuilt from the three kinds of saves and the goals conceded; `xSv %` also needs `xGP`. Without one of these columns the share of the row stays, and without all three save columns nothing is derived from saves. An `xGP/90` value is left out only where all three save columns are there and show no saved shot.
- `Gls In Box %`, `Shts In %` and `In Box Conv %` are rebuilt from the totals and the values from outside the box, when the row lacks any of the three.
- Every other share is kept, for example `Hdr %`, `ShT %`, `Conv %` and `Tck W %`.

The rebuilt shares replace a value because counts are exact and add up across combined files, which a rounded percentage does not.

Example: 9 of 10 passes and 4 of 10 headers, with `Pas %` 80 and `Hdr %` 50 in the row, give `Pas %` 90.0 and keep `Hdr %` 50. 2, 3 and 5 saves of the three kinds with 5 goals conceded give `Sv %` 66.7. 10 shots, 0.40 per 90 of them from outside the box over 900 minutes, give `Shts In %` 60.00.

### Totals of combined files

Not every file carries every column. A derived total (goal contributions, `xGC`, their non-penalty forms, headers lost) adds its inputs as imported. Its per-90 value divides each input by the minutes of the files that carry it. A total without any of its inputs is a gap.

Example: 1800 minutes, 8 `xG`, and 2 `xA` from a file with 900 of those minutes give `xGC` 10.00 and `xGC/90` 0.60, which is 0.40 of `xG` plus 0.20 of `xA`.

## 2. Comparison pool

Statistics are compared within a pool: goalkeepers with goalkeepers, outfield players with outfield players. Players below the minimum minutes do not shape the pool and get no statistic score. The minimum is the value from the settings. Without one it is 30% of the most minutes in the import, kept between 135 and 540.

## 3. Score of one statistic

The score runs from 0 to 20 and is clamped to that range.

`score = 10 + (value - median) / spread * 5`

- The spread is the upper quartile minus the lower quartile. A spread above 0 and below 0.01 counts as 0.01. With `n` sorted values the median is value `floor(n / 2)` and the quartiles are values `floor(n / 4)` and `floor(n * 0.75)`, counted from 0.
- `Pas %` of goalkeepers and `OP-KP %` use the 50th percentile as the middle and the range from the 10th to the 90th percentile as the spread.
- A pool with fewer than two values has median 0 and spread 1; for the two statistics above it has middle 0 and spread 100.
- Where less is better (for example `Poss Lost/90`), the difference counts the other way.

Examples: the pool 0.1, 0.2, 0.3, 0.4, 0.5 of `xA/90` has median 0.3 and spread 0.2. A value of 0.4 scores 12.5, a value of 1.5 scores 20. In the pool 10, 12, 14, 16, 18 of `Poss Lost/90` (median 14, spread 4), 16 scores 7.5. In the goalkeeper pool 60, 65, 70, 75, 80 of `Pas %` (10th percentile 60, middle 70, 90th percentile 80), 75 scores 11.25.

Examples of a narrow spread: in the pool 0, 0, 0.01, 0.01, 0.01 of `Int/90` (median 0.01, spread 0.01), 0.02 scores 15. In the pool 0, 0, 0.005, 0.005, 0.005 the spread counts as 0.01, so 0.01 scores 12.5.

### No spread in the pool

With a spread of exactly 0 the difference is counted in events, 5 points each:

`score = 10 + events * 5`

- Per-90 statistic: `events = (value - median) * minutes / 90`.
- Percentage: `events = (value - median) / 100 * attempts` of the player.
- Otherwise, or without known attempts: one event up or down.

Examples: nobody in the pool has an interception; 0.1 `Int/90` over 900 minutes is one and scores 15. Everybody wins 50% of headers; 75% of 4 headers scores 15, 25% of 4 scores 5 and 75% of 8 scores 20. Everybody has a `Tck Qual` of 2; 9 scores 15.

## 4. Statistic score of a role

The score is the weighted mean of the role's statistics. In a list of `N` statistics the one at position `i` (from 0) weighs `1 + (N - 1 - i) / N`. The `xGP/90` weight of a goalkeeper is multiplied by 1.2.

A missing statistic is left out, the other weights decide, and the score is marked approximate. With more than half of the weight missing there is no statistic score.

Examples: two statistics scoring 12.5 and 7.5 weigh 1.5 and 1, so the score is 10.5. With three statistics, a missing second one leaves the other two, both at 12.5, so the score is 12.5. With two statistics and the first one missing there is no score.

## 5. Attribute score

The score is the weighted mean of the role's attributes that are present, with the weights of the chosen engine. A range such as `10-15` counts as its middle. A missing or ranged attribute marks the score approximate. Without any of the role's attributes there is no attribute score. The score is never below 0: an attribute with a weight below zero (`TRO` for goalkeepers) takes away from the others, down to 0.

Examples: weights `Acc` 1, `Pac` 1, `Str` 0.5 with `Acc` 10, `Str` 20 and no `Pac` give `(10 + 10) / 1.5 = 13.33`. With none of them there is no score. With `Han` 0.009 and `TRO` -0.004, a goalkeeper with only `TRO` 15 scores 0; with both at 13 the score is 5.

## 6. Total score

The total is the mean of the parts that exist: both, the attribute score alone or the statistic score alone. Attributes 12 and statistics 14 give 13. Attributes 12 without a statistic score give 12.

The settings can then rescale each kind of score within a role to the range 0 to 20.

## 7. Data category

The first matching line applies.

| Category | Condition |
| -------- | --------- |
| No data | no key attribute and no key statistic |
| Missing or incomplete statistics | attributes present, any key statistic missing |
| Few attributes | key statistics present, at least half of the key attributes missing |
| Ranges or incomplete attributes | a key attribute ranged or missing |
| Full data | everything else |

Example: with 4 key attributes, 1 missing is "incomplete attributes" and 2 missing is "few attributes". Players with few attributes are left out of the value and wage ratios of the total and attribute scores.
