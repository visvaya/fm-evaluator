import { IMPORT_LIMITS } from '@/config/importLimits';

import { t } from '../lib/i18nBridge';
import { createNormalizationConfig } from '../parsing/normalizationConfig';
import { parseWageRange } from '../parsing/parsers/wageParser';
import { compareCodeUnits } from '../utils/compareCodeUnits';

import { calculateMissingColumns } from './calculateMissingColumns';
import { computeStructureHash } from './computeStructureHash';
import { detectFileType } from './detectFileType';
import { extractAgeFromDob } from './extractAgeFromDob';
import {
  applyFormatCorrections,
  formatCorrections,
  type FormatSettings,
  type ParsedFormatContext
} from './formatCorrections';
import {
  formatAnswerSchema,
  formatSettingsSchema,
  headerAnswerSchema,
  savedFormatSchema,
  type HeaderMappingRow
} from './importDialogs';
import { readImportedRows, type CutCellCount } from './importedCellText';
import { createImportCancelledError, createImportTableLimitError } from './importErrors';
import { normalizeHeader } from './normalizeHeader';
import { readHeaderCells } from './tableHeaders';

import type { LanguageConfigLoader } from '../config/languageConfigLoader';
import type { HeaderMapping, smartHeaderMapper } from '../mapping/smartHeaderMapper';
import type { formatInspector } from '../parsing/formatInspector';
import type { FormatContext, NormalizationConfig, ParsedCell } from '../parsing/parserTypes';
import type { universalParser } from '../parsing/universalParser';
import type { LanguageConfig } from '../schema/contracts';
import type { SchemaRegistry } from '../schema/schemaRegistry';
import type { PlayerRow } from './playerRow';

export interface ParseSessionState {
  bulkFormatSettings: FormatSettings | null;
  formatContexts: Map<string, ParsedFormatContext>;
}

export interface ParseHTMLWithNewSystemDeps {
  detectedLanguage: string;
  fileId: string;
  fileQueueLength?: number;
  formatInspector: Pick<typeof formatInspector, 'analyze'>;
  html: string;
  languageConfigLoader: Pick<LanguageConfigLoader, 'loadLanguageConfig'>;
  preMappedColumnMap?: null | Record<string, string>;
  progressCallback?: ((stage: string, details?: unknown) => void) | null;
  schemaRegistry: Pick<
    SchemaRegistry,
    'get' | 'getAllIds' | 'getByCategory' | 'getLegacyHeaderName' | 'has'
  >;
  sessionState: ParseSessionState;
  smartHeaderMapper: Pick<typeof smartHeaderMapper, 'mapHeaders'>;
  universalParser: Pick<typeof universalParser, 'parse'>;
}

export interface ParseHTMLWithNewSystemResult {
  columnMap: Record<string, null | string>;
  cutCells: CutCellCount[];
  data: PlayerRow[];
  detectedLanguage: string;
  detectedType: string;
  formatContext: ParsedFormatContext;
  missingOptional: string[];
  missingRequired: string[];
  /** Header structure hash; the caller records it with the import once the parse succeeded. */
  structureHash: string;
}

