/**
 * SmartHeaderMapper - Maps the headers of an export to schema IDs.
 *
 * In this order:
 * 1. a header that names several columns goes to the context resolver,
 * 2. an exact match of a listed header,
 * 3. a match that ignores case, spaces and dots.
 */
import {
  resolveAmbiguous,
  stripZeroWidth,
  variantsOf,
  type CategoryLookup,
  type Confidence,
  type HeaderResolution,
  type MappingConfig
} from './contextResolver';
// Headers that only one export language writes, or nearly so.
import signatures from './languageSignatures.json';

interface Registry extends CategoryLookup {
  has: (schemaId: string) => boolean;
}

export interface AmbiguousHeader {
  alternatives: string[];
  autoMappedTo: null | string;
  confidence: Confidence;
  /** The column that already holds the field. */
  duplicateOf?: number;
  header: string;
  index: number;
  isDuplicate?: boolean;
  requiresUserVerification?: boolean;
  score: number;
}

export interface HeaderMapping {
  ambiguousHeaders: AmbiguousHeader[];
  /** Column index to schema ID. */
  columnMap: Record<string, string>;
  unmappedHeaders: { header: string; index: number }[];
}

interface Lookup {
  config: MappingConfig;
  exact: ReadonlyMap<string, string>;
  /** Headers that several columns carry, in the config or in the file. */
  repeated: ReadonlySet<string>;
}

// Case, spaces and dots do not tell two headers apart.
const foldHeader = (text: string): string => text.toLowerCase().replaceAll(/[\s.]/g, '');

// The names that occur more than once.
function repeatsOf(names: readonly string[]): string[] {
  const seen = new Set<string>();
  return names.filter((name) => seen.size === seen.add(name).size);
}

// Headers listed once map directly; the repeated ones are for the context resolver.
function lookupOf(config: MappingConfig, fileHeaders: readonly string[]): Lookup {
  const listed = Object.keys(config.headers ?? {}).flatMap((schemaId) =>
    variantsOf(config, schemaId).map((variant) => ({ schemaId, variant }))
  );
  const listedRepeats = new Set(repeatsOf(listed.map((entry) => entry.variant)));
  const exact = new Map(
    listed
      .filter((entry) => !listedRepeats.has(entry.variant))
      .map((entry) => [entry.variant, entry.schemaId])
  );
  return { config, exact, repeated: new Set([...listedRepeats, ...repeatsOf(fileHeaders)]) };
}

/**
 * A listed header that differs only in case, spaces and dots. Anything looser reads another
 * column: "Int/90" is one letter run away from "Sprints/90", "Cr C/90" from "Ch C/90". An
 * unmapped column is reported to the user, a wrong one is not.
 */
function looseMatch(header: string, config: MappingConfig): null | string {
  const wanted = foldHeader(header);
  const [schemaId, other] = Object.keys(config.headers ?? {}).filter((id) =>
    variantsOf(config, id).some((variant) => foldHeader(variant) === wanted)
  );
  return schemaId !== undefined && other === undefined ? schemaId : null;
}

/** The export language whose own headers the file shows most of; English where none does. */
function detectLanguage(headers: readonly string[]): string {
  const present = new Set(headers.map(stripZeroWidth));
  const count = (names: readonly string[]) => names.filter((name) => present.has(name)).length;
  let best = { language: 'en', score: count(signatures.en) };

  for (const [language, names] of Object.entries(signatures)) {
    const score = count(names);
    if (score > best.score) best = { language, score };
  }

  return best.language;
}

// What the user is asked about a header whose field another column already holds.
const duplicateEntry = (
  resolution: HeaderResolution,
  header: string,
  index: number,
  duplicateOf: number
): AmbiguousHeader => ({
  alternatives: resolution.alternatives,
  autoMappedTo: null,
  confidence: 'low',
  duplicateOf,
  header,
  index,
  isDuplicate: true,
  score: resolution.score
});

