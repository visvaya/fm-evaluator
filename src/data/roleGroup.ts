/** Goalkeepers and outfield players are scored, ranked and compared only among themselves. */
export function isInRoleGroup(
  player: Readonly<Record<string, unknown> & { Position?: unknown }>,
  role: string
): boolean {
  return (player.Position === 'GK') === (role === 'GK');
}
