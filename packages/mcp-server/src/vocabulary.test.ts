import { describe, expect, it } from 'vitest';
import { parseDeclarations } from '../../tsserver-plugin/src/testing.js';
import { SHADE_DTS } from './compiler.js';
import { readDeclarations } from './vocabulary.js';

describe('the declarations of the ambient library', () => {
  const read = readDeclarations(SHADE_DTS);

  it('are the ones TypeScript reads from the same text', () => {
    const expected = parseDeclarations(SHADE_DTS);
    for (const map of ['functions', 'constants', 'math'] as const) {
      expect(expected[map].size, map).toBeGreaterThan(10);
      expect([...read[map]], map).toEqual([...expected[map]]);
    }
  });

  it('are one line each, overloads in order', () => {
    expect(read.functions.get('mix')?.length).toBeGreaterThan(1);
    expect([...read.functions.values()].flat().filter((text) => text.includes('\n'))).toEqual([]);
  });
});
