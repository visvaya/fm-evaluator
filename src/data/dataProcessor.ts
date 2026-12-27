// Phase 5E: DataProcessor migrated from app/main.js
import { createLanguageConfigLoader } from '../config/languageConfigLoader';
import { t } from '../lib/i18nBridge';
import { smartHeaderMapper } from '../mapping/smartHeaderMapper';
import { formatInspector } from '../parsing/formatInspector';
import { universalParser } from '../parsing/universalParser';
import { schemaRegistry, type SchemaRegistry } from '../schema/schemaRegistry';
import { useSettingsStore } from '../store/useSettingsStore';

import { calculateScoresData } from './calculateScores';
import { calculateScoresForAllRolesData } from './calculateScoresForAllRoles';
import { createCleanValue, type CleanedValue, type CleanValueFn } from './cleanValue';
import { deriveProcessorStats } from './deriveStats';
import { getNumericValue } from './getNumericValue';
import { mergeProcessorData } from './mergeData';
import { normalizeHeader } from './normalizeHeader';
import { parseFeet } from './parseFeet';
import {
  parseHTMLWithNewSystemData,
  type ParseHTMLWithNewSystemDeps,
  type ParseHTMLWithNewSystemResult
} from './parseHTMLWithNewSystem';
import { parsePositions } from './parsePositions';
import {
  normalizeClubName,
  getTeamPossession,
  setTeamPossession,
  removeTeamPossession,
  resetTeamPossession,
  updatePossessionMapFromText
} from './possessionUtils';
import { readHeaderCells } from './tableHeaders';

import type { LanguageConfigLoader } from '../config/languageConfigLoader';
import type { StatDistribution } from './computeStatScore';
import type { FormatSettings, ParsedFormatContext } from './formatCorrections';
import type { PlayerRow } from './playerRow';
import type { FilterDistribution } from './roleDistributions';
import type { ScoredPlayer } from './scorePostProcessing';

const getSettings = () => useSettingsStore.getState().settings;

/** One imported file in the list; the highest file comes first. */
export type ImportedFile = Partial<
  Pick<
    ParseHTMLWithNewSystemResult,
    'columnMap' | 'cutCells' | 'formatContext' | 'missingOptional' | 'missingRequired'
  > & {
    detectedLanguage: string;
    file: File;
    headers: string[];
    html: string;
    parsedData: PlayerRow[];
    rowCount: number;
    type: string;
    valid: boolean;
  }
> & { name: string };

export class DataProcessor {
  attributes: PlayerRow[];
  bulkFormatSettings: FormatSettings | null;
  calculatedScores: ScoredPlayer[];
  defaultPossession: number;
  detectedFileLanguages: string[];
  fileStack: ImportedFile[];
  filterDistributionCache: Map<string, Record<string, FilterDistribution>>;
  formatContexts: Map<string, ParsedFormatContext>;
  formatInspector: typeof formatInspector;
  isFirstCalculation: boolean;
  languageConfigLoader: LanguageConfigLoader;

  mergedData: PlayerRow[];
  schemaRegistry: SchemaRegistry;
  smartHeaderMapper: typeof smartHeaderMapper;
  statDistributionCache: Map<string, Record<string, StatDistribution>>;
  stats: PlayerRow[];
  teamPossessionMap: Map<string, number>;
  universalParser: typeof universalParser;
  valueCache: Map<string, CleanedValue>;
  private _cleanValueFn: CleanValueFn;

  constructor() {
    this.attributes = [];
    this.bulkFormatSettings = null;
    this.stats = [];
    this.mergedData = [];
    this.calculatedScores = [];
    this.valueCache = new Map();
    this._cleanValueFn = createCleanValue(this.valueCache);
    this.statDistributionCache = new Map();
    this.filterDistributionCache = new Map();
    this.isFirstCalculation = true;
    // Map: normalized club name -> average possession in %
    this.teamPossessionMap = new Map();
    // Local fallback (usually consistent with settings.defaultPossession)
    this.defaultPossession = 50;
    // File stack: array of { file: File, name: string, type: string, rowCount: number, html: string, missingRequired: [], missingOptional: [] }
    this.fileStack = [];

    this.languageConfigLoader = createLanguageConfigLoader();
    this.schemaRegistry = schemaRegistry;
    this.smartHeaderMapper = smartHeaderMapper;
    this.formatInspector = formatInspector;
    this.universalParser = universalParser;
    // Per-file format contexts
    this.formatContexts = new Map();
  }

