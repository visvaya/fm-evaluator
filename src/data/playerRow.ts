/** A cell of an imported table, or a value derived from cells. */
export type CellValue = boolean | null | number | string | undefined;

type RowValue = CellValue | object;

/** One player as imported, merged and derived: cells by column name or schema id. */
export interface PlayerRow {
  [column: string]: RowValue;
  // Columns read by name.
  Age?: CellValue;
  basic_age?: CellValue;
  basic_club?: CellValue;
  basic_division?: CellValue;
  basic_name?: CellValue;
  basic_position?: CellValue;
  basic_preferred_foot?: CellValue;
  basic_transfer_value?: CellValue;
  basic_transfer_value_display?: RowValue;
  basic_uid?: CellValue;
  basic_wage?: CellValue;
  basic_wage_display?: RowValue;
  club?: CellValue;
  Club?: string;
  Division?: string;
  Klub?: CellValue;
  leftFootStars?: CellValue;
  leftFootValue?: CellValue;
  Liga?: CellValue;
  Mins?: CellValue;
  Name?: CellValue;
  Nazwisko?: CellValue;
  Position?: CellValue;
  Pozycja?: CellValue;
  Wage?: CellValue;
  Wiek?: CellValue;
  pos2Array?: string[];
  positionArray?: string[];
  rightFootStars?: CellValue;
  rightFootValue?: CellValue;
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