export async function parseHTMLWithNewSystemData(
  deps: ParseHTMLWithNewSystemDeps
): Promise<ParseHTMLWithNewSystemResult> {
  const {
    html,
    detectedLanguage,
    fileId,
    fileQueueLength = 1,
    preMappedColumnMap = null,
    progressCallback = null,
    languageConfigLoader,
    smartHeaderMapper,
    schemaRegistry,
    formatInspector,
    universalParser,
    sessionState
  } = deps;

  console.log(`[DataProcessor] Starting _parseHTMLWithNewSystem for fileId: ${fileId}`);
  const startTime = performance.now();

  const updateProgress = (stage: string, details: object = {}) => {
    if (progressCallback) {
      progressCallback(stage, details);
    }
  };

  updateProgress('detecting');
  const domParser = new DOMParser();
  const doc = domParser.parseFromString(html, 'text/html');
  const table = doc.querySelector('table');

  if (!table) {
    throw new Error(t('import_no_table', 'ui'));
  }

  const tableRows = [...table.querySelectorAll('tr')];
  const dataRowCount = Math.max(0, tableRows.length - 1);
  if (dataRowCount > IMPORT_LIMITS.importRowCount) {
    throw createImportTableLimitError(
      t('import_too_many_rows', 'ui', { limit: IMPORT_LIMITS.importRowCount, rows: dataRowCount })
    );
  }

  const headerCells = readHeaderCells(table);
  console.log(`[DataProcessor] Table found, extracting headers...`);
  const headers = headerCells.map((th) => normalizeHeader(th.textContent));
  console.log(`[DataProcessor] Extracted ${headers.length} headers`);

  updateProgress('mapping', { stage: 'loading_config' });
  console.log(`[DataProcessor] Loading language config for: ${detectedLanguage}`);
  let languageConfig: LanguageConfig;
  try {
    languageConfig = await languageConfigLoader.loadLanguageConfig(detectedLanguage);
    console.log(`[DataProcessor] Language config loaded successfully`);
  } catch (error) {
    console.error('[DataProcessor] Failed to load language config for', detectedLanguage, error);
    throw new Error(t('import_language_config_failed', 'ui', { language: detectedLanguage }));
  }

  let columnMap: Record<string, string>;
  let unmappedHeaders: HeaderMapping['unmappedHeaders'] = [];
  let ambiguousHeaders: HeaderMapping['ambiguousHeaders'] = [];

  if (preMappedColumnMap) {
    console.log(`[DataProcessor] Using pre-mapped columnMap`);
    updateProgress('mapping', { stage: 'using_premapped' });
    columnMap = preMappedColumnMap;
    console.log(`[DataProcessor] Using pre-mapped columnMap, skipping modal`);
  } else {
    updateProgress('mapping', { stage: 'mapping_headers' });
    console.log(`[DataProcessor] Mapping headers to schema IDs...`);
    const mappingResult = smartHeaderMapper.mapHeaders(headers, languageConfig, schemaRegistry);
    ({ ambiguousHeaders, columnMap, unmappedHeaders } = mappingResult);
    console.log(
      `[DataProcessor] Header mapping complete. Mapped: ${Object.keys(columnMap).length}, Unmapped: ${unmappedHeaders.length}, Ambiguous (low confidence): ${ambiguousHeaders.length}`
    );
  }

  let detectedType = detectFileType(columnMap, schemaRegistry);
  console.log(
    `[DataProcessor] Detected file type: ${detectedType.type} (attributes: ${detectedType.attributeCount}, statistics: ${detectedType.statisticCount}, total: ${detectedType.totalCount})`
  );

  let missingColumns = calculateMissingColumns(
    detectedType.type,
    columnMap,
    schemaRegistry,
    headers,
    languageConfig
  );
  console.log(
    `[DataProcessor] Missing required: ${missingColumns.missingRequired.length}, Missing optional: ${missingColumns.missingOptional.length}`
  );
  if (missingColumns.missingRequired.length > 0) {
    console.log(
      `[DataProcessor] Missing required columns: ${missingColumns.missingRequired.join(', ')}`
    );
  }
  if (missingColumns.missingOptional.length > 0) {
    console.log(
      `[DataProcessor] Missing optional columns: ${missingColumns.missingOptional.join(', ')}`
    );
  }
  if (ambiguousHeaders.length > 0) {
    console.log(
      `[DataProcessor] Ambiguous headers that may need verification: ${ambiguousHeaders.map((h) => `${h.header} (col ${h.index + 1})`).join(', ')}`
    );
  }

  if (
    !preMappedColumnMap &&
    (unmappedHeaders.length > 0 || ambiguousHeaders.length > 0) &&
    window.HeaderMappingModal !== undefined
  ) {
    const loadingOverlay = document.querySelector<HTMLElement>('#loading-overlay');
    if (loadingOverlay) loadingOverlay.style.display = 'none';

    const seenIndices = new Set<number>();
    const allHeadersToMap: HeaderMappingRow[] = [];

    for (const h of ambiguousHeaders) {
      allHeadersToMap.push({ ...h, isAmbiguous: true, isAutoMapped: true });
      seenIndices.add(h.index);
    }
    for (const h of unmappedHeaders) {
      if (!seenIndices.has(h.index)) {
        allHeadersToMap.push({ ...h, isAmbiguous: false, isAutoMapped: false });
        seenIndices.add(h.index);
      }
    }

    console.log(
      `[DataProcessor] Showing header mapping modal for ${unmappedHeaders.length} unmapped headers and ${ambiguousHeaders.length} ambiguous headers (${allHeadersToMap.length} total after deduplication)`
    );

    if (typeof window.HeaderMappingModal !== 'function') {
      console.error(
        'HeaderMappingModal is not available. Make sure src/ui/HeaderMappingModal.js is loaded.'
      );
      throw new Error(t('import_app_incomplete', 'ui'));
    }

    const headerModal = new window.HeaderMappingModal();
    const headerFileName = fileId ? fileId.split('_').slice(0, -1).join('_') : 'unknown';
    const answer = await headerModal.show(
      allHeadersToMap,
      schemaRegistry,
      headers,
      languageConfig,
      columnMap,
      headerFileName
    );

    if (loadingOverlay) loadingOverlay.style.display = 'flex';

    const { data: userMappings, error: unreadMappings } = headerAnswerSchema.safeParse(answer);
    if (userMappings === undefined) {
      throw new Error(t('import_app_incomplete', 'ui'), { cause: unreadMappings });
    }

    if (userMappings === null) {
      console.log(
        '[DataProcessor] User cancelled modal. Removing low-confidence auto-mappings for ambiguous/unmapped headers.'
      );

      for (const ambiguousHeader of ambiguousHeaders) {
        if (columnMap[ambiguousHeader.index] === ambiguousHeader.autoMappedTo) {
          delete columnMap[ambiguousHeader.index];
          console.log(
            `[DataProcessor] Removed auto-mapping for ambiguous header "${ambiguousHeader.header}" at column ${ambiguousHeader.index + 1}`
          );
        }
      }
      for (const unmappedHeader of unmappedHeaders) {
        delete columnMap[unmappedHeader.index];
        console.log(
          `[DataProcessor] Removed mapping for unmapped header "${unmappedHeader.header}" at column ${unmappedHeader.index + 1}`
        );
      }

      detectedType = detectFileType(columnMap, schemaRegistry);
      missingColumns = calculateMissingColumns(
        detectedType.type,
        columnMap,
        schemaRegistry,
        headers,
        languageConfig
      );
      console.log(
        `[DataProcessor] Recalculated after cancel - File type: ${detectedType.type}, Missing required: ${missingColumns.missingRequired.length}, Missing optional: ${missingColumns.missingOptional.length}`
      );

      const hasRequiredColumns =
        columnMap &&
        Object.values(columnMap).includes('basic_uid') &&
        Object.values(columnMap).includes('basic_name');

      if (hasRequiredColumns) {
        console.log(
          '[DataProcessor] Required columns (UID, Name) still present after removing ambiguous mappings. Allowing file processing.'
        );
      } else {
        throw new Error(t('import_mapping_cancelled', 'ui'));
      }
    } else {
      for (const [columnIndexStr, schemaId] of Object.entries(userMappings)) {
        const columnIndex = parseInt(columnIndexStr);
        if (isNaN(columnIndex) || columnIndex < 0 || columnIndex >= headers.length) {
          console.warn(`[DataProcessor] Invalid column index in userMappings: ${columnIndexStr}`);
          continue;
        }
        if (schemaId) {
          columnMap[columnIndex] = schemaId;
        } else {
          delete columnMap[columnIndex];
        }
      }

      console.log(
        `[DataProcessor] Recalculating file type and missing columns after user mappings...`
      );
      detectedType = detectFileType(columnMap, schemaRegistry);
      console.log(
        `[DataProcessor] Updated file type: ${detectedType.type} (attributes: ${detectedType.attributeCount}, statistics: ${detectedType.statisticCount}, total: ${detectedType.totalCount})`
      );

      missingColumns = calculateMissingColumns(
        detectedType.type,
        columnMap,
        schemaRegistry,
        headers,
        languageConfig
      );
      console.log(
        `[DataProcessor] Updated missing columns - Required: ${missingColumns.missingRequired.length}, Optional: ${missingColumns.missingOptional.length}`
      );
      if (missingColumns.missingRequired.length > 0) {
        console.log(
          `[DataProcessor] Missing required columns: ${missingColumns.missingRequired.join(', ')}`
        );
      }
      if (missingColumns.missingOptional.length > 0) {
        console.log(
          `[DataProcessor] Missing optional columns: ${missingColumns.missingOptional.join(', ')}`
        );
      }
    }
  }

  const { cutCells, rows: fileData } = readImportedRows({
    columnIndices: Object.keys(columnMap)
      .map((colIndexStr) => parseInt(colIndexStr, 10))
      .filter((colIdx) => !isNaN(colIdx)),
    headers,
    rows: tableRows.slice(1)
  });

  let formatContext: ParsedFormatContext;
  let normalizationConfig: NormalizationConfig | null = null;
  let skipFormatModal = false;

  if (!sessionState.bulkFormatSettings) {
    try {
      const bulkSettingsStr = sessionStorage.getItem('bulkFormatSettings');
      if (bulkSettingsStr) {
        sessionState.bulkFormatSettings = formatSettingsSchema.parse(JSON.parse(bulkSettingsStr));
      }
    } catch (error) {
      console.warn(
        '[DataProcessor] Failed to parse bulk format settings from sessionStorage:',
        error
      );
    }
  }

  const structureHash = computeStructureHash(headers);

  updateProgress('analyzing', { rowCount: fileData.length, stage: 'format_analysis' });
  console.log(`[DataProcessor] Analyzing format for ${fileData.length} rows...`);
  const detected: FormatContext = formatInspector.analyze(
    fileData,
    columnMap,
    schemaRegistry,
    fileId
  );

  if (sessionState.bulkFormatSettings) {
    console.log('[DataProcessor] Using bulk format settings');
    formatContext = applyFormatCorrections(detected, sessionState.bulkFormatSettings);
    normalizationConfig = createNormalizationConfig(sessionState.bulkFormatSettings);
  } else {
    formatContext = detected;
    console.log(
      `[DataProcessor] Format analysis complete. Confidence: ${formatContext.confidence}`
    );

    let shouldShowModal = false;
    let showOptionalModal = false;

    if (formatContext.confidence < 0.9) {
      const savedSettings = localStorage.getItem(`structureHash_${structureHash}`);
      if (savedSettings) {
        try {
          const settings = savedFormatSchema.parse(JSON.parse(savedSettings));
          // Only the user's corrections: an entry with every format of one file is ignored.
          if (settings.formatCorrections) {
            formatContext = applyFormatCorrections(detected, settings.formatCorrections);
            normalizationConfig = createNormalizationConfig(settings.formatCorrections);
            skipFormatModal = true;
            console.log(
              `[DataProcessor] Using saved format settings for structure hash ${structureHash} (confidence < 0.9)`
            );
          }
        } catch (error) {
          console.warn('[DataProcessor] Failed to parse saved settings:', error);
        }
      }
    } else {
      console.log(
        `[DataProcessor] High confidence (>= 0.9), ignoring localStorage. File format takes priority.`
      );
    }

    if (formatContext.wageFrequencies && formatContext.wageFrequencies.size > 1) {
      shouldShowModal = true;
      skipFormatModal = false;
      console.log('[DataProcessor] Mixed wage frequencies detected - showing modal');
    }
    if (
      !shouldShowModal &&
      !skipFormatModal &&
      formatContext.confidence >= 0.8 &&
      formatContext.confidence < 0.9
    ) {
      showOptionalModal = true;
      console.log('[DataProcessor] Medium confidence (0.8-0.9) - showing optional modal');
    }
    if (!skipFormatModal && formatContext.confidence < 0.8) {
      shouldShowModal = true;
      console.log('[DataProcessor] Low confidence (< 0.8) - showing modal');
    }

    const FormatVerificationModal = window.FormatVerificationModal;
    if ((shouldShowModal || showOptionalModal) && FormatVerificationModal !== undefined) {
      const loadingOverlay = document.querySelector<HTMLElement>('#loading-overlay');
      if (loadingOverlay) loadingOverlay.style.display = 'none';

      console.log(
        `[DataProcessor] Showing format verification modal (confidence: ${formatContext.confidence}, optional: ${showOptionalModal})`
      );

      if (typeof FormatVerificationModal !== 'function') {
        console.error(
          'FormatVerificationModal is not available. Make sure src/ui/FormatVerificationModal.js is loaded.'
        );
        throw new Error(t('import_app_incomplete', 'ui'));
      }

      const formatModal = new FormatVerificationModal();
      const formatFileName = fileId ? fileId.split('_').slice(0, -1).join('_') : 'unknown';
      const answer = await formatModal.show(
        formatContext,
        fileData.slice(0, 10),
        fileQueueLength,
        formatFileName,
        showOptionalModal
      );

      if (loadingOverlay) loadingOverlay.style.display = 'flex';

      const { data: userChoices, error: unreadChoices } = formatAnswerSchema.safeParse(answer);
      if (userChoices === undefined) {
        throw new Error(t('import_app_incomplete', 'ui'), { cause: unreadChoices });
      }

      if (userChoices?.cancelled) {
        if (userChoices.cancelAll) {
          console.log('[DataProcessor] User cancelled all remaining files');
          throw createImportCancelledError();
        }
        throw new Error(t('import_format_cancelled', 'ui'));
      }

      if (userChoices) {
        const corrections = formatCorrections(detected, userChoices);
        if (userChoices.applyToAll) {
          sessionState.bulkFormatSettings = corrections;
          sessionStorage.setItem(
            'bulkFormatSettings',
            JSON.stringify(sessionState.bulkFormatSettings)
          );
        }

        formatContext = { ...formatContext, ...userChoices };
        normalizationConfig = createNormalizationConfig(userChoices);

        const hashForSave = computeStructureHash(headers);
        const settingsToSave = {
          formatCorrections: corrections,
          hash: hashForSave,
          headers: headers.toSorted(compareCodeUnits),
          timestamp: Date.now()
        };
        localStorage.setItem(`structureHash_${hashForSave}`, JSON.stringify(settingsToSave));
      } else {
        // Only the optional dialog has "Skip", which keeps the detected formats.
        console.log('[DataProcessor] Optional modal skipped - using detected formats');
        normalizationConfig = createNormalizationConfig();
      }
    } else {
      if (!normalizationConfig) {
        normalizationConfig = createNormalizationConfig();
      }
    }
  }

  sessionState.formatContexts.set(fileId, formatContext);

  updateProgress('parsing', { stage: 'parsing_rows', totalRows: fileData.length });
  console.log(`[DataProcessor] Parsing ${fileData.length} rows (using WorkerParser)...`);

  const parsedColumns = new Map<string, readonly ParsedCell[]>();
  const parsingPromises: Promise<void>[] = [];

  for (const colIndexStr in columnMap) {
    const colIdx = parseInt(colIndexStr, 10);
    if (isNaN(colIdx)) continue;

    const schemaId = columnMap[colIdx];
    if (!schemaId) continue;

    const schemaInfo = schemaRegistry.get(schemaId);
    if (!schemaInfo) continue;

    const columnValues = fileData.map((row) => {
      const val = row[colIdx];
      return val !== undefined && val !== null ? val : '';
    });

    const parseTask = async () => {
      try {
        let results: ParsedCell[];
        if (window.WorkerParser) {
          results = await window.WorkerParser.parseBatch(
            columnValues,
            schemaInfo,
            formatContext,
            normalizationConfig,
            languageConfig
          );
        } else {
          console.warn(
            '[DataProcessor] WorkerParser not found, falling back to synchronous parser'
          );
          results = columnValues.map((v) =>
            universalParser.parse(v, schemaInfo, {
              formatContext,
              languageConfig,
              normalizationConfig
            })
          );
        }
        parsedColumns.set(schemaId, results);
      } catch (error) {
        console.error('[DataProcessor] Error parsing column', schemaId, error);
        parsedColumns.set(schemaId, Array.from<null>({ length: columnValues.length }).fill(null));
      }
    };
    parsingPromises.push(parseTask());
  }

  await Promise.all(parsingPromises);

  // A localized header equal to the English key of another field (Polish "Str" is Long Shots,
  // English "Str" is Strength) is not written, so it cannot pose as that field.
  const legacyNames = new Map<string, null | string>(
    Object.values(columnMap).map((schemaId) => [
      schemaId,
      schemaRegistry.getLegacyHeaderName(schemaId)
    ])
  );
  const canonicalKeys = new Set(
    schemaRegistry
      .getAllIds()
      .map((schemaId) => schemaRegistry.getLegacyHeaderName(schemaId))
      .filter(Boolean)
  );

  const data: PlayerRow[] = [];
  for (const [i, row] of fileData.entries()) {
    const obj: PlayerRow = {};

    for (const colIndexStr in columnMap) {
      const colIdx = parseInt(colIndexStr, 10);
      if (isNaN(colIdx)) continue;

      const schemaId = columnMap[colIdx];
      if (!schemaId) continue;

      const rawValue = row[colIdx];
      const colResults = parsedColumns.get(schemaId);
      const parsedValue = colResults ? colResults[i] : null;

      // Dates: the schema field gets the ISO string, displayed columns keep the FM text.
      const schema = schemaRegistry.get(schemaId);
      const schemaType = schema?.type;
      const isDate = schemaType === 'date';
      const displayValue =
        !isDate && parsedValue !== null && parsedValue !== undefined ? parsedValue : rawValue;

      const originalHeader = headers[colIdx];
      const legacyName = legacyNames.get(schemaId) ?? null;
      if (originalHeader && (originalHeader === legacyName || !canonicalKeys.has(originalHeader))) {
        obj[originalHeader] = displayValue;
      }
      if (legacyName && legacyName !== originalHeader) {
        obj[legacyName] = displayValue;
      }

      obj[schemaId] = parsedValue;

      if (
        typeof rawValue === 'string' &&
        (rawValue.includes('–') || rawValue.includes('-') || rawValue.includes('\u2014')) &&
        /\d/.test(rawValue)
      ) {
        obj[`${schemaId}_display`] = rawValue.trim();
      }

      // A money range keeps its bounds for the value and wage filters (lower bound for a
      // minimum, upper bound for a maximum), read here with the export language's units. Wage
      // bounds are in the period of the wage itself; other amounts have no period.
      const wagePeriod = schema?.supportsFrequency ? normalizationConfig : null;
      const bounds =
        schemaType === 'currency'
          ? parseWageRange(rawValue, formatContext, wagePeriod, languageConfig)
          : null;
      if (bounds) {
        obj[`${schemaId}_low`] = bounds.low;
        obj[`${schemaId}_high`] = bounds.high;
      }

      if (schemaId === 'basic_dob' && rawValue && !obj.basic_age) {
        const age = extractAgeFromDob(rawValue);
        if (age !== null) {
          obj.basic_age = age;
          obj.Age = age;
        }
      }
    }

    data.push(obj);
  }

  updateProgress('complete');
  const endTime = performance.now();
  console.log(
    `[DataProcessor] _parseHTMLWithNewSystem complete. Parsed ${data.length} rows in ${(endTime - startTime).toFixed(2)}ms`
  );

  return {
    columnMap,
    cutCells,
    data,
    detectedLanguage,
    detectedType: detectedType.type,
    formatContext,
    missingOptional: missingColumns.missingOptional,
    missingRequired: missingColumns.missingRequired,
    structureHash
  };
}
