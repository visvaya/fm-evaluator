/**
 * Returns the list with each placed league at its rank. In rank order, each pushes the leagues from
 * there down; a shared rank takes the next place, a rank outside the list the nearest end.
 */
export function placeAtRanks<T extends { rank: number }>(
  list: readonly T[],
  placed: readonly T[]
): T[] {
  return insertFrom(
    list,
    placed.toSorted((left, right) => left.rank - right.rank),
    0
  );
}

/** Inserts the rank-ordered queue one by one, none before the place after the previous one. */
function insertFrom<T extends { rank: number }>(
  list: readonly T[],
  [league, ...rest]: readonly T[],
  firstFree: number
): T[] {
  if (league === undefined) {
    return [...list];
  }

  const index = Math.min(Math.max(league.rank - 1, firstFree), list.length);
  return insertFrom(list.toSpliced(index, 0, league), rest, index + 1);
}
