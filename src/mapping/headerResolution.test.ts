// The limits of header resolution: scores, confidence and neighbourhood, computed by hand.
import { describe, expect, it, vi } from 'vitest';

import { resolveAmbiguous, type MappingConfig } from './contextResolver';
import { smartHeaderMapper } from './smartHeaderMapper';

const categoryOf = (id: string) => id.split('_')[0] ?? id;

// A registry whose ids name their category before the underscore; `plain` ids have none.
function registryOf(config: MappingConfig) {
  const ids = Object.keys(config.headers ?? {});
  return {
    get: (id: string) => (categoryOf(id) === 'plain' ? {} : { category: categoryOf(id) }),
    getByCategory: (category: string) => ids.filter((id) => categoryOf(id) === category),
    has: (id: string) => ids.includes(id)
  };
}

function resolve(
  headers: string[],
  config: MappingConfig,
  columnMap: Record<string, string> = {},
  header = 'H'
) {
  return resolveAmbiguous({
    allHeaders: headers,
    columnMap,
    config,
    header,
    index: headers.indexOf(header),
    schemaRegistry: registryOf(config)
  });
}

const columnsOf = (category: string, count: number) =>
  Array.from({ length: count }, (_, at) => `${category}_${at}`);

// Two rules for "H" whose score is the number of columns of their category in the file.
function scored(first: number, second: number) {
  const ids = [...columnsOf('a', first), ...columnsOf('b', second)];
  const config: MappingConfig = {
    ambiguous: { H: { context: { a: { target: 'a_0' }, b: { target: 'b_0' } } } },
    headers: Object.fromEntries(ids.map((id) => [id, [id]]))
  };
  return { config, headers: ['H', ...ids] };
}

describe('confidence', () => {
  it.each([
    { confidence: 'high', scores: [4, 2] },
    { confidence: 'medium', scores: [3, 1] },
    { confidence: 'medium', scores: [4, 3] },
    { confidence: 'medium', scores: [2, 1] },
    { confidence: 'low', scores: [2, 2] },
    { confidence: 'low', scores: [1, 0] }
  ])('is $confidence for scores $scores', ({ confidence, scores: [first = 0, second = 0] }) => {
    const { config, headers } = scored(first, second);
    expect(resolve(headers, config)).toMatchObject({ confidence, score: first });
  });

  it.each([
    { confidence: 'medium', score: 4 },
    { confidence: 'low', score: 3 }
  ])('is $confidence for a mapped only choice that scores $score', ({ confidence, score }) => {
    const { config, headers } = scored(score, 0);
    const only = { ...config, ambiguous: { H: { context: { a: { target: 'a_0' } } } } };
    const result = resolve(headers, only, { 9: 'a_0' });
    expect(result).toMatchObject({ confidence, schemaId: 'a_0' });
    expect(result?.requiresUserVerification).toBeUndefined();
  });
});

describe('scores', () => {
  const rules = {
    ambiguous: {
      H: {
        context: {
          near: { neighbors: ['Near'], target: 'plain_near' },
          other: { target: 'plain_other' }
        }
      }
    }
  };
  const filler = ['1', '2', '3', '4'];

  it.each([
    { headers: ['Near', ...filler, 'H'], score: 2, where: '5 columns before' },
    { headers: ['H', ...filler, 'Near'], score: 2, where: '5 columns after' },
    { headers: ['Near', ...filler, '5', 'H'], score: null, where: '6 columns before' },
    { headers: ['H', ...filler, '5', 'Near'], score: null, where: '6 columns after' }
  ])('counts a listed neighbour $where as $score', ({ headers, score }) => {
    expect(resolve(headers, rules)?.score ?? null).toBe(score);
  });

  it('adds 4 where the excluded category is not among the neighbours', () => {
    const config = {
      ambiguous: { H: { context: { a: { excludesCategory: 'b', target: 'a_0' } } } },
      headers: { a_0: ['H'], b_0: ['B'] }
    };
    expect(resolve(['H'], config)).toMatchObject({ score: 5 });
    expect(resolve(['H', 'B'], config)).toMatchObject({ score: 1 });
  });

  it('counts a column of the category among the neighbours three times', () => {
    const config = { headers: { a_0: ['H'], a_1: ['N'], b_0: ['H'] } };
    // a: 2 columns in the file and 2 neighbours twice; b: 1 and 1 twice.
    expect(resolve(['H', 'N'], config)).toMatchObject({ schemaId: 'a_0', score: 6 });
  });

  it('scores a header that one column lists as 10', () => {
    expect(resolve(['H'], { headers: { a_0: ['H'] } })).toMatchObject({
      confidence: 'high',
      score: 10
    });
  });
});

const mapWith = (headers: string[], config: MappingConfig) =>
  smartHeaderMapper.mapHeaders(headers, config, registryOf(config));

// A rule whose target is chosen next to "X".
const nextTo = (target: string) => ({ neighbors: ['X'], target });

describe('mapHeaders', () => {
  it('does not guess between two columns that differ only in dots and spaces', () => {
    const config = { headers: { plain_one: ['A.B'], plain_two: ['a b'] } };
    expect(mapWith(['AB'], config).columnMap).toEqual({});
  });

  it('resolves a header with context rules from its context, even if one column lists it', () => {
    const config = {
      ambiguous: { H: { context: { a: nextTo('plain_a') } } },
      headers: { plain_a: ['H'] }
    };
    expect(mapWith(['H'], config).columnMap).toEqual({});
    expect(mapWith(['H', 'X'], config).columnMap).toEqual({ 0: 'plain_a' });
  });

  it('does not ask about a choice of medium confidence', () => {
    const config = {
      ambiguous: { H: { context: { a: nextTo('plain_a') } } },
      headers: { plain_a: ['A'] }
    };
    const { ambiguousHeaders, columnMap } = mapWith(['X', 'H'], config);
    expect(columnMap).toEqual({ 1: 'plain_a' });
    expect(ambiguousHeaders).toEqual([]);
  });

  it('asks once about an unsure header whose field is taken', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => null);
    const config = {
      ambiguous: { H: { context: { a: { target: 'a_0' } } } },
      headers: { a_0: ['N'] }
    };
    const { ambiguousHeaders } = mapWith(['N', 'H'], config);
    expect(ambiguousHeaders).toMatchObject([{ duplicateOf: 0, index: 1, isDuplicate: true }]);
    vi.restoreAllMocks();
  });

  it('proposes no column where the user has to verify', () => {
    const config = {
      ambiguous: { H: { context: { a: nextTo('plain_a'), b: nextTo('plain_b') } } },
      headers: { plain_a: ['X'], plain_b: ['Y'] }
    };
    expect(mapWith(['X', 'Y', 'H'], config).ambiguousHeaders).toMatchObject([
      { autoMappedTo: null, header: 'H', requiresUserVerification: true }
    ]);
  });
});