// What the user is asked about an unsure choice; null where the resolver is sure enough.
function unsureEntry(
  resolution: HeaderResolution,
  header: string,
  index: number
): AmbiguousHeader | null {
  const {
    alternatives,
    confidence,
    requiresUserVerification = false,
    schemaId,
    score
  } = resolution;
  if (!requiresUserVerification && confidence !== 'low') return null;
  return {
    alternatives,
    autoMappedTo: requiresUserVerification ? null : schemaId,
    confidence,
    header,
    index,
    requiresUserVerification,
    score
  };
}

interface Column {
  header: string;
  index: number;
  /** The header without zero-width spaces, for matching. */
  name: string;
}

interface Match {
  /** The context resolver's answer, for a repeated header. */
  resolution: HeaderResolution | null;
  schemaId: null | string;
}

function matchHeader(
  { header, index, name }: Column,
  lookup: Lookup,
  request: { columnMap: HeaderMapping['columnMap']; headers: readonly string[]; registry: Registry }
): Match {
  const { config, exact, repeated } = lookup;
  if (!repeated.has(name) && !config.ambiguous?.[name]) {
    return { resolution: null, schemaId: exact.get(name) ?? looseMatch(name, config) };
  }

  const resolution = resolveAmbiguous({
    allHeaders: request.headers,
    columnMap: request.columnMap,
    config,
    header,
    index,
    schemaRegistry: request.registry
  });
  // Where the user has to verify, nothing is mapped yet
  const schemaId = resolution && !resolution.requiresUserVerification ? resolution.schemaId : null;
  return { resolution, schemaId };
}

/**
 * Gives the column its field. Where an earlier column holds it, a repeated header is asked about
 * and any other one is read too.
 */
function placeColumn(
  { header, index }: Column,
  { resolution, schemaId, unsure }: Match & { schemaId: string; unsure: boolean },
  { ambiguousHeaders, columnMap }: HeaderMapping
): void {
  const mappedAt = Object.keys(columnMap).find((column) => columnMap[column] === schemaId);
  if (mappedAt === undefined) {
    columnMap[index] = schemaId;
    return;
  }
  if (resolution) {
    // Replaces the unsure entry of this column, if there is one
    if (unsure) ambiguousHeaders.pop();
    ambiguousHeaders.push(duplicateEntry(resolution, header, index, Number(mappedAt)));
    return;
  }
  console.warn(
    `[SmartHeaderMapper] Duplicate mapping: header "${header}" at column ${index + 1} maps to ${schemaId} which is already mapped at column ${Number(mappedAt) + 1}`
  );
  columnMap[index] = schemaId;
}

/** Maps each header to a schema ID, and reports the headers it cannot or is unsure of. */
function mapHeaders(
  headers: readonly string[],
  languageConfig: MappingConfig,
  schemaRegistry: Registry
): HeaderMapping {
  const names = headers.map(stripZeroWidth);
  const lookup = lookupOf(languageConfig, names);
  const mapping: HeaderMapping = { ambiguousHeaders: [], columnMap: {}, unmappedHeaders: [] };
  const { ambiguousHeaders, columnMap, unmappedHeaders } = mapping;
  const request = { columnMap, headers, registry: schemaRegistry };

  for (const [index, name] of names.entries()) {
    const header = headers[index] ?? name; // The original one, for context and display
    const column = { header, index, name };
    const { resolution, schemaId } = matchHeader(column, lookup, request);
    const unsure = resolution ? unsureEntry(resolution, header, index) : null;
    if (unsure) ambiguousHeaders.push(unsure);

    if (!schemaId) unmappedHeaders.push({ header, index });
    // A column of the language config that the registry no longer has is skipped silently
    else if (schemaRegistry.has(schemaId)) {
      placeColumn(column, { resolution, schemaId, unsure: unsure !== null }, mapping);
    }
  }

  return mapping;
}

export const smartHeaderMapper = { detectLanguage, mapHeaders };
