/** A random league id, so that a new league never reuses an id already in storage. */
export function createLeagueId(): string {
  // getRandomValues, unlike randomUUID, also works on a plain http origin.
  return `ldc-league-${crypto.getRandomValues(new Uint32Array(2)).join('-')}`;
}
