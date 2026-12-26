// Type definitions for UI state and components
// This file defines the shared state interfaces used by the UI modules

export interface Column {
  fullName?: string;
  id: string;
  name: string;
  savedWidth?: number;
  type?: string;
  w?: string;
}

export interface DOMElements {
  errorLog: HTMLElement;
  fileInput: HTMLInputElement;
  statusText: HTMLElement;
  tableBody: HTMLElement;
  tableHead: HTMLElement;
  tableScroller: HTMLElement;
}

export interface FilterValue {
  max?: number;
  min?: number;
  value?: number | string;
  values?: (number | string)[];
}

/** A cell a view shows; undefined where the export holds none. */
type ShownCell = number | string | undefined;

type BestRoleScore = null | { role: string; score: number } | undefined;

export interface Player {
  [key: string]: any;
  age?: ShownCell;
  attrDetails?: Record<string, any>[];
  attrScore?: number | undefined;
  bestRole?: {
    attrRole?: string | undefined;
    role?: string | undefined;
    statRole?: string | undefined;
    totalRole?: string | undefined;
  };
  bestRoleAttr?: BestRoleScore;
  bestRoleStat?: BestRoleScore;
  bestRoleTotal?: BestRoleScore;
  club?: string;
  dataCategory?: string;
  filters?: {
    limit: string;
    name: string;
    passed: boolean;
    skipped?: boolean;
    val: string;
  }[];
  foot?: string | undefined;
  hasAnyRange?: boolean;
  isLow?: boolean;
  league?: string;
  leftFootStars?: string;
  leftFootValue?: null | number;
  mins?: ShownCell;
  name: string;
  pos2Array?: string[];
  position?: string | undefined;
  positionArray?: string[];
  rightFootStars?: string;
  rightFootValue?: null | number;
  scorePerValue?: null | number;
  scorePerValueAtr?: null | number;
  scorePerValueStat?: null | number;
  scorePerWage?: null | number;
  scorePerWageAtr?: null | number;
  scorePerWageStat?: null | number;
  shouldItalicizeAttrScore?: boolean;
  shouldItalicizeStatScore?: boolean;
  statDetails?: Record<string, any>[];
  statScore?: number | undefined;
  suggestion?: string;
  totalScore?: number | undefined;
  uid: string;
  value?: ShownCell;
  valueRating?: null | string;
  wage?: ShownCell;
  wageRating?: null | string;
}

export interface SortState {
  col: string;
  dir: 'asc' | 'desc';
}

export interface UIState {
  activeFilters: Record<string, FilterValue>;
  currentPage: number;
  currentSort: SortState;
  filterDirty: boolean;
  headersDirty: boolean;
  hiddenColumns: string[];
  pinnedColumns: string[];
  rowsPerPage: number;
}

export interface VirtualState {
  enabled: boolean;
  end: number;
  start: number;
  total: number;
}