  async _parseHTMLWithNewSystem(
    html: string,
    detectedLanguage: string,
    fileId: string,
    fileQueueLength = 1,
    preMappedColumnMap: null | Record<number, string> = null,
    progressCallback: ParseHTMLWithNewSystemDeps['progressCallback'] = null
  ) {
    const sessionState = {
      bulkFormatSettings: this.bulkFormatSettings,
      formatContexts: this.formatContexts
    };
    const result = await parseHTMLWithNewSystemData({
      html,
      detectedLanguage,
      fileId,
      fileQueueLength,
      preMappedColumnMap,
      progressCallback,
      languageConfigLoader: this.languageConfigLoader,
      smartHeaderMapper: this.smartHeaderMapper,
      schemaRegistry: this.schemaRegistry,
      formatInspector: this.formatInspector,
      universalParser: this.universalParser,
      sessionState
    });
    this.bulkFormatSettings = sessionState.bulkFormatSettings;
    return result;
  }

  calculateScores(engine: string, position: string) {
    const result = calculateScoresData({
      engine,
      position,
      mergedData: this.mergedData,
      cleanValue: (value) => this.cleanValue(value),
      deriveStats: (player) => this.deriveStats(player),
      calculateScoresForAllRoles: (eng) => this.calculateScoresForAllRoles(eng),
      filterDistributionCache: this.filterDistributionCache,
      statDistributionCache: this.statDistributionCache,
      isFirstCalculation: this.isFirstCalculation
    });
    this.calculatedScores = result.calculatedScores;
    this.isFirstCalculation = result.isFirstCalculation;
  }

  // Calculate scores for all roles for all players (without normalization)
  calculateScoresForAllRoles(engine: string) {
    return calculateScoresForAllRolesData({
      cleanValue: (value) => this.cleanValue(value),
      engine,
      mergedData: this.mergedData,
      statDistributionCache: this.statDistributionCache,
      threshold: this.getMinMins()
    });
  }

  cleanValue(val: unknown, isWage = false) {
    return this._cleanValueFn(val, isWage);
  }

  deriveStats(player: PlayerRow) {
    deriveProcessorStats({
      cleanValue: (value) => this.cleanValue(value),
      defaultPossession: this.defaultPossession,
      getTeamPossession: (clubName) => this.getTeamPossession(clubName),
      player
    });
  }

  detectFileLanguage(headers: readonly string[]) {
    return this.smartHeaderMapper.detectLanguage(headers);
  }

  // Helper function to get minimum minutes threshold
  // Returns user-set minMins if available, otherwise adaptiveMinMins
  getMinMins() {
    const s = getSettings();
    return s.minMins === null ? s.adaptiveMinMins || null : s.minMins;
  }

  getNumericValue(val: unknown, useAverageForRanges = false, isWage = false) {
    return getNumericValue(val, useAverageForRanges, isWage);
  }

  getTeamPossession(clubName: unknown) {
    return getTeamPossession(this.teamPossessionMap, clubName);
  }

  mergeData(mergeMode = false) {
    this.isFirstCalculation = true;
    this.mergedData = mergeProcessorData(
      {
        attributes: this.attributes,
        cleanValue: (value) => this.cleanValue(value),
        fileStack: this.fileStack,
        parseFeet: (player) => this.parseFeet(player),
        parsePositions: (position) => this.parsePositions(position),
        schemaRegistry: this.schemaRegistry,
        stats: this.stats
      },
      mergeMode
    );
    this.statDistributionCache.clear();
    this.filterDistributionCache.clear();
    this.valueCache.clear();
  }

  normalizeClubName(name: unknown) {
    return normalizeClubName(name);
  }

