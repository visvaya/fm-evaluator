/**
 * Resolves a header that names several columns ("Abs", "Nat"), from its neighbours and from the
 * categories present anywhere in the file.
 *
 * Views with few columns may give a header no telling neighbour; the categories of the whole file
 * (the global anchors) still do.
 */

export type Confidence = 'high' | 'low' | 'medium';

/** The column an ambiguous header stands for when its context fits. */
export interface ContextRule {
  neighbors?: readonly string[] | undefined;
  target: string;
}

/** The parts of a language config that map headers. */
export interface MappingConfig {
  ambiguous?:
    | Readonly<Record<string, { context?: Readonly<Record<string, ContextRule>> }>>
    | undefined;
  headers?: Readonly<Record<string, readonly string[] | string>> | undefined;
}

export interface CategoryLookup {
  get: (schemaId: string) => null | undefined | { category?: string };
  getByCategory: (category: string) => readonly string[];
}

export interface HeaderResolution {
  alternatives: string[];
  confidence: Confidence;
  requiresUserVerification?: boolean;
  schemaId: string;
  score: number;
}

export interface AmbiguousHeaderRequest {
  allHeaders: readonly string[];
  /** Columns mapped so far; a schema field goes to one column. */
  columnMap: Readonly<Record<string, string>>;
  config: MappingConfig;
  header: string;
  index: number;
  schemaRegistry: CategoryLookup;
}

interface Score {
  schemaId: string;
  score: number;
}

interface Surroundings {
  config: MappingConfig;
  file: ReadonlySet<string>;
  neighbors: ReadonlySet<string>;
  /** The neighbours as a list, where a repeated one counts each time. */
  neighborList: readonly string[];
  schemaRegistry: CategoryLookup;
}

// Columns looked at on each side of the header.
const NEIGHBOR_RADIUS = 5;
// The score of a header that only one column lists.
const ONLY_CANDIDATE_SCORE = 10;

/** Zero-width spaces are common in Chinese, Japanese and Korean exports. */
export const stripZeroWidth = (header: string): string => header.replaceAll('\u200B', '');

/** The headers a language config lists for a column. */
export function variantsOf(config: MappingConfig, schemaId: string): readonly string[] {
  const variants = config.headers?.[schemaId] ?? [];
  return typeof variants === 'string' ? [variants] : variants;
}

// Case, spaces and dots do not tell two headers apart.
const foldHeader = (text: string): string => text.toLowerCase().replaceAll(/[\s.]/g, '');

/**
 * A listed header that differs only in case, spaces and dots. Anything looser reads another
 * column: "Int/90" is one letter run away from "Sprints/90", "Cr C/90" from "Ch C/90". An
 * unmapped column is reported to the user, a wrong one is not.
 */
export function looseMatch(header: string, config: MappingConfig): null | string {
  const wanted = foldHeader(header);
  const [schemaId, other] = Object.keys(config.headers ?? {}).filter((id) =>
    variantsOf(config, id).some((variant) => foldHeader(variant) === wanted)
  );
  return schemaId !== undefined && other === undefined ? schemaId : null;
}

// The columns that list a header as written, or else the one a looser spelling tells.
function candidatesOf(header: string, config: MappingConfig): readonly string[] {
  const listed = Object.keys(config.headers ?? {}).filter((id) =>
    variantsOf(config, id).includes(header)
  );
  if (listed.length > 0) return listed;
  const loose = looseMatch(header, config);
  return loose === null ? [] : [loose];
}

// How many columns of a category have one of their headers among `headers`.
function countCategory(
  category: string,
  headers: ReadonlySet<string>,
  { config, schemaRegistry }: Surroundings
): number {
  return schemaRegistry
    .getByCategory(category)
    .filter((id) => variantsOf(config, id).some((variant) => headers.has(variant))).length;
}

