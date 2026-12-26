# LDC domain contract (League Difficulty Coefficient)

Status: Active  
Last Reviewed: 2026-12-26  
See also: `src/computing/ldcStatApplication.ts`, `src/computing/ldcNations.ts`

This contract applies to every change in `src/features/ldc/`, `src/computing/ldc*.ts` and `src/ui/ldc*.ts`.

- React UI: `src/features/ldc/`; domain calculations: `src/computing/ldc*.ts`; remaining compatibility actions: `src/ui/ldc*.ts`.
- The Premier League, or the chosen base league, is normalised to the multiplier `1.000`. Very small multipliers for distant lower leagues are a deliberate domain choice, not a value to clamp silently; `ldcRaw` is rounded to 8 significant digits (not decimal places), so that small values stay distinguishable.
- Apply LDC only to the explicit allowlist of volume statistics in `src/computing/ldcStatApplication.ts`. A regression test checks `LDC_VOLUME_STATS` against every non-ratio key in `STATS_CONFIG` (role scoring) AND in `POSITION_FILTERS` (role qualification thresholds). These are two different configurations and BOTH must be covered; a statistic used only as a filter threshold (for example GK `Pas C/90`, `Svh/90`) matters as much as one used in scoring. This includes derived aliases (`Shot/90` next to `Shots/90`) and physical statistics (`Dist/90`/`Sprints/90`).
- "Lower is better" statistics are adjusted inversely; signed "higher is better" statistics multiply positive values and adjust negative ones inversely. The inverse factor (division) is capped at x100 (`INVERSE_ADJUSTMENT_MAX_FACTOR`). Adjusted values below 0.01 are written with a dynamic number of decimal places in fixed-point notation, NEVER in scientific notation (the shared `parseNumber()` strips `e` and would read 5e-9 as 5).
- Unrecognised player leagues get the neutral multiplier `1.000`; applying LDC while it is enabled asks for confirmation when unrecognised leagues remain, and warns when the import has no usable `Division` column and no `Based In`/`Nation` data.
- A league's identity is `name+nation`. With an explicit country there is no fallback to a league or mapping of the same name from another country. Countries are canonicalised symmetrically by `src/computing/ldcNations.ts` on BOTH sides (player data: FM codes and full English names; imported and legacy league lists) to the same Polish exonyms, at every entry point (CSV/HTML/built-in import, JSON settings import, hydration of saved settings, identity keys, duplicate name detection), so that no raw FM code remains in `LeagueData.nation`. `Based In` is the league's country, used everywhere for matching and scoring; `Nation` is the player's nationality and MUST NOT be used as a fallback in LDC code.
- A league's exact name wins over its grouped name (`normalizeLeagueNameForGrouping`). Without a mapping, a grouped name matches only when it stands for a single league of that country; otherwise the multiplier stays neutral. A league listed under the player's exact name moves only by a mapping stored under that name and country, never by one made for another name of its group. The league filter's LDC toggle and count follow the same rule over the imported players: a value counts as matched when at least one of its players is matched.
- Stored mapping keys are never rewritten. A key that holds a country code is read as the country's name; a mapping stored under the name wins over one stored under a code.
- Mappings match by league, not by the spelling of the key. An entry replaced by another spelling has no effect: it does not count as mapped, and the mappings panel marks it. An import compares and overwrites by league.
- A listed league whose own mapping points at a removed league scores as itself. The mapping issue stays visible.
- A merge import keeps the LDC on/off switch.
- Invalid fields, leagues and mappings in saved settings are dropped or reset. The user gets a notice, and a copy of the stored data is kept. Saved settings without a mapping list keep the stored mappings.
- Star values out of range or off the half step are the exception: in saved settings they are rounded into place silently, without a notice or a copy. A settings file picked for import is rejected instead.
- In the separately stored mappings, an entry that names no target league is dropped without a notice. The other entries stay.
- Polish tier names group: a region note does not make a separate level, and "Polska 4. Liga" is the same level as "Polska IV Liga".
- Tier stars: `0.5-5.0`. A missing value is diagnosed and counted as level `0.5`, never `0`; the simple model ignores stars without removing them. Stars are parsed and kept on import regardless of the active model. Detection of duplicate `ldcRaw` values works in both models.
- A league added from the missing leagues takes the rank it was given, and the leagues from that rank move down. Several added at once are placed in rank order, a shared rank taking the next places; a rank beyond the list puts the league last.
- Changing the model keeps leagues, IDs, countries, ranks and existing stars. Switching to the tier model fills in only missing stars, from the rank.
- The main LDC modal is an editing session: `Anuluj` (Cancel), the backdrop and closing restore the state from when it opened; `Zastosuj` (Apply) saves and applies the draft. League mappings are transactional within the session (kept in memory until applied).
- Mapping templates are named sets of league mappings, stored in Dexie as the `templates` row of the `ldcMappings` table and validated with Zod on read; they accept both mapping target shapes (a name, or a name and a country). Saving and deleting a template take effect at once; loading one replaces the draft of the mappings panel, so that panel's Apply keeps it and Cancel drops it. Saved templates that cannot be read are reported and never overwritten.
- Grouping of the league table is a view setting, not persisted, like the league filter: by country in Polish alphabetical order or by star tier from the strongest, with leagues missing the value last, and the table sort kept inside each group.
- In a list or a settings file, the order of the leagues is the ranking: ranks are rewritten from 1 in that order.
- `persistSettings()` (import and reset paths) is deferred while an editing session of the modal is active, as `commitEditSession` does; do not call it directly from a path that should wait for "Apply".
- Validate imported and saved LDC data with Zod before changing shared state. Cache keys must include every field that affects matching or calculation.
- Remaining debt: the mutable singleton `ldcSettings`, Dexie/localStorage compatibility and the synchronisation in `src/features/ldc/useLdcStore.ts`; remove these seams only behind parity tests.

