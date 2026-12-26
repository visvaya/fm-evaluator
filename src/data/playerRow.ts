/** A cell of an imported table, or a value derived from cells. */
export type CellValue = boolean | null | number | string | undefined;

/** One player as imported, merged and derived: cells by column name or schema id. */
export interface PlayerRow {
  [column: string]: CellValue | object;
  basic_preferred_foot?: CellValue;
  club?: CellValue;
  Club?: CellValue;
  Mins?: CellValue;
  pos2Array?: string[];
  positionArray?: string[];
  statMinutes?: Readonly<Record<string, number>>;
  UID?: CellValue;
}

/** The number behind a column of one player, or null where there is none. */
export type ReadStat = (key: string) => null | number;

/** What the derivation steps share for one player with minutes. */
export interface Derivation {
  factor90: number;
  /** Like `getV`, with 0 for a missing value. */
  getN: (key: string) => number;
  getV: ReadStat;
  hasValue: (key: string) => boolean;
  isRawEmpty: (key: string) => boolean;
  mins: number;
  player: PlayerRow;
  /** Writes the per-90 value of a total, unless the row has one already. */
  setPer90: (target: string, total: null | number) => void;
  /** Writes a part of a whole as a percentage, where the part fits in a positive whole. */
  setShare: (target: string, part: null | number, whole: null | number) => void;
  /** Rounds a rebuilt count in the minutes of the files that carry its total. */
  wholeCount: (estimate: number, total: string) => number;
}
