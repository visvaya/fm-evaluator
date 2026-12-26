// @vitest-environment jsdom
/**
 * Tests for the header mapper and the context resolver
 *
 * SchemaRegistry is mocked; the mapping modules are the real ones.
 */
import { describe, expect, it } from 'vitest';

import { resolveAmbiguous } from './contextResolver';
import { smartHeaderMapper } from './smartHeaderMapper';

// ---------------------------------------------------------------------------
// Minimal SchemaRegistry mock
// ---------------------------------------------------------------------------

function createMockSchemaRegistry() {
  const schema: Record<string, Record<string, unknown> & { category: string }> = {
    attribute_acceleration: {
      category: 'physical',
      id: 'attribute_acceleration',
      type: 'attribute'
    },
    attribute_decisions: { category: 'mental', id: 'attribute_decisions', type: 'attribute' },
    attribute_finishing: { category: 'technical', id: 'attribute_finishing', type: 'attribute' },
    attribute_pace: { category: 'physical', id: 'attribute_pace', type: 'attribute' },
    attribute_passing: { category: 'technical', id: 'attribute_passing', type: 'attribute' },
    attribute_stamina: { category: 'physical', id: 'attribute_stamina', type: 'attribute' },
    attribute_strength: { category: 'physical', id: 'attribute_strength', type: 'attribute' },
    attribute_vision: { category: 'mental', id: 'attribute_vision', type: 'attribute' },
    attribute_work_rate: { category: 'mental', id: 'attribute_work_rate', type: 'attribute' },
    basic_club: { category: 'basic', id: 'basic_club', required: false, type: 'string' },
    basic_dob: { category: 'basic', id: 'basic_dob', type: 'date' },
    basic_name: { category: 'basic', id: 'basic_name', required: true, type: 'string' },
    basic_nationality: {
      category: 'basic',
      id: 'basic_nationality',
      required: false,
      type: 'string'
    },
    basic_position: { category: 'basic', id: 'basic_position', required: false, type: 'enum' },
    basic_transfer_value: { category: 'basic', id: 'basic_transfer_value', type: 'currency' },
    basic_uid: { category: 'basic', id: 'basic_uid', required: true, type: 'string' },
    basic_wage: { category: 'basic', id: 'basic_wage', supportsFrequency: true, type: 'currency' },
    statistic_apps: { category: 'statistic', id: 'statistic_apps', type: 'statistic' },
    statistic_assists: { category: 'statistic', id: 'statistic_assists', type: 'statistic' },
    statistic_goals: { category: 'statistic', id: 'statistic_goals', type: 'statistic' },
    statistic_interceptions: {
      category: 'statistic',
      id: 'statistic_interceptions',
      type: 'statistic'
    }
  };

  const categoryIndex: Record<string, string[]> = {};
  for (const [id, info] of Object.entries(schema)) {
    const cat = info.category;
    if (!categoryIndex[cat]) categoryIndex[cat] = [];
    categoryIndex[cat].push(id);
  }

  return {
    get(schemaId: string) {
      return schema[schemaId] || null;
    },
    getAllIds() {
      return Object.keys(schema);
    },
    getByCategory(category: string) {
      return categoryIndex[category] || [];
    },
    has(schemaId: string) {
      return schemaId in schema;
    }
  };
}

// ============================================================================
// SmartHeaderMapper.detectLanguage
// ============================================================================

describe('SmartHeaderMapper.detectLanguage', () => {
  it('should detect English headers', () => {
    const headers = ['UID', 'Name', 'Position', 'Club', 'Wage', 'DoB', 'Acc', 'Vis', 'Wor'];
    expect(smartHeaderMapper.detectLanguage(headers)).toBe('en');
  });

  it('should detect Polish headers', () => {
    const headers = ['ID', 'Nazwisko', 'Pozycja', 'Klub', 'Płaca', 'Psp', 'Szb', 'Pra', 'Przg'];
    expect(smartHeaderMapper.detectLanguage(headers)).toBe('pl');
  });

  it('should detect German headers', () => {
    const headers = ['Name', 'UID', 'Verein', 'Gehalt', 'Alter', 'Ace', 'Esf', 'Übs'];
    expect(smartHeaderMapper.detectLanguage(headers)).toBe('de');
  });

  it('should detect French headers', () => {
    const headers = ['Nom', 'UID', 'Club', 'Salaire', 'Âge', 'Acc', 'Vol', 'Vis'];
    expect(smartHeaderMapper.detectLanguage(headers)).toBe('fr');
  });

  it('should detect Spanish headers', () => {
    const headers = ['Nombre', 'UID', 'Club', 'Sueldo', 'Edad', 'Ace', 'Sac', 'Vis'];
    expect(smartHeaderMapper.detectLanguage(headers)).toBe('es');
  });

  it('should detect Japanese headers', () => {
    const headers = ['名前', 'UID', 'クラブ', '給与', '年齢'];
    expect(smartHeaderMapper.detectLanguage(headers)).toBe('ja');
  });

  it('should detect Korean headers', () => {
    const headers = ['이름', 'ID', '클럽', '급여', '나이'];
    expect(smartHeaderMapper.detectLanguage(headers)).toBe('ko');
  });

  it('should default to English for unknown headers', () => {
    const headers = ['Xyzzy', 'Plugh', 'Plover'];
    expect(smartHeaderMapper.detectLanguage(headers)).toBe('en');
  });

  it('should strip zero-width spaces before matching', () => {
    const headers = ['\u200BName', 'UID', 'Club', 'Wage'];
    expect(smartHeaderMapper.detectLanguage(headers)).toBe('en');
  });
});

