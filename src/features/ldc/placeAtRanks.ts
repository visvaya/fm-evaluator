/** A rank typed by the user: a whole number from 1, otherwise null. */
export function parseRank(text: string): null | number {
  const trimmed = text.trim();
  return /^\d+$/.test(trimmed) && Number(trimmed) >= 1 ? Number(trimmed) : null;
}

/**
 * Returns the list with each placed league at its rank. In rank order, each pushes the leagues from
 * there down; a shared rank takes the next place. A rank past the given list puts the league last.
 */
export function placeAtRanks<T extends { rank: number }>(
  list: readonly T[],
  placed: readonly T[]
): T[] {
  const queue = placed.toSorted((left, right) => left.rank - right.rank);
  return [
    ...insertFrom(
      list,
      queue.filter((league) => league.rank <= list.length),
      0
    ),
    ...queue.filter((league) => league.rank > list.length)
  ];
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