  normalizeHeader(header: string) {
    return normalizeHeader(header);
  }
  parseFeet(player: PlayerRow) {
    return parseFeet(player);
  }
  /** "Apply to all" holds until the import batch that set it ends. */
  forgetBulkFormatSettings() {
    this.bulkFormatSettings = null;
    sessionStorage.removeItem('bulkFormatSettings');
  }

  async parseHTML(
    html: string,
    forceType: null | string = null,
    append = false,
    file: File | null = null,
    preMappedColumnMap: null | Record<number, string> = null,
    progressCallback: ParseHTMLWithNewSystemDeps['progressCallback'] = null,
    batchInfo: null | { current: number; total: number } = null
  ) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const table = doc.querySelector('table');
    if (!table) throw new Error(t('import_no_table', 'ui'));
    const headerCells = readHeaderCells(table);
    // Normalize headers: remove extra spaces, normalize Unicode
    const headers = headerCells.map((th) => this.normalizeHeader(th.textContent));

    // Detect file language automatically
    const detectedLanguage = this.detectFileLanguage(headers);

    if (!file) {
      throw new Error(t('import_app_incomplete', 'ui'));
    }

    const fileId = `${file.name}_${Date.now()}`;
    // Calculate queue length for UI purposes
    // If batchInfo is provided, use it. Otherwise assume single file or use fileStack length as fallback
    const fileQueueLength = batchInfo
      ? batchInfo.total - batchInfo.current + 1
      : this.fileStack.length + 1;

    const result = await this._parseHTMLWithNewSystem(
      html,
      detectedLanguage,
      fileId,
      fileQueueLength,
      preMappedColumnMap,
      progressCallback
    );

    // Record the detected language only after the file was accepted, so a rejected file does
    // not influence the post-import language decision.
    if (!this.detectedFileLanguages) {
      this.detectedFileLanguages = [];
    }
    this.detectedFileLanguages.push(detectedLanguage);

    // Use detected type from result, or fallback to forceType if provided, or 'both' as default
    const type = result.detectedType || forceType || 'both';
    // Don't convert 'complete' to 'both' - complete files should stay complete

    // Store data based on type. The collections are replaced, never pushed into: a file typed
    // 'both' puts the same array in several places, including its file-stack entry.
    const parsed = result.data;
    const withRows = (rows: PlayerRow[]) => (append ? [...rows, ...parsed] : parsed);
    if (type !== 'stats') {
      this.attributes = withRows(this.attributes);
    }
    if (type !== 'attr') {
      this.stats = withRows(this.stats);
    }

    // Create file metadata
    const fileMetadata = {
      columnMap: result.columnMap,
      cutCells: result.cutCells,
      detectedLanguage: detectedLanguage,
      file: file,
      formatContext: result.formatContext,
      headers,
      html: html,
      missingOptional: result.missingOptional || [],
      missingRequired: result.missingRequired || [],
      name: file.name,
      parsedData: result.data,
      rowCount: result.data.length,
      type: type, // Keep original type (complete, both, attr, stats)
      valid: true
    };

    this.fileStack.unshift(fileMetadata);

    const typeLabels: Record<string, string> = {
      attr: 'Atrybuty',
      both: 'Niekompletny',
      complete: 'Kompletny',
      stats: 'Statystyki'
    };
    return {
      missingOptional: result.missingOptional || [],
      missingRequired: result.missingRequired || [],
      rowCount: result.data.length,
      structureHash: result.structureHash,
      type: typeLabels[type] || 'Nieznany',
      typeCode: type,
      valid: true
    };
  }

  parsePositions(str: unknown) {
    return parsePositions(str);
  }
  removeTeamPossession(clubName: unknown) {
    removeTeamPossession(this.teamPossessionMap, clubName);
  }

  resetTeamPossession() {
    resetTeamPossession(this.teamPossessionMap);
  }

  setTeamPossession(clubName: unknown, possession: unknown) {
    setTeamPossession(this.teamPossessionMap, clubName, possession);
  }

  updatePossessionMapFromText(textData: unknown) {
    updatePossessionMapFromText(this.teamPossessionMap, textData);
  }
}

export const processor = new DataProcessor();
