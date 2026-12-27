import {
  headerAnswerSchema,
  type HeaderMappingDialog,
  type HeaderMappingRow
} from '../data/importDialogs';
import { t } from '../lib/i18nBridge';

type ColumnMap = Record<number, string>;
type UserMappings = Record<string, null | string>;

export function extractHeadersForRemap(html: string, normalizeHeader: (header: unknown) => string) {
  // Remap works on a local HTML snapshot, so DOMParser here is intentional.
  // eslint-disable-next-line no-restricted-globals -- remap parses a local HTML snapshot, not application markup
  const documentSnapshot = new DOMParser().parseFromString(html, 'text/html');
  const table = documentSnapshot.querySelector('table');
  if (!table) {
    throw new Error('No table found in file');
  }

  return [...table.querySelectorAll('th')].map((headerCell) =>
    normalizeHeader(headerCell.textContent)
  );
}

export function buildHeadersToMap(
  headers: string[],
  currentColumnMap: ColumnMap
): HeaderMappingRow[] {
  return headers.map((header, index) => ({
    autoMappedTo: currentColumnMap[index] ?? null,
    header,
    index,
    isAmbiguous: false,
    isAutoMapped: Boolean(currentColumnMap[index])
  }));
}

export async function requestUserMappings({
  currentColumnMap,
  fileName,
  HeaderMappingModal,
  headers,
  languageConfig,
  schemaRegistry
}: {
  currentColumnMap: ColumnMap;
  fileName: string;
  HeaderMappingModal: HeaderMappingDialog;
  headers: string[];
  languageConfig: unknown;
  schemaRegistry: unknown;
}) {
  const headerModal = new HeaderMappingModal();

  const answer = await headerModal.show(
    buildHeadersToMap(headers, currentColumnMap),
    schemaRegistry,
    headers,
    languageConfig,
    currentColumnMap,
    fileName
  );
  const { data: userMappings, error } = headerAnswerSchema.safeParse(answer);
  if (userMappings === undefined) {
    throw new Error(t('import_app_incomplete', 'ui'), { cause: error });
  }
  return userMappings;
}

export function buildUpdatedColumnMap(currentColumnMap: ColumnMap, userMappings: UserMappings) {
  const removedColumns = new Set(
    Object.entries(userMappings)
      .filter(([, schemaId]) => !schemaId)
      .map(([columnIndex]) => Number.parseInt(columnIndex, 10))
  );
  const addedEntries = Object.entries(userMappings)
    .filter((entry): entry is [string, string] => Boolean(entry[1]))
    .map(([columnIndex, schemaId]) => [Number.parseInt(columnIndex, 10), schemaId] as const);

  return Object.fromEntries([
    ...Object.entries(currentColumnMap).filter(
      ([columnIndex]) => !removedColumns.has(Number.parseInt(columnIndex, 10))
    ),
    ...addedEntries
  ]);
}
