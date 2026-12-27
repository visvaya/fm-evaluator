# Reading an export

Status: Active  
Scope: Headers, separators, dates, units, wages, ranges, missing values, feet, percentages  
Owner: Project documentation  
Last Reviewed: 2026-12-26  
See also: `docs/language.md`, `docs/domain/scoring.md`

The rules below are the contract of `src/parsing/` and `src/mapping/`. Every example is a test in `src/parsing/importing.spec.test.ts`; a change of a rule changes both. Invariants over generated input are tested in `src/parsing/parsers.property.test.ts`. An import refuses a table with more than 50,000 data rows or more than 1,000 header cells, before its headers are mapped. Data cells without a header are not counted.

## 1. Headers

A language config lists the headers of each column. A header of the file matches a column in this order:

1. A header that several columns list, that the file carries twice, or that has context rules is resolved from its context, also when only one column lists it.
2. An exact match of a listed header.
3. A match that ignores case, spaces and dots, if only one column has it.

Rule 1 recognises the same spellings as rules 2 and 3. Anything looser does not match. The column stays unmapped and the user is told.

Examples with the English config: `Name` and `n.a.m.e` are the name. `Nam` is unmapped. In `name, name` the first column is the name and the user is asked about the second.

### A header that names two columns

`Nat` is the nationality or the natural fitness. The config lists for each the headers that usually stand next to it, up to 5 columns on each side.

A candidate scores 2 for each listed neighbour and 1 for each column of its category in the file. The higher score wins.

- `Name, Nat, Age, Position`: nationality scores 7 (two listed neighbours, three basic columns) and natural fitness 1. `Nat` is the nationality.
- `Acc, Agi, Nat, Pac, Pas`: natural fitness scores 8 (two listed neighbours, four physical columns) and nationality 1. `Nat` is the natural fitness.

A lead of 2 with a score of 4 is a sure choice. A lead of 1 with a score of 2 is a medium one. Below that the user is asked.

## 2. Separators

Each file is read on its own, from all its rows.

- A thousands separator stands before exactly three digits, after a first group of 1 to 3 digits. A unit after the three digits makes them a fraction.
- A separator seen at least as often before 1 or 2 digits marks decimals, not thousands.
- If no thousands separator tells, the decimal separator is the one seen more often before 1 or 2 digits. A tie is a dot.

Examples: amounts `€1.250` and `€12.500` group thousands with a dot, so decimals use a comma. Values `1,950` and `7.25` group with a comma, so decimals use a dot.

## 3. Dates

A date is returned as `YYYY-MM-DD`. Text in brackets at its end, such as an age, is ignored. A day or month that does not exist gives no date.

- A part above 12 tells the order. The file uses the order that more of its dates show.
- If no date tells, or both orders are equally common, the day comes first, unless the second part is above 12.
- The year has four digits or two. Both kinds of date tell the order.
- A four digit year in front is read as year, month, day.
- A two digit year below 50 is in the 2000s, any other in the 1900s.

Examples: a file with `01/02/2000` and `25/03/2001` reads `01/02/2000` as 1 February. A file with `03/25/2001` reads it as 2 January. `25.1.2006 (18 l.)` is 25 January 2006. `31/02/2000` is no date. In a file with `25/03/2001` and `03/25/2001`, the second is 25 March. A file with `01/02/99` and `03/25/99` reads `01/02/99` as 2 January 1999. `12/25/99` is 25 December 1999. `1/2/99` alone is 1 February 1999.

## 4. Units

A unit is a whole word right after the number: thousand (`K`, `tys.`), million (`M`, `mln`), billion (`bn`, `mld`), or `万` for ten thousand. A currency code is not a unit. A language config overrides a unit.

Examples: `€1.5M` is 1500000. With a decimal comma, `1,6 tys. zł` is 1600. `2万` is 20000. In Spanish `m` is a thousand, so `900m €` is 900000. `5 MXN` is 5.

## 5. Wage periods

A wage is converted to the period in the settings; yearly is the default. A year has 52 weeks and 12 months. A wage that names no period is a yearly one.

Examples in years: `€520 p/w` is 27040 and `€2,600 p/m` is 31200. In weeks, `€1,300 p/m` is 300.

## 6. Ranges

- An attribute range counts as its mean, rounded. An attribute is kept between 1 and 20.
- A money range, written with spaces around the dash, counts as its midpoint. Its two bounds are kept.
- The bounds of a wage range are converted like the wage.

Examples: the attribute `12-15` is 14. `9K € - 35K €` is 22000, with bounds 9000 and 35000. `1K € - 2K € p/w` in years is 78000, with bounds 52000 and 104000.

## 7. Missing values

An empty cell, `-` and `N/A` give no value. Money also takes `Unknown`, `Nieznane`, `Nieznany` and `Nieznana` for no value. What a score does with a missing value is in `docs/domain/scoring.md`.

## 8. Feet

The strength of a foot is 0 to 5. The strengths of the two feet are read first. Only if neither is known does the preferred foot set them:

| Preferred foot | Left | Right |
| --- | ---: | ---: |
| Either | 5 | 5 |
| Left | 5 | 1 |
| Left Only | 5 | 0 |
| Right | 1 | 5 |
| Right Only | 0 | 5 |

Examples: `Strong` left and `Słaba` right are 4 and 1, whatever the preferred foot says. Nothing known is 0 and 0.

## 9. Percentages

The percent sign is ignored: a percentage keeps its number from 0 to 100. `85%` is 85. With a decimal comma, `85,5%` is 85.5.
