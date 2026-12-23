import { describe, expect, it, vi } from 'vitest';

import {
  removeFileStackItem,
  rebuildFileStackCollections,
  rebuildFileStackCollectionsWithFallback,
  reorderFileStackItems,
  replaceFileStackItem
} from './fileStackState';

const stackOfTwo = () => [
  { html: '<table>a</table>', parsedData: ['a'], type: 'complete' },
  { html: '<table>b</table>', parsedData: ['b'], type: 'stats' }
];

describe('fileStackState', () => {
  it('rebuilds attributes and stats from cached parsed data in reverse stack order', () => {
    const processor = {
      attributes: ['stale'],
      fileStack: [
        { parsedData: ['a1'], type: 'attr' },
        { parsedData: ['b1'], type: 'both' },
        { parsedData: ['s1'], type: 'stats' }
      ],
      parseHTML: vi.fn(),
      stats: ['stale']
    };

    rebuildFileStackCollections(processor);

    expect(processor.attributes).toEqual(['b1', 'a1']);
    expect(processor.stats).toEqual(['s1', 'b1']);
  });

  it('puts a reparsed file in the place of the old entry and keeps the other files', async () => {
    const forgetBulkFormatSettings = vi.fn();
    const processor = {
      attributes: [] as unknown[],
      forgetBulkFormatSettings,
      fileStack: stackOfTwo(),
      parseHTML: vi.fn(() => {
        processor.fileStack.unshift({
          html: '<table>b</table>',
          parsedData: ['b2'],
          type: 'stats'
        });
        processor.stats = ['b2'];
        return Promise.resolve();
      }),
      stats: [] as unknown[]
    };

    await replaceFileStackItem(processor, 1, { 0: 'Name' });

    expect(processor.parseHTML).toHaveBeenCalledWith('<table>b</table>', 'stats', false, null, {
      0: 'Name'
    });
    expect(processor.fileStack.map((meta) => meta.parsedData)).toEqual([['a'], ['b2']]);
    expect(processor.stats).toEqual(['b2', 'a']);
    expect(forgetBulkFormatSettings).toHaveBeenCalledTimes(1);
  });

  it('keeps the whole stack when the reparse fails', async () => {
    const processor = {
      attributes: [] as unknown[],
      forgetBulkFormatSettings: vi.fn(),
      fileStack: stackOfTwo(),
      parseHTML: vi.fn(() => {
        processor.fileStack.splice(0);
        return Promise.reject(new Error('cancelled'));
      }),
      stats: [] as unknown[]
    };

    await expect(replaceFileStackItem(processor, 0)).rejects.toThrow('cancelled');

    expect(processor.parseHTML).toHaveBeenCalledWith('<table>a</table>', 'both', false, null, null);
    expect(processor.fileStack).toEqual(stackOfTwo());
  });

  it('invokes fallback reparsing only for items missing parsed data', async () => {
    const processor = {
      attributes: [],
      fileStack: [
        { html: '<table>a</table>', parsedData: ['a'], type: 'attr' },
        { html: '<table>b</table>', type: 'stats' }
      ],
      parseHTML: vi.fn(),
      stats: []
    };
    const onMissingParsedData = vi.fn().mockResolvedValue(void 0);

    await rebuildFileStackCollectionsWithFallback(processor, onMissingParsedData);

    expect(processor.attributes).toEqual(['a']);
    expect(processor.stats).toEqual([]);
    expect(onMissingParsedData).toHaveBeenCalledTimes(1);
    expect(onMissingParsedData).toHaveBeenCalledWith(1, processor.fileStack[1]);
  });

  it('removes a file-stack item by index without mutating the original array reference', () => {
    const originalFileStack = [
      { name: 'a', parsedData: ['a'], type: 'attr' },
      { name: 'b', parsedData: ['b'], type: 'stats' }
    ];
    const processor = {
      attributes: [],
      fileStack: originalFileStack,
      parseHTML: vi.fn(),
      stats: []
    };

    removeFileStackItem(processor, 0);

    expect(processor.fileStack).toEqual([{ name: 'b', parsedData: ['b'], type: 'stats' }]);
    expect(processor.fileStack).not.toBe(originalFileStack);
  });

  it('reorders file-stack items by replacing the collection with a moved copy', () => {
    const originalFileStack = [
      { name: 'a', parsedData: ['a'], type: 'attr' },
      { name: 'b', parsedData: ['b'], type: 'stats' },
      { name: 'c', parsedData: ['c'], type: 'both' }
    ];
    const processor = {
      attributes: [],
      fileStack: originalFileStack,
      parseHTML: vi.fn(),
      stats: []
    };

    reorderFileStackItems(processor, 0, 2);

    expect(processor.fileStack.map((item) => item.name)).toEqual(['b', 'c', 'a']);
    expect(processor.fileStack).not.toBe(originalFileStack);
  });
});
