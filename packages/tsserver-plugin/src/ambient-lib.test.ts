// What the plugin does with the ambient library's file name (compiler change 0143): a Windows
// path that tsserver spells `C:/...`, and the references of an ambient name with the declaration
// included. A real language service over files in memory (`testing.ts`); no Windows host is
// needed, because the path is a string the service and the plugin only carry. `SHADE_DTS` is
// imported here and not through `compiler.ts`: the plugin never reads the text, only the build
// writes it.

import { describe, expect, it } from 'vitest';
import typescript from 'typescript';
import { SHADE_DTS } from 'typeshade/language-service';
import { createPlugin } from './plugin.js';
import { testCreateInfo, testProject } from './testing.js';

const FILE = '/project/a.shade.ts';
const SOURCE = `"use typeshade"

export function f(x: vec3, b: f32): f32 {
  const m = mix(x, x, 0.5)
  return b + m.x
}
`;
const WINDOWS_LIB =
  'C:/Users/me/.vscode/extensions/typeshade.vscode-typeshade/dist/lib.typeshade.d.ts';

const serviceFor = (ambientLibUri: string) =>
  createPlugin({ typescript }, { ambientLibUri }).create(
    testCreateInfo(testProject({ [FILE]: SOURCE })).info,
  );

const nameAt = (text: string, span: { start: number; length: number }): string =>
  text.slice(span.start, span.start + span.length);

describe('a Windows path as the ambient library file (compiler change 0143)', () => {
  it('is what tsserver makes of a backslash path: forward slashes and a drive letter', () => {
    const native = String.raw`C:\Users\me\.vscode\extensions\typeshade.vscode-typeshade\dist\lib.typeshade.d.ts`;
    expect(typescript.server.toNormalizedPath(native)).toBe(WINDOWS_LIB);
  });

  it('reports a definition of an ambient name at that path, on the name in the library text', () => {
    const service = serviceFor(WINDOWS_LIB);
    const definitions = service.getDefinitionAtPosition(FILE, SOURCE.indexOf('mix('));
    expect(definitions?.length).toBeGreaterThan(0);
    for (const definition of definitions ?? []) {
      expect(definition.fileName).toBe(WINDOWS_LIB);
      expect(nameAt(SHADE_DTS, definition.textSpan)).toBe('mix');
    }
  });

  it('leaves the user file where it was, and finds no definition without the path', () => {
    const local = createPlugin({ typescript }).create(
      testCreateInfo(testProject({ [FILE]: SOURCE })).info,
    );
    expect(local.getDefinitionAtPosition(FILE, SOURCE.indexOf('mix('))).toBeUndefined();
  });
});

describe('references of an ambient name with the declaration included (compiler change 0143)', () => {
  it('heads a group in the library file with the declaration, and keeps the file own uses apart', () => {
    const service = serviceFor(WINDOWS_LIB);
    const groups = service.findReferences(FILE, SOURCE.indexOf('f32')) ?? [];
    const inLib = groups.filter((group) => group.definition.fileName === WINDOWS_LIB);
    expect(inLib).toHaveLength(1);
    const library = inLib[0]!;
    expect(nameAt(SHADE_DTS, library.definition.textSpan)).toBe('f32');
    expect(library.references.filter((reference) => reference.isDefinition)).toHaveLength(1);
    for (const reference of library.references) {
      expect(reference.fileName).toBe(WINDOWS_LIB);
    }
    const own = groups.find((group) => group.definition.fileName === FILE);
    expect(own?.references.map((reference) => reference.isDefinition)).toEqual([false, false]);
    expect(own?.references.map((reference) => nameAt(SOURCE, reference.textSpan))).toEqual([
      'f32',
      'f32',
    ]);
  });

  it('adds no class to the references of `this`', () => {
    const source = `"use typeshade"
class Ray {
  reach: f32 = 1.
  at(t: f32): f32 { return this.reach * t }
}
`;
    const service = createPlugin({ typescript }, { ambientLibUri: WINDOWS_LIB }).create(
      testCreateInfo(testProject({ [FILE]: source })).info,
    );
    const at = source.indexOf('this');
    const found = service.getReferencesAtPosition(FILE, at) ?? [];
    expect(found.map((entry) => nameAt(source, entry.textSpan))).toEqual(['this']);
    const grouped = (service.findReferences(FILE, at) ?? []).flatMap((group) => group.references);
    expect(grouped.map((entry) => nameAt(source, entry.textSpan))).toEqual(['this']);
  });

  it('is the same call getReferencesAtPosition answers, entry for entry', () => {
    const service = serviceFor(WINDOWS_LIB);
    const at = SOURCE.indexOf('f32');
    const flat = (service.findReferences(FILE, at) ?? []).flatMap((group) => group.references);
    const entries = service.getReferencesAtPosition(FILE, at) ?? [];
    expect(entries.map((e) => [e.fileName, e.textSpan.start, e.isWriteAccess])).toEqual(
      flat.map((e) => [e.fileName, e.textSpan.start, e.isWriteAccess]),
    );
  });
});