## Calculation

Each league gets a score from 0 to 100. The raw coefficient is `(score / 100) ^ alpha`, rounded to 8 significant digits. The multiplier is the raw coefficient divided by that of the base league. The base league is found by name and country. If it is not listed, nothing is divided and the multiplier equals the raw coefficient.

The examples use `alpha = 2`.

### Simple model

The score is `100 * (1 - (rank - 1) / number of leagues)`. Stars are ignored.

| League | Rank | Score | Raw | Multiplier, base A | Multiplier, base B |
| --- | --- | --- | --- | --- | --- |
| A | 1 | 100 | 1 | 1 | 1.7777778 |
| B | 2 | 75 | 0.5625 | 0.5625 | 1 |
| C | 3 | 50 | 0.25 | 0.25 | 0.44444444 |
| D | 4 | 25 | 0.0625 | 0.0625 | 0.11111111 |

### Tier model

Leagues with equal stars form a tier. The stars decide the tier; the rank only orders the leagues inside it. A better rank in a lower tier does not help.

- A tier is `max(10, leagues / 10)` points wide. The gap after it is `5 * star difference` points, at least 1.
- The top tier starts at 100. Its lowest league sits one width and one gap below. The next tier starts one more gap below that.
- Leagues in a tier are spread evenly from its top to its bottom. A tier of one league sits at its top.
- With two or more tiers, the lowest tier reaches down to 4 points (5 above 20 leagues, 7 above 50).
- When its top would be at or below that floor, the top moves up to the floor plus `max(10, leagues / 2)`, but stays 0.1 under the bottom of the tier above.
- When the tiers do not fit in 100 points, widths and gaps shrink so that the lowest tier keeps 10 points.

| Leagues (stars, in rank order) | Scores | Multipliers, base first |
| --- | --- | --- |
| A 5, B 5, C 3 | 100, 80, 70 | 1, 0.64, 0.49 |
| A 5, D without stars | 100, 45 | 1, 0.2025 |
| A 5, C 3, E 3 | 100, 70, 4 | 1, 0.49, 0.0016 |
| A 3, B 5 (base B) | A 70, B 100 | A 0.49, B 1 |

Longer lists, by the score of the last league:

| Tiers (stars: number of leagues) | Last score | Why |
| --- | --- | --- |
| 5: 200, 3: 1 | 60 | the top tier is 20 points wide |
| one league each at 5, 4.5, 4, 3.5, 3, 2.5, 2, 1.5, 1, 0.5 | 10 | the tiers are shrunk to fit |
| 5: 410, 1: 1, 0.5: 1 | 6.4 | its top would be 4, so it stays 0.1 under the tier above |

### Equal coefficients

Two leagues with the same raw coefficient are reported as a problem. In the simple model this happens when two leagues share a rank: ranks 1, 2, 2, 4 give raw coefficients 1, 0.5625, 0.5625 and 0.0625.

## Which multiplier a player gets

With the listed leagues A (England, rank 1) and B (Italy, rank 2) in the simple model, the multipliers are `1` and `0.25`.

| Player's league and country | Stored mapping | Multiplier |
| --- | --- | --- |
| B, Italy | none | 0.25 |
| X, England | none | 1 (neutral) |
| X, England | X (England) to B (Italy) | 0.25 |
| X, Scotland | X (England) to B (Italy) | 1 (neutral) |
| B, Brazil | none | 1 (neutral) |
| any, while LDC is switched off | any | 1 |

## Invariants

- Within one tier, and in the whole simple model, a better rank never gives a lower multiplier.
- The base league has the multiplier `1`.
- The calculation reads ranks, so the order in which the listed leagues are held does not change a multiplier.
- Exporting the settings and importing the file gives back the same model, alphas, base league, switch, leagues and mappings.
