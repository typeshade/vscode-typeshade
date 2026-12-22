import { describe, expect, it } from 'vitest';
import typescript from 'typescript';
import type ts from 'typescript';
import { SHADE_DTS } from './compiler.js';
import { readDeclarations, type Declarations } from './vocabulary.js';

/** The same three maps, read by TypeScript's own parser. */
function parsed(dts: string): Declarations {
  const functions = new Map<string, string[]>();
  const constants = new Map<string, string[]>();
  const math = new Map<string, string[]>();
  const file = typescript.createSourceFile('shade.d.ts', dts, typescript.ScriptTarget.Latest, true);
  const add = (map: Map<string, string[]>, name: ts.Node, node: ts.Node, before = ''): void => {
    const text = before + node.getText(file);
    const oneLine = text.replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/,? \)/g, ')');
    map.set(name.getText(file), [...(map.get(name.getText(file)) ?? []), oneLine]);
  };
  for (const statement of file.statements) {
    if (typescript.isFunctionDeclaration(statement) && statement.name) {
      add(functions, statement.name, statement);
    } else if (typescript.isVariableStatement(statement)) {
      for (const d of statement.declarationList.declarations) {
        add(constants, d.name, d, 'declare const ');
      }
    } else if (
      typescript.isInterfaceDeclaration(statement) &&
      statement.name.text === 'MathObject'
    ) {
      for (const member of statement.members)
        if (member.name) add(math, member.name, member, 'Math.');
    }
  }
  return { functions, constants, math };
}

describe('the declarations of the ambient library', () => {
  const read = readDeclarations(SHADE_DTS);

  it('are the ones TypeScript reads from the same text', () => {
    const expected = parsed(SHADE_DTS);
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
