import { FEET_MAPPING } from '../config/constants';

export interface FeetResult {
  left: number;
  right: number;
}

// Strength of the left and right foot where an export names only the preferred one.
const PREFERRED_FOOT: ReadonlyMap<string, FeetResult> = new Map(
  [
    { left: 5, names: ['Either', 'Obie'], right: 5 },
    { left: 5, names: ['Left', 'Lewa'], right: 1 },
    { left: 5, names: ['Left Only', 'Tylko lewa'], right: 0 },
    { left: 1, names: ['Prawa', 'Right'], right: 5 },
    { left: 0, names: ['Right Only', 'Tylko prawa'], right: 5 }
  ].flatMap(({ left, names, right }) => names.map((name) => [name, { left, right }] as const))
);

const strengthOf = (label: unknown): number =>
  typeof label === 'string' ? (FEET_MAPPING[label] ?? 0) : 0;

export function parseFeet(
  player: null | Readonly<Record<string, unknown>> | undefined
): FeetResult {
  if (!player) return { left: 0, right: 0 };

  const left = strengthOf(player['Left Foot'] || player.basic_left_foot);
  const right = strengthOf(player['Right Foot'] || player.basic_right_foot);
  if (left !== 0 || right !== 0) return { left, right };

  const preferred = player['Preferred Foot'] || player.Noga || player.basic_preferred_foot;
  const known = typeof preferred === 'string' ? PREFERRED_FOOT.get(preferred.trim()) : undefined;
  return known ? { ...known } : { left, right };
}
