# Merging files

Status: Active  
Scope: Several imported files, one row for each player  
Owner: Project documentation  
Last Reviewed: 2026-12-26  
See also: `docs/domain/scoring.md`

The rules below are the contract of `src/data/mergeData.ts` and `src/data/mergeStatRows.ts`. The examples are tests in `src/data/merging.spec.test.ts`; a change of a rule changes both.

## 1. Identity of a player

Rows with the same `UID` are one player. The name plays no part, so two players with one name stay apart. A row without a `UID` is left out.

## 2. Order of the files

A new file goes to the top of the list, and the list can be reordered. "Higher" below means closer to the top. The import refuses a file whose content is already loaded.

A file is an attribute export, a statistics export, or both, as its columns show.

## 3. Overwrite mode

A higher file replaces the whole row of a lower file of the same kind. A column that only the lower row has is gone.

Example: the higher statistics export says 5 goals. The lower one says 3 goals and 2 assists. The player has 5 goals and no assists.

An attribute export and a statistics export are laid over each other column by column. The higher one wins a column that both have.

A file without any attribute or statistic column (names and clubs) only lays its filled cells over the other rows. A higher data export replaces what it said.

## 4. Combine mode

Statistics of all files add up. Every other column, attributes included, comes from the highest file that has a filled cell in it. A placeholder such as `-` or `N/A` does not hide a value from a lower file.

### Totals and rates

- A total adds up: 5 goals in 900 minutes and 4 goals in 1800 give 9 goals in 2700 minutes.
- A per-90 value of a total is computed from the summed total: 9 goals in 2700 minutes are 0.30 per 90.
- A rate is weighted by minutes: ratings of 7.0 over 900 minutes and 8.5 over 1800 give 8.00.
- Six percentages come from the summed parts: `Pas %`, `Hdr %`, `Tck R`, `OP-KP %` (open play key passes of all passes), `OP-Crs C %` and `Pres C %`. 80 of 100 passes and 10 of 50 give 60.0%, not the mean of 80% and 20%. `Conv %` and `CCC %` are computed again from the summed totals. Every other percentage is averaged by minutes, like a rate.

### Columns that not every file has

A file without a column does not count its minutes for it. A `-` cell of a column the file has counts as zero over the minutes of that file.

Examples: a file with 900 minutes has 3 `xA` and a file with 1800 minutes has no `xA` column. The player has 3 `xA` and 0.30 `xA/90`, and the row records that 900 minutes are behind the total. With 3 goals in 900 minutes and a `-` for goals in 1800, the player has 3 goals and 0.10 per 90.

`docs/domain/scoring.md` says how scores use such totals.

### Same rows twice

Rows that come twice change no rate. Totals add twice: the app cannot tell a copy from a second season with the same numbers.

## 5. Ranges and their text

A range and its lower bound, upper bound and shown text are one value. They come from one file. A newer single value drops the bounds of an older range.

Example: a higher export says a transfer value of 1600. A lower one says 9000 to 35000. The player has 1600 and no bounds.

An attribute range such as `10-12` stays text in the row. A higher `10-12` replaces a lower 14.
