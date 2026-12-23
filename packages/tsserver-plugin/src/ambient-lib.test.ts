// What the plugin does with the ambient library's file name (compiler change 0143): a Windows
// path that tsserver spells `C:/...`, and the references of an ambient name with the declaration
// included. A real language service over files in memory (`testing.ts`); no Windows host is
// needed, because the path is a string the service and the plugin only carry. Also change 0201's
// check of that file (item 7) and the service that is built only for a shader (item 8).

import { describe, expect, it } from 'vitest';
import typescript from 'typescript';
import { AMBIENT_LIB_FILE_TEXT, SHADE_DTS } from 'typeshade/language-service';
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

/** The plugin over `files`, whose host reads `onDisk` as the text of the library file. */
function pluginOver(
  files: Record<string, string>,
  ambientLibUri: string,
  onDisk: string | null = AMBIENT_LIB_FILE_TEXT,
) {
  const project = testProject(files);
  const readFile = project.host.readFile!;
  project.host.readFile = (name) =>
    name === ambientLibUri ? (onDisk ?? undefined) : readFile(name);
  const { info, logged } = testCreateInfo(project);
  return { service: createPlugin({ typescript }, { ambientLibUri }).create(info), logged };
}

const serviceFor = (ambientLibUri: string) => pluginOver({ [FILE]: SOURCE }, ambientLibUri).service;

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
      expect(nameAt(AMBIENT_LIB_FILE_TEXT, definition.textSpan)).toBe('mix');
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
    expect(nameAt(AMBIENT_LIB_FILE_TEXT, library.definition.textSpan)).toBe('f32');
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
    const { service } = pluginOver({ [FILE]: source }, WINDOWS_LIB);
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

describe('a library file that is not this build text (compiler change 0201, item 7)', () => {
  it.each([
    ['another text, as an older build wrote', SHADE_DTS],
    ['one more line', `\n${AMBIENT_LIB_FILE_TEXT}`],
    ['missing', null],
  ])('is not named when it is %s, and the log says so', (_, onDisk) => {
    const { service, logged } = pluginOver({ [FILE]: SOURCE }, WINDOWS_LIB, onDisk);
    expect(service.getDefinitionAtPosition(FILE, SOURCE.indexOf('mix('))).toBeUndefined();
    expect(service.getSemanticDiagnostics(FILE)).toEqual([]);
    expect(logged.filter((line) => line.includes(`${WINDOWS_LIB} does not hold`))).toHaveLength(1);
  });
});

describe('a project that holds only the library file (compiler change 0201, item 8)', () => {
  const CREATED = '[typeshade] TypeShade service created';

  it('builds no TypeShade service, whatever is asked about the file', () => {
    const { service, logged } = pluginOver({ [WINDOWS_LIB]: AMBIENT_LIB_FILE_TEXT }, WINDOWS_LIB);
    const at = AMBIENT_LIB_FILE_TEXT.indexOf('declare function mix') + 'declare function '.length;
    expect(service.getSemanticDiagnostics(WINDOWS_LIB)).toEqual([]);
    expect(service.getQuickInfoAtPosition(WINDOWS_LIB, at)).toBeDefined();
    expect(service.getDefinitionAtPosition(WINDOWS_LIB, at)).toBeDefined();
    expect(service.getNavigationTree(WINDOWS_LIB)).toBeDefined();
    expect(logged).not.toContain(CREATED);
  });

  it('builds one at the first request about a shader, and only one', () => {
    const { service, logged } = pluginOver({ [FILE]: SOURCE }, WINDOWS_LIB);
    expect(logged).not.toContain(CREATED);
    service.getSemanticDiagnostics(FILE);
    service.getDefinitionAtPosition(FILE, SOURCE.indexOf('mix('));
    expect(logged.filter((line) => line === CREATED)).toHaveLength(1);
  });
});