// ============================================================================
// SmartHeaderMapper.mapHeaders (integration)
// ============================================================================

describe('SmartHeaderMapper.mapHeaders', () => {
  const schemaRegistry = createMockSchemaRegistry();

  it('should map known headers via exact match', () => {
    const headers = ['Name', 'UID', 'Club'];
    const langConfig = {
      headers: {
        basic_club: ['Club'],
        basic_name: ['Name'],
        basic_uid: ['UID']
      },
      id: 'en'
    };
    const result = smartHeaderMapper.mapHeaders(headers, langConfig, schemaRegistry);
    expect(result.columnMap[0]).toBe('basic_name');
    expect(result.columnMap[1]).toBe('basic_uid');
    expect(result.columnMap[2]).toBe('basic_club');
    expect(result.unmappedHeaders).toHaveLength(0);
  });

  it('should report unmapped headers', () => {
    const headers = ['Name', 'UID', 'CustomColumn'];
    const langConfig = {
      headers: {
        basic_name: ['Name'],
        basic_uid: ['UID']
      },
      id: 'en'
    };
    const result = smartHeaderMapper.mapHeaders(headers, langConfig, schemaRegistry);
    expect(result.unmappedHeaders).toHaveLength(1);
    expect(result.unmappedHeaders[0]?.header).toBe('CustomColumn');
    expect(result.unmappedHeaders[0]?.index).toBe(2);
  });

  it('asks about a header that two columns list and the context cannot tell apart', () => {
    const config = {
      headers: { attribute_passing: ['Pas'], statistic_apps: ['Pas'] }
    };
    const result = smartHeaderMapper.mapHeaders(['Pas'], config, schemaRegistry);
    expect(result.columnMap).toEqual({ 0: 'attribute_passing' });
    expect(result.ambiguousHeaders).toEqual([
      expect.objectContaining({
        alternatives: ['statistic_apps'],
        autoMappedTo: 'attribute_passing',
        confidence: 'low'
      })
    ]);
  });

  it('asks about a header whose field an earlier column holds', () => {
    const config = { headers: { basic_name: ['Name'] } };
    const result = smartHeaderMapper.mapHeaders(['Name', 'Name'], config, schemaRegistry);
    expect(result.columnMap).toEqual({ 0: 'basic_name' });
    expect(result.ambiguousHeaders).toEqual([
      expect.objectContaining({ duplicateOf: 0, index: 1, isDuplicate: true })
    ]);
  });

  it('should handle zero-width spaces in headers', () => {
    const headers = ['\u200BName', '\u200BUID'];
    const langConfig = {
      headers: {
        basic_name: ['Name'],
        basic_uid: ['UID']
      },
      id: 'en'
    };
    const result = smartHeaderMapper.mapHeaders(headers, langConfig, schemaRegistry);
    expect(result.columnMap[0]).toBe('basic_name');
    expect(result.columnMap[1]).toBe('basic_uid');
  });
});

// ============================================================================
// resolveAmbiguous: confidence
// ============================================================================

describe('resolveAmbiguous confidence', () => {
  // Without a category in the registry, a rule scores 2 per listed neighbour and nothing else.
  const registry = { get: () => null, getByCategory: () => [] };
  const headers = ['A', 'B', 'C', 'X'];

  const resolve = (first: string[], second: string[], columnMap: Record<string, string> = {}) =>
    resolveAmbiguous({
      allHeaders: headers,
      columnMap,
      config: {
        ambiguous: {
          X: {
            context: {
              one: { neighbors: first, target: 'one' },
              two: { neighbors: second, target: 'two' }
            }
          }
        }
      },
      header: 'X',
      index: 3,
      schemaRegistry: registry
    });

  it.each([
    { confidence: 'high', first: ['A', 'B'], second: ['C'] }, // 4 to 2
    { confidence: 'low', first: ['A', 'B'], second: ['A', 'B'] }, // 4 to 4
    { confidence: 'medium', first: ['A'], second: [] } // 2 to 0
  ])('is $confidence for $first against $second', ({ confidence, first, second }) => {
    expect(resolve(first, second)?.confidence).toBe(confidence);
  });

  it('takes the free candidate when the best column is mapped', () => {
    expect(resolve(['A', 'B', 'C'], ['A'], { 0: 'one' })).toEqual({
      alternatives: ['one'],
      confidence: 'medium', // 2 points, 4 behind the mapped one
      schemaId: 'two',
      score: 2
    });
  });

  it('asks the user when every candidate is mapped', () => {
    expect(resolve(['A', 'B'], ['C'], { 0: 'one', 1: 'two' })).toEqual({
      alternatives: ['two'],
      confidence: 'low',
      requiresUserVerification: true,
      schemaId: 'one',
      score: 4
    });
  });

  it('resolves nothing without evidence', () => {
    expect(resolve([], [])).toBeNull();
  });
});