/** A rule's score: 2 per listed neighbour and 1 per column of the target's category in the file. */
function scoreRule(rule: ContextRule, surroundings: Surroundings): Score {
  const { file, neighborList, schemaRegistry } = surroundings;
  const schemaId = rule.target;
  const listed = neighborList.filter((neighbor) => rule.neighbors?.includes(neighbor)).length * 2;
  const category = schemaRegistry.get(schemaId)?.category;
  const present = category ? countCategory(category, file, surroundings) : 0;
  return { schemaId, score: listed + present };
}

/**
 * The score of a candidate without a rule: 1 per column of its category in the file and 2 more for
 * each of them among the neighbours.
 */
function scoreCandidate(schemaId: string, surroundings: Surroundings): Score[] {
  const { file, neighbors, schemaRegistry } = surroundings;
  const category = schemaRegistry.get(schemaId)?.category;
  if (!category) return [];

  const score =
    countCategory(category, file, surroundings) +
    countCategory(category, neighbors, surroundings) * 2;
  return [{ schemaId, score }];
}

/**
 * How sure the choice is: high for a score of 4 that leads by 2, medium for 2 that leads by 1.
 * A column already mapped elsewhere lowers high to medium and the rest to low.
 */
function confidenceOf(score: number, lead: number, alreadyMapped: boolean): Confidence {
  if (score >= 4 && lead >= 2) return alreadyMapped ? 'medium' : 'high';
  if (score >= 2 && lead >= 1 && !alreadyMapped) return 'medium';
  return 'low';
}

/**
 * The best scored column; the first of equal ones. A column mapped elsewhere gives way to the
 * best free candidate, and where none is free the user decides.
 */
function chooseColumn(
  scores: readonly Score[],
  columnMap: Readonly<Record<string, string>>
): HeaderResolution | null {
  const ranked = scores.toSorted((left, right) => right.score - left.score);
  const [best, second] = ranked;
  if (!best || best.score <= 0) return null;

  const mapped = new Set(Object.values(columnMap));
  const alreadyMapped = mapped.has(best.schemaId);
  const rest = ranked.slice(1).map((entry) => entry.schemaId);

  if (alreadyMapped && second) {
    const free = ranked.find((entry) => !mapped.has(entry.schemaId));
    if (!free) {
      return {
        alternatives: rest,
        confidence: 'low',
        requiresUserVerification: true,
        schemaId: best.schemaId,
        score: best.score
      };
    }
    return {
      alternatives: ranked.map((e) => e.schemaId).filter((id) => id !== free.schemaId),
      confidence: confidenceOf(free.score, best.score - free.score, false),
      schemaId: free.schemaId,
      score: free.score
    };
  }

  const lead = second ? best.score - second.score : best.score;
  return {
    alternatives: rest,
    confidence: confidenceOf(best.score, lead, alreadyMapped),
    schemaId: best.schemaId,
    score: best.score
  };
}

/** The column an ambiguous header stands for, or null when nothing speaks for any. */
export function resolveAmbiguous(request: AmbiguousHeaderRequest): HeaderResolution | null {
  const { columnMap, config, index, schemaRegistry } = request;
  const header = stripZeroWidth(request.header);
  const allHeaders = request.allHeaders.map(stripZeroWidth);
  const neighborList = allHeaders.slice(
    Math.max(0, index - NEIGHBOR_RADIUS),
    index + NEIGHBOR_RADIUS + 1
  );
  const surroundings = {
    config,
    file: new Set(allHeaders),
    neighborList,
    neighbors: new Set(neighborList),
    schemaRegistry
  };

  const rules = config.ambiguous?.[header]?.context;
  if (rules) {
    const scores = Object.values(rules).map((rule) => scoreRule(rule, surroundings));
    return chooseColumn(scores, columnMap);
  }

  const candidates = candidatesOf(header, config);
  const [only] = candidates;
  if (only !== undefined && candidates.length === 1) {
    return { alternatives: [], confidence: 'high', schemaId: only, score: ONLY_CANDIDATE_SCORE };
  }
  const scores = candidates.flatMap((id) => scoreCandidate(id, surroundings));
  return chooseColumn(scores, columnMap);
}
