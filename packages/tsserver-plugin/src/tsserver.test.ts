import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AMBIENT,
  BROKEN,
  BUILTIN,
  CLEAN,
  CLEAN_WITHOUT_DIRECTIVE,
  COLOURS,
  COLOURS_WITHOUT_DIRECTIVE,
  F64,
  HOST_IMPORT_PROJECT,
  INFERRED_PROJECT,
  PROJECT,
  PURE,
  REFERENCES,
  SUBGROUP,
} from './fixtures.js';
import {
  AMBIENT_LIB,
  Harness,
  linkCompiler,
  removeFixture,
  startServer,
  writeFixture,
  type FileDiagnostics,
  type ProtocolDiagnostic,
} from './tsserver-harness.js';

/** The codes an unhelped editor reports on a valid shader, measured in
 *  `docs/measurements/two-program-cost/`: 58 of them across the compiler's six examples, every
 *  one false. A test that only counted diagnostics would pass on a plugin that broke
 *  TypeScript entirely, so the classes are named. */
const FALSE_POSITIVE_CODES = [1206, 2304, 2349, 2552];

/** Every diagnostic of the three kinds, which is what most assertions read. */
function all(diagnostics: FileDiagnostics): readonly ProtocolDiagnostic[] {
  return [...diagnostics.semantic, ...diagnostics.syntactic, ...diagnostics.suggestion];
}

/** A diagnostic as `code@line`, with its source, which is the form that makes a contrast
 *  between two servers readable in a failure message. */
function summarize(diagnostics: readonly ProtocolDiagnostic[]): string[] {
  return diagnostics.map((d) => `${d.code ?? 0}${d.source ? `/${d.source}` : ''}@${d.start.line}`);
}

/** Runs `body` against a server with no plugin at all, on its own copy of the fixture. Every
 *  assertion that claims the plugin changed something uses this, because an assertion that
 *  passes without the plugin proves nothing. */
async function withBareServer<T>(
  files: Readonly<Record<string, string>>,
  body: (server: Harness) => Promise<T>,
): Promise<T> {
  const dir = writeFixture(files);
  const server = startServer({ dir, plugin: false });
  try {
    return await body(server);
  } finally {
    server.stop();
    removeFixture(dir);
  }
}

/** The one-based protocol position of `needle`'s first character on zero-based `line` of
 *  `text`, so an assertion names what it points at rather than a column it counted. */
function find(text: string, line: number, needle: string): { line: number; offset: number } {
  const character = text.split('\n')[line].indexOf(needle);
  expect(character, `${needle} on line ${line}`).toBeGreaterThanOrEqual(0);
  return Harness.at(line, character);
}

/** The 2020 semantic classifications VS Code asks for, over the whole of `text`. */
async function classify(server: Harness, name: string, text: string): Promise<number[]> {
  const body = await server.request<{ spans: number[] }>('encodedSemanticClassifications-full', {
    file: server.file(name),
    start: 0,
    length: text.length,
    format: '2020',
  });
  return body?.spans ?? [];
}

describe('the plugin, in a real tsserver', () => {
  let dir: string;
  let server: Harness;

  beforeAll(() => {
    dir = writeFixture(PROJECT);
    server = startServer({ dir });
  });

  afterAll(() => {
    server.stop();
    removeFixture(dir);
  });

  it('reports nothing on a clean shader, where an unhelped editor reports the false ones', async () => {
    server.open('clean.shade.ts');
    expect(all(await server.diagnostics('clean.shade.ts'))).toEqual([]);

    const bare = await withBareServer(PROJECT, async (s) => {
      s.open('clean.shade.ts');
      return (await s.diagnostics('clean.shade.ts')).semantic;
    });
    expect(bare.length).toBeGreaterThan(0);
    expect(bare.map((d) => d.code).some((code) => FALSE_POSITIVE_CODES.includes(code ?? 0))).toBe(
      true,
    );
  });

  it('reports the real errors and only those, from the TypeShade program', async () => {
    // Not just "8004 is present": a regression that concatenated the project program's answer
    // would pass that. The contrast is exact. The bare server reports TS1206 on the decorator
    // and TS2304 twice, once for `f32` and once for `nope`. The plugin reports the one real
    // mistake once: TS8004 from the front end, which names the fix. TypeScript's TS2304 on
    // `nope` is the same mistake, and the language service keeps the compiler's report of it
    // (the compiler's Rule 12.4).
    server.open('broken.shade.ts');
    const withPlugin = (await server.diagnostics('broken.shade.ts')).semantic;
    const bare = await withBareServer(PROJECT, async (s) => {
      s.open('broken.shade.ts');
      return (await s.diagnostics('broken.shade.ts')).semantic;
    });

    expect(summarize(bare).sort()).toEqual(['1206@3', '2304@4', '2304@5']);
    expect(summarize(withPlugin)).toEqual(['8004/typeshade@5']);
    expect(withPlugin[0]?.text).toContain('Unknown function');
  });

  it('underlines a broken paren once, not twice', async () => {
    // The service's own answer includes the TypeShade program's syntactic diagnostics, and the
    // decoration passes tsserver's syntactic pass through, so without the deduplication the
    // same TS1005 would arrive from both.
    server.open('syntax.shade.ts');
    const occurrences = all(await server.diagnostics('syntax.shade.ts')).filter(
      (d) => d.code === 1005,
    );
    expect(occurrences).toHaveLength(1);
  });

  it('answers quick info from the compiler, where an unhelped editor says any', async () => {
    // At `vec4`, not at `tint`: `tint` is an ordinary function declaration that the bare server
    // also describes correctly, so an assertion there passes with the plugin deleted.
    server.open('clean.shade.ts');
    const at = { file: server.file('clean.shade.ts'), ...Harness.at(12, 19) };
    const withPlugin = await server.request<{ displayString?: string }>('quickinfo', at);
    const bare = await withBareServer(PROJECT, async (s) => {
      s.open('clean.shade.ts');
      return s.request<{ displayString?: string }>('quickinfo', {
        ...at,
        file: s.file('clean.shade.ts'),
      });
    });

    expect(bare?.displayString).toBe('any');
    expect(withPlugin?.displayString ?? '').toContain('vec4');
  });

  it('splits a hover into a signature and its prose', async () => {
    // `ts.QuickInfo` renders display parts inside a TypeScript code fence, so the Markdown the
    // service returns has to be split rather than pasted into one field. An undocumented symbol
    // is fence-only and exercises half of that, which is what this asserted first and why it
    // passed with the plugin unloaded: the bare server answers the same signature and an empty
    // documentation. A documented one has both halves.
    server.open('documented.shade.ts');
    const body = await server.request<{ displayString?: string; documentation?: string }>(
      'quickinfo',
      { file: server.file('documented.shade.ts'), ...Harness.at(3, 17) },
    );
    expect(body?.displayString).toBe('function tint(x: f32): f32');
    expect(body?.displayString ?? '').not.toContain('```');
    expect(body?.documentation).toBe('Halves a value, which is the whole of what it does.');
    expect(body?.documentation ?? '').not.toContain('```');
  });

  it('answers a hover no TypeScript program could, inside builtin<"', async () => {
    // The contrast the split test cannot draw. Inside the string of a `builtin<...>` the
    // service describes the WGSL builtin; a bare server has nothing to say about a position
    // inside a string literal at all.
    server.open('builtin.shade.ts');
    const at = { file: server.file('builtin.shade.ts'), ...find(BUILTIN, 3, 'sition') };
    const body = await server.request<{ displayString?: string; documentation?: string }>(
      'quickinfo',
      at,
    );
    expect(body?.documentation ?? '').toContain("The vertex's clip-space position");
    expect(body?.documentation ?? '').not.toContain('```');

    const bare = await withBareServer(PROJECT, async (s) => {
      s.open('builtin.shade.ts');
      return s.request<{ documentation?: string }>('quickinfo', {
        ...at,
        file: s.file('builtin.shade.ts'),
      });
    });
    expect(bare?.documentation ?? '').not.toContain('clip-space');
  });

  it('hovers a parameter whose object the function writes, as the compiler says it (compiler 0142)', async () => {
    // The editor's TypeScript sees `p: Pair` and nothing more; the sentence that the function
    // writes the caller's object is the compiler's, and the bare server has none of it.
    server.open('references.shade.ts');
    const file = server.file('references.shade.ts');
    const at = find(REFERENCES, 7, 'p: Pair');
    const parameter = await server.request<{ displayString?: string; documentation?: string }>(
      'quickinfo',
      { file, ...at },
    );
    expect(parameter?.displayString).toBe('(parameter) p: Pair');
    expect(parameter?.documentation ?? '').toContain(
      "The caller's object: this function writes it.",
    );

    const bare = await withBareServer(PROJECT, async (s) => {
      s.open('references.shade.ts');
      return s.request<{ documentation?: string }>('quickinfo', {
        file: s.file('references.shade.ts'),
        ...at,
      });
    });
    expect(bare?.documentation ?? '').not.toContain("The caller's object");
  });

  it('hovers a local whose integer type a constructor argument decides (compiler 0036, 0037)', async () => {
    server.open('references.shade.ts');
    const at = find(REFERENCES, 31, 'objectIndex');
    const withPlugin = await server.request<{ displayString?: string }>('quickinfo', {
      file: server.file('references.shade.ts'),
      ...at,
    });
    expect(withPlugin?.displayString).toBe('let objectIndex: i32');
    const bare = await withBareServer(PROJECT, async (s) => {
      s.open('references.shade.ts');
      return s.request<{ displayString?: string }>('quickinfo', {
        file: s.file('references.shade.ts'),
        ...at,
      });
    });
    expect(bare?.displayString).toBe('let objectIndex: number');
  });

  it("reports a read before an assignment as the compiler's TS8075, never TS2454 (compiler 0043)", async () => {
    // The service's own TypeScript program, which knows `f32`, reports a read of a local before
    // it is assigned as TS2454. The compiler's TS8075 replaces it in the editor, and a local
    // assigned before it is read (`s` in `references.shade.ts`) is reported by neither. No
    // bare-server contrast is drawn here: a server with no plugin does not know `f32`, and
    // TypeScript reports no TS2454 on a local whose type did not resolve.
    server.open('references.shade.ts');
    server.open('unassigned.shade.ts');
    expect(all(await server.diagnostics('references.shade.ts'))).toEqual([]);
    const withPlugin = all(await server.diagnostics('unassigned.shade.ts'));
    expect(summarize(withPlugin)).toEqual(['8075/typeshade@6']);
    expect(withPlugin[0]?.text).toContain('"s" is read here before it is assigned');
  });

  it('offers the attribute vocabulary, and the builtin ids inside builtin<"', async () => {
    server.open('clean.shade.ts');
    const attributes = await server.completions('clean.shade.ts', Harness.at(10, 0));
    expect(attributes).toContain('@fragment');

    // Inside the string of a `builtin<...>`, the service offers the WGSL builtin vocabulary,
    // which is the completion no TypeScript program could produce: all eighteen ids (sixteen
    // before the compiler added the subgroup ids, change 0117), because a struct field has no
    // enclosing stage to filter them by. A bare server offers the string's own text and nothing
    // else.
    server.open('builtin.shade.ts');
    const builtins = await server.completions('builtin.shade.ts', find(BUILTIN, 3, 'position'));
    expect(builtins).toContain('vertex_index');
    expect(builtins).toContain('position');
    expect(builtins).toContain('subgroup_invocation_id');
    expect(builtins).toHaveLength(18);

    const bare = await withBareServer(PROJECT, async (s) => {
      s.open('builtin.shade.ts');
      return s.completions('builtin.shade.ts', find(BUILTIN, 3, 'position'));
    });
    expect(bare).not.toContain('vertex_index');
  });

  it('gives an attribute item an edit that starts at the typed @ (compiler #3347)', async () => {
    // Without the edit an editor wrote `@@pure`: its word does not hold the `@`. The span the
    // plugin sends replaces the `@` with the whole name.
    server.open('pure.shade.ts');
    const body = await server.request<{
      entries?: { name: string; insertText?: string; replacementSpan?: unknown }[];
    }>('completionInfo', { file: server.file('pure.shade.ts'), ...Harness.at(2, 1) });
    expect(body?.entries?.find((entry) => entry.name === '@pure')).toMatchObject({
      insertText: '@pure',
      replacementSpan: { start: Harness.at(2, 0), end: Harness.at(2, 5) },
    });
  });

  it('offers, explains and checks @pure on a declared host function (compiler 0218)', async () => {
    server.open('pure.shade.ts');
    const file = server.file('pure.shade.ts');
    // Right after the `@` of `@pure declare function`: `pure` is offered above a function with
    // no body only, beside the attributes an entry takes.
    const at = Harness.at(2, 1);
    expect(await server.completions('pure.shade.ts', at)).toContain('@pure');
    const details = await server.request<{ documentation?: { text: string }[] }[]>(
      'completionEntryDetails',
      { file, ...at, entryNames: ['@pure'] },
    );
    const promise = 'It promises that the function writes nothing';
    expect(details?.[0]?.documentation?.[0]?.text).toContain(promise);

    const attribute = await server.request<{ displayString?: string; documentation?: string }>(
      'quickinfo',
      { file, ...find(PURE, 2, 'pure') },
    );
    expect(attribute?.displayString).toBe('@pure');
    expect(attribute?.documentation ?? '').toContain(promise);
    const declared = await server.request<{ documentation?: string }>('quickinfo', {
      file,
      ...find(PURE, 2, 'project'),
    });
    expect(declared?.documentation ?? '').toContain('marked "@pure"');

    expect(all(await server.diagnostics('pure.shade.ts'))).toEqual([]);
    server.open('pure-on-body.shade.ts');
    const onBody = all(await server.diagnostics('pure-on-body.shade.ts'));
    expect(summarize(onBody)).toEqual(['8028/typeshade@3']);
    expect(onBody[0]?.text).toContain('it marks a `declare function`');
  });

  it('answers references from the TypeShade program, across files', async () => {
    // tsserver calls `findReferences`, never `getReferencesAtPosition`, so a decoration that
    // overrode only the latter would leave this answered by the project's program. A
    // single-file count proves nothing (the bare server finds the same two), so this asserts
    // the entry shape the conversion fills in and that the plugin is actually loaded.
    server.open('clean.shade.ts');
    const body = await server.request<{
      refs?: { file: string; isDefinition?: boolean; contextStart?: unknown }[];
    }>('references', { file: server.file('clean.shade.ts'), ...Harness.at(6, 17) });

    expect(body?.refs ?? []).toHaveLength(2);
    expect((body?.refs ?? []).filter((ref) => ref.isDefinition)).toHaveLength(1);
    expect(server.log()).toContain('[typeshade] plugin loaded');

    const bare = await withBareServer(PROJECT, async (s) => {
      s.open('clean.shade.ts');
      return s.request<{ refs?: { isDefinition?: boolean }[] }>('references', {
        file: s.file('clean.shade.ts'),
        ...Harness.at(6, 17),
      });
    });
    // The bare server finds the same two, which is why the count alone is not the assertion.
    expect(bare?.refs ?? []).toHaveLength(2);
  });

  it('answers the region diagnostics a long shader triggers', async () => {
    // tsserver reaches `getRegionSemanticDiagnostics` only when the `geterr` item carries
    // `ranges` (`typescript.js:190942`); a plain file name never does, whatever the line count.
    // The method is undeclared in `typescript.d.ts`, so a decoration over the declared members
    // alone would republish TypeScript's own errors here and nowhere else.
    server.open('big.shade.ts');
    const ranges = [{ startLine: 1, startOffset: 1, endLine: 12, endOffset: 1 }];
    const withPlugin = await server.regionDiagnostics('big.shade.ts', ranges);
    expect(withPlugin.kind).toBe('regionSemanticDiag');
    expect(withPlugin.diagnostics).toEqual([]);

    const bare = await withBareServer(PROJECT, async (s) => {
      s.open('big.shade.ts');
      return s.regionDiagnostics('big.shade.ts', ranges);
    });
    expect(bare.kind).toBe('regionSemanticDiag');
    expect(bare.diagnostics.length).toBeGreaterThan(0);
  });

  it('gives an attribute one colour and a resource one colour, wherever each is written', async () => {
    server.open('colours.shade.ts');
    const spans = await classify(server, 'colours.shade.ts', COLOURS);
    // The type, then the modifiers `declaration` (bit 0) and `readonly` (bit 3).
    const at = (before: string, name: string): [number, number] | undefined => {
      const start = COLOURS.indexOf(before + name) + before.length;
      const index = spans.findIndex((value, i) => i % 3 === 0 && value === start);
      if (index < 0) return undefined;
      expect(spans[index + 1]).toBe(name.length);
      return [(spans[index + 2] >> 8) - 1, spans[index + 2] & 0xff];
    };
    const fn = 10;
    const variable = 7;
    const type = 5;
    expect(at('@', 'fragment')).toEqual([fn, 0]);
    expect(at('@', 'compute')).toEqual([fn, 0]);
    expect(at('@', 'pure')).toEqual([fn, 0]);
    expect(at('const ', 'cam')).toEqual([variable, 0b1001]);
    expect(at('return ', 'cam')).toEqual([variable, 0b1000]);
    expect(at('const ', 'data')).toEqual([variable, 0b1001]);
    expect(at('  ', 'data')).toEqual([variable, 0b1000]);
    // Neighbours: a local constant, and the id string that the grammar colours.
    expect(at('* ', 'gain')).toEqual([variable, 0b1000]);
    // A name that is called: a method where it is declared and called, and a type (compiler #2509).
    expect(at('\n  ', 'point')).toEqual([fn, 0b0001]);
    expect(at('ray.', 'point')).toEqual([fn, 0]);
    expect(at('= ', 'f32')).toEqual([fn, 0]);
    expect(at('t: ', 'f32')).toEqual([type, 0]);
    expect(at('  ', 'reach')).toEqual([9, 0b0001]);
    expect(at('builtin<"', 'global_invocation_id')).toBeUndefined();
  });

  it('writes no TypeScript into a shader through the code-action family', async () => {
    // Every one of these takes an options object rather than a file name first, which is how an
    // earlier guard let them through: Fix All then answered with the project program's
    // `function nope(arg0: number): f32 { throw new Error(...) }`, written into a shader.
    //
    // Each assertion is paired with what the bare server answers to the same request, because
    // an empty answer is only evidence when the other server's is not empty. The first version
    // of this test aimed `organizeImports` and `getPasteEdits` at `broken.shade.ts`, which has
    // no imports, so both servers answered empty and those two halves passed with the plugin
    // deleted.
    server.open('broken.shade.ts');
    server.open('unused-import.shade.ts');
    server.open('lib.shade.ts');
    const broken = server.file('broken.shade.ts');
    const unused = server.file('unused-import.shade.ts');

    const combined = await server.request<{ changes?: unknown[] }>('getCombinedCodeFix', {
      scope: { type: 'file', args: { file: broken } },
      fixId: 'fixMissingFunctionDeclaration',
    });
    expect(combined?.changes ?? []).toEqual([]);

    const organized = await server.request<unknown[]>('organizeImports', {
      scope: { type: 'file', args: { file: unused } },
    });
    expect(organized ?? []).toEqual([]);

    const mapped = await server.request<unknown[]>('mapCode', {
      file: broken,
      mapping: { contents: ['export const zz = 1\n'], focusLocations: [] },
    });
    expect(mapped ?? []).toEqual([]);

    // `getPasteEdits` is the one member with no shader-side contrast to draw: a bare server
    // answers empty here too, because the symbols a paste into a shader would need do not
    // resolve in TypeScript's view of it either. So the empty answer below states the contract,
    // and the assertion that the override is correctly routed is the plain-file one further
    // down, where the bare server's answer is not empty and the plugin's matches it.
    const pasted = await server.request<{ edits?: unknown[] }>('getPasteEdits', {
      file: broken,
      pastedText: ['const x = 1'],
      pasteLocations: [{ start: { line: 5, offset: 1 }, end: { line: 5, offset: 1 } }],
    });
    expect(pasted?.edits ?? []).toEqual([]);

    const bare = await withBareServer(PROJECT, async (s) => {
      s.open('broken.shade.ts');
      s.open('unused-import.shade.ts');
      s.open('lib.shade.ts');
      return {
        combined: await s.request<{ changes?: { textChanges?: { newText?: string }[] }[] }>(
          'getCombinedCodeFix',
          {
            scope: { type: 'file', args: { file: s.file('broken.shade.ts') } },
            fixId: 'fixMissingFunctionDeclaration',
          },
        ),
        organized: await s.request<{ textChanges?: { newText?: string }[] }[]>('organizeImports', {
          scope: { type: 'file', args: { file: s.file('unused-import.shade.ts') } },
        }),
        mapped: await s.request<{ textChanges?: { newText?: string }[] }[]>('mapCode', {
          file: s.file('broken.shade.ts'),
          mapping: { contents: ['export const zz = 1\n'], focusLocations: [] },
        }),
      };
    });

    // Fix All invents the function the shader calls, in TypeScript.
    expect(
      (bare.combined?.changes ?? [])
        .flatMap((change) => (change.textChanges ?? []).map((edit) => edit.newText ?? ''))
        .join(''),
    ).toContain('function nope');
    // Organize Imports deletes the shader's import of another shader.
    expect(bare.organized ?? []).toHaveLength(1);
    expect((bare.organized ?? [])[0].textChanges).toHaveLength(1);
    // Map Code writes a TypeScript statement into the shader.
    expect(
      (bare.mapped ?? [])
        .flatMap((change) => (change.textChanges ?? []).map((edit) => edit.newText ?? ''))
        .join(''),
    ).toContain('export const zz = 1;');
  });

  it('still answers the code-action family for a plain TypeScript file', async () => {
    // The other half of the guard. A per-method file-name extractor that read the wrong property
    // would answer nothing for EVERY file, and every assertion above would still pass; this is
    // what fails then. `getPasteEdits` reads `targetFile` rather than `fileName`, which is the
    // one that is easy to get wrong.
    server.open('host.ts');
    server.open('host-imports-shader.ts');
    const request = {
      file: server.file('host-imports-shader.ts'),
      pastedText: ['export const n = area(first)\n'],
      pasteLocations: [{ start: { line: 3, offset: 1 }, end: { line: 3, offset: 1 } }],
      copiedFrom: {
        file: server.file('host.ts'),
        spans: [{ start: { line: 6, offset: 1 }, end: { line: 8, offset: 2 } }],
      },
    };
    const pasted = await server.request<{ edits?: { textChanges?: { newText?: string }[] }[] }>(
      'getPasteEdits',
      request,
    );
    const written = (pasted?.edits ?? []).flatMap((edit) =>
      (edit.textChanges ?? []).map((change) => change.newText ?? ''),
    );
    expect(written.join('')).toContain("import { Frame } from './host.js'");

    const bare = await withBareServer(PROJECT, async (s) => {
      s.open('host.ts');
      s.open('host-imports-shader.ts');
      const answer = await s.request<{ edits?: { textChanges?: { newText?: string }[] }[] }>(
        'getPasteEdits',
        {
          ...request,
          file: s.file('host-imports-shader.ts'),
          copiedFrom: { ...request.copiedFrom, file: s.file('host.ts') },
        },
      );
      return (answer?.edits ?? []).flatMap((edit) =>
        (edit.textChanges ?? []).map((change) => change.newText ?? ''),
      );
    });
    expect(written).toEqual(bare);

    // The same for `mapCode`, which is the other member with no declaration in `typescript.d.ts`
    // and so the other one reached through a cast.
    const mapped = await server.request<{ textChanges?: { newText?: string }[] }[]>('mapCode', {
      file: server.file('host.ts'),
      mapping: { contents: ['export const zz = 1\n'], focusLocations: [] },
    });
    expect(
      (mapped ?? [])
        .flatMap((change) => (change.textChanges ?? []).map((edit) => edit.newText ?? ''))
        .join(''),
    ).toContain('export const zz = 1;');
  });

  it('resolves an import between two shaders, and sees an edit to the imported one', async () => {
    server.open('main.shade.ts');
    server.open('lib.shade.ts');
    // The importer and the file it imports are one program (the compiler's Rule 3.9, proposal
    // 0022), so the module resolves, with no TS2307, and so does the call across the two files:
    // the importer reports nothing at all.
    expect(all(await server.diagnostics('main.shade.ts'))).toEqual([]);

    // Renaming the export must reach the importer's answer without anything asking about the
    // imported file: the service caches a file it pulled in through `readDocument` and never
    // re-reads it, so the sync has to re-send every document whose version moved.
    server.reopen('lib.shade.ts', PROJECT['lib.shade.ts'].replace('double', 'twice'));
    const after = await server.diagnostics('main.shade.ts');
    // One mistake, one diagnostic (the compiler's Rule 12.4): the compiler's TS8072 on the
    // import, which TypeScript's TS2305 for the same name merges into, and nothing on the call
    // that uses the name.
    expect(summarize(all(after))).toEqual(['8072/typeshade@3']);
    expect(after.semantic[0]?.text).toContain('has no export "double"');

    server.reopen('lib.shade.ts', PROJECT['lib.shade.ts']);
    expect(all(await server.diagnostics('main.shade.ts'))).toEqual([]);
  });

  it('leaves an import of a plain module unresolved, and reports it once, as the compiler', async () => {
    // `host.ts` is ordinary TypeScript, so the plugin does not serve it to the TypeShade program
    // (`docs/design.md` §1.7). The import is the compiler's TS8072, which TypeScript's TS2307 for
    // the same module merges into, and the call through it adds nothing.
    server.reopen('main.shade.ts', PROJECT['main.shade.ts'].replace('./lib.shade.js', './host.js'));
    const plain = await server.diagnostics('main.shade.ts');
    expect(summarize(all(plain))).toEqual(['8072/typeshade@3']);
    expect(plain.semantic[0]?.text).toContain('Cannot find the shader module "./host.js"');

    server.reopen('main.shade.ts', PROJECT['main.shade.ts']);
    expect(all(await server.diagnostics('main.shade.ts'))).toEqual([]);
  });

  it("resolves an import of a package's shader module by its name, through its package.json", async () => {
    // `shade-lib` publishes its shader module under the `typeshade` condition of `exports` (the
    // compiler's change 0024). The plugin serves the TypeShade program the package.json as well
    // as the shader, so the import resolves in both halves and the call through it is clean.
    server.open('uses-package.shade.ts');
    expect(all(await server.diagnostics('uses-package.shade.ts'))).toEqual([]);
    const text = PROJECT['uses-package.shade.ts'];
    const lines = text.split('\n');
    const call = lines.findIndex((line) => line.includes('triple(2.)'));
    const info = await server.request<{ displayString?: string }>('quickinfo', {
      file: server.file('uses-package.shade.ts'),
      ...Harness.at(call, lines[call]!.indexOf('triple') + 1),
    });
    expect(info?.displayString ?? '').toContain('triple(x: f32): f32');

    // A subpath the package's `exports` does not name is the compiler's TS8072, once, in its
    // words, which TypeScript's TS2307 for the same module merges into.
    server.reopen('uses-package.shade.ts', text.replace("'shade-lib'", "'shade-lib/warp'"));
    const refused = await server.diagnostics('uses-package.shade.ts');
    expect(summarize(all(refused))).toEqual(['8072/typeshade@3']);
    expect(refused.semantic[0]?.text).toContain(
      '"shade-lib" does not export "./warp": its package.json "exports" names no module for it.',
    );

    server.reopen('uses-package.shade.ts', text);
    expect(all(await server.diagnostics('uses-package.shade.ts'))).toEqual([]);
  });

  it('goes to the definition of an ambient name, in the library file beside the plugin (compiler 0143)', async () => {
    // The plugin names the file the build writes, `lib.typeshade.d.ts`, as the service's
    // `ambientLibUri`, so a definition of `mix` lands on its declaration there, one location for
    // each overload. A bare server knows no `mix` and finds no definition at all.
    server.open('ambient.shade.ts');
    const at = find(AMBIENT, 3, 'mix');
    type Definitions = { definitions?: { file: string; start: { line: number } }[] };
    const body = await server.request<Definitions>('definitionAndBoundSpan', {
      file: server.file('ambient.shade.ts'),
      ...at,
    });
    const definitions = body?.definitions ?? [];
    expect(definitions.length).toBeGreaterThan(0);
    const lines = readFileSync(AMBIENT_LIB, 'utf8').split('\n');
    for (const definition of definitions) {
      expect(definition.file).toBe(AMBIENT_LIB);
      expect(lines[definition.start.line - 1]).toMatch(/^declare function mix\b/);
    }

    const bare = await withBareServer(PROJECT, async (s) => {
      s.open('ambient.shade.ts');
      return s.request<Definitions>('definitionAndBoundSpan', {
        file: s.file('ambient.shade.ts'),
        ...at,
      });
    });
    expect(bare?.definitions ?? []).toEqual([]);
  });

  it('serves the subgroup functions of the ambient library (compiler 0117)', async () => {
    // `subgroupAdd` is declared in the ambient library the service type-checks against, so the
    // call is clean and its hover is the compiler's sentence. A bare server knows no
    // `subgroupAdd` and has nothing to say about it.
    server.open('subgroup.shade.ts');
    expect(all(await server.diagnostics('subgroup.shade.ts'))).toEqual([]);
    const at = find(SUBGROUP, 6, 'subgroupAdd');
    const info = await server.request<{ displayString?: string; documentation?: string }>(
      'quickinfo',
      { file: server.file('subgroup.shade.ts'), ...at },
    );
    expect(info?.displayString ?? '').toContain('subgroupAdd(value: f32): f32');
    expect(info?.documentation ?? '').toContain('the lanes of the subgroup');

    const bare = await withBareServer(PROJECT, async (s) => {
      s.open('subgroup.shade.ts');
      return s.request<{ documentation?: string }>('quickinfo', {
        file: s.file('subgroup.shade.ts'),
        ...at,
      });
    });
    expect(bare?.documentation ?? '').not.toContain('subgroup');
  });

  it('hovers an f64 module constant, and refuses one that calls a builtin that takes no f64 (compiler 0123)', async () => {
    // The constant's type is the compiler's: TypeScript alone would not know `f64`. A constant
    // that calls `countOneBits` on an `f64` is the compiler's TS8036, once: the function counts
    // the bits of an integer, so no compiler gives it a form for a double.
    server.open('f64.shade.ts');
    expect(all(await server.diagnostics('f64.shade.ts'))).toEqual([]);
    const info = await server.request<{ displayString?: string }>('quickinfo', {
      file: server.file('f64.shade.ts'),
      ...find(F64, 2, 'TAU'),
    });
    expect(info?.displayString).toBe('const TAU: f64');

    server.reopen('f64.shade.ts', F64.replace('sqrt(f64(2))', 'countOneBits(f64(2))'));
    const refused = await server.diagnostics('f64.shade.ts');
    expect(summarize(all(refused))).toEqual(['8036/typeshade@4']);
    expect(refused.semantic[0]?.text).toMatch(/^countOneBits .*; got f64\./);
    server.reopen('f64.shade.ts', F64);
    expect(all(await server.diagnostics('f64.shade.ts'))).toEqual([]);
  });

  it('reports the real errors in an untitled editor, whose name has no extension', async () => {
    // VS Code opens an untitled editor under a name with no extension, `^/untitled/...` on the
    // desktop and `/untitled/...` on the web. The service's own program left such a file out and
    // answered nothing, on the live vscode.dev (`docs/measurements/vscode-dev-live/`, finding 1).
    for (const name of [
      '^/untitled/ts-nul-authority/Untitled-1',
      '/untitled/ts-nul-authority/Untitled-2',
    ]) {
      server.open(name, BROKEN);
      expect(summarize((await server.diagnostics(name)).semantic)).toEqual(['8004/typeshade@5']);
      const info = await server.request<{ documentation?: string }>('quickinfo', {
        file: server.file(name),
        ...Harness.at(3, 22),
      });
      expect(info?.documentation ?? '').toContain('32-bit floating-point');
      server.close(name);
    }
  });

  it('gives TypeScript its file back when the directive is deleted', async () => {
    server.open('clean.shade.ts');
    expect(all(await server.diagnostics('clean.shade.ts'))).toEqual([]);
    server.reopen('clean.shade.ts', CLEAN_WITHOUT_DIRECTIVE);
    const after = await server.diagnostics('clean.shade.ts');
    expect(after.semantic.length).toBeGreaterThan(0);
    expect(after.semantic.every((d) => d.source !== 'typeshade')).toBe(true);
    server.reopen('clean.shade.ts', CLEAN);
    expect(all(await server.diagnostics('clean.shade.ts'))).toEqual([]);
  });

  it('never logs a decoration failure', () => {
    // A plugin that throws is caught and passed through, which keeps the editor working and
    // makes the failure silent. The log is the only place it shows.
    expect(server.log()).not.toContain('decoration failed');
    // tsserver catches an exception thrown inside an overridden member, logs this line and
    // drops the whole answer. That is how the region method lost its event for two pull
    // requests while every assertion stayed green (`decorate.ts`'s `toTextSpan`), so the log is
    // asserted directly rather than only through the features that would notice.
    expect(server.log()).not.toContain('Exception on executing command');
    expect(server.log()).toContain('[typeshade] plugin loaded');
  });
});

describe('a workspace with no tsconfig.json', () => {
  it('still gets the plugin, through the inferred project', async () => {
    const dir = writeFixture(INFERRED_PROJECT);
    const server = startServer({ dir });
    try {
      server.open('clean.shade.ts');
      expect(all(await server.diagnostics('clean.shade.ts'))).toEqual([]);
    } finally {
      server.stop();
      removeFixture(dir);
    }
  });
});

describe('a file without the directive', () => {
  it('produces the same events as a server with no plugin at all', async () => {
    // The only test that can prove a pass-through has no mapping layer in it: the same scripted
    // session against two servers, one with the plugin and one without, compared as the event
    // stream an editor would act on.
    const withDir = writeFixture(PROJECT);
    const withoutDir = writeFixture(PROJECT);
    const withPlugin = startServer({ dir: withDir });
    const withoutPlugin = startServer({ dir: withoutDir, plugin: false });
    try {
      const script = async (server: Harness): Promise<string> => {
        server.open('host.ts');
        server.open('host-imports-shader.ts');
        const results: unknown[] = [];
        results.push(await server.diagnostics('host.ts'));
        results.push(await server.diagnostics('host-imports-shader.ts'));
        const at = { file: server.file('host.ts'), ...Harness.at(5, 17) };
        results.push(await server.request('quickinfo', at));
        results.push(
          await server.request('completionInfo', {
            file: server.file('host.ts'),
            ...Harness.at(6, 21),
          }),
        );
        results.push(await server.request('navtree', { file: server.file('host.ts') }));
        results.push(await server.request('references', at));
        results.push(
          await server.request('documentHighlights', {
            ...at,
            filesToSearch: [server.file('host.ts')],
          }),
        );
        results.push(
          await server.request('organizeImports', {
            scope: { type: 'file', args: { file: server.file('host.ts') } },
          }),
        );
        server.open('plain-colours.ts');
        const spans = await classify(server, 'plain-colours.ts', COLOURS_WITHOUT_DIRECTIVE);
        expect(spans.length).toBeGreaterThan(0);
        results.push(spans);
        const answers = JSON.stringify(results).split(server.file('')).join('<dir>/');
        return `${answers}\n${server.comparableEvents()}`;
      };
      expect(await script(withPlugin)).toEqual(await script(withoutPlugin));
    } finally {
      withPlugin.stop();
      withoutPlugin.stop();
      removeFixture(withDir);
      removeFixture(withoutDir);
    }
  });
});

describe('the fixture with a real error', () => {
  it('is the shape the assertions above assume', () => {
    // A guard on the fixture rather than on the plugin: if `BROKEN` ever stops calling a
    // function that does not exist, the contrast test above would still pass while proving
    // nothing.
    expect(BROKEN).toContain('nope(1.)');
  });
});

describe('a host file that imports a shader through its host view (compiler 0009, 0013, 0016 and 0138)', () => {
  let dir: string;
  let server: Harness;

  beforeAll(() => {
    dir = writeFixture(HOST_IMPORT_PROJECT);
    linkCompiler(dir);
    server = startServer({ dir });
  });

  afterAll(() => {
    server.stop();
    removeFixture(dir);
  });

  it('type-checks a call with vector arguments against the view, and the plugin leaves it be', async () => {
    server.open('app.ts');
    expect(all(await server.diagnostics('app.ts'))).toEqual([]);

    // The view is what the host reads: a vector of the wrong length is TypeScript's own error
    // at the host's line, where the source's `vec2` would have been unresolved.
    server.reopen(
      'app.ts',
      HOST_IMPORT_PROJECT['app.ts'].replace('height([0.5, 0.5], k)', 'height([0.5], k)'),
    );
    const wrong = await server.diagnostics('app.ts');
    expect(wrong.semantic.map((d) => d.code)).toEqual([2345]);
    expect(wrong.semantic.every((d) => d.source !== 'typeshade')).toBe(true);
  });

  it('types a compute entry call and a draw against their views (compiler 0016, 0125)', async () => {
    server.open('gpu.ts');
    expect(all(await server.diagnostics('gpu.ts'))).toEqual([]);

    // The bindings object is typed exactly, so a binding the call leaves out is TypeScript's own
    // error at the host's line, and so is a field a draw's uniform leaves out. The clean pass
    // above also shows `Buffer` resolving through `typeshade/runtime/internal`: unresolved, the
    // overload that queues would take any value and return void, and `queued` would not tell the
    // two calls apart.
    server.reopen(
      'gpu.ts',
      HOST_IMPORT_PROJECT['gpu.ts']
        .replace('{ k: 2.5, xs, ys }', '{ k: 2.5, xs }')
        .replace('{ time: 0, scale: 0.02 }', '{ time: 0 }'),
    );
    const wrong = await server.diagnostics('gpu.ts');
    expect(wrong.semantic.map((d) => d.code)).toEqual([2769, 2741]);
    expect(wrong.semantic.every((d) => d.source !== 'typeshade')).toBe(true);

    // A draw that reaches no binding takes no bindings argument (`solid(canvas)` above, change
    // 0125), and one that reaches a binding still needs it: leaving it out is TS2554.
    server.reopen(
      'gpu.ts',
      HOST_IMPORT_PROJECT['gpu.ts'].replace(
        'fs(canvas, { frame: { time: 0, scale: 0.02 } })',
        'fs(canvas)',
      ),
    );
    expect((await server.diagnostics('gpu.ts')).semantic.map((d) => d.code)).toEqual([2554]);
  });

  it('types a kernel function call with a Float32Array and with a Buffer (compiler 0013, 0138, 0184)', async () => {
    server.open('kernel.ts');
    expect(all(await server.diagnostics('kernel.ts'))).toEqual([]);

    // The view carries the author's comment on `render`, and nothing else, so TypeScript's hover
    // over the call shows it as a library's comment (changes 0108 and 0184).
    const text = HOST_IMPORT_PROJECT['kernel.ts'];
    const line = text.split('\n').findIndex((l) => l.includes('render(k, 64, img)'));
    const hover = await server.request<{ documentation?: string }>('quickinfo', {
      file: server.file('kernel.ts'),
      ...find(text, line, 'render'),
    });
    expect(hover?.documentation).toBe(
      'Fills `out` with the height field, one value for each texel.',
    );

    // A call whose written arrays are all `Buffer`s only queues, so the view types it `void`,
    // and one given a Float32Array reads the array back, so it is a promise: awaiting the one
    // and dropping the other are TypeScript's own errors at the host's line. So is a plain
    // array where the loop's `array<f32>` takes a Float32Array or a `Buffer`, which no overload
    // of `total` accepts (TS2769).
    server.reopen(
      'kernel.ts',
      HOST_IMPORT_PROJECT['kernel.ts']
        .replace('render(k, 64, dev)', 'render(k, 64, img)')
        .replace('total(dev)', 'total([1, 2, 3])'),
    );
    const wrong = await server.diagnostics('kernel.ts');
    expect(wrong.semantic.map((d) => d.code)).toEqual([2322, 2769]);
    expect(wrong.semantic.every((d) => d.source !== 'typeshade')).toBe(true);
  });

  it('types direct, Buffer and planned entry constants through the generated view (compiler 0084)', async () => {
    server.open('overrides.ts');
    expect(all(await server.diagnostics('overrides.ts'))).toEqual([]);

    // The record accepts numbers and booleans. A string value is TypeScript's error at the
    // host call; declared names and per-name scalar ranges are validated by the runtime.
    server.reopen(
      'overrides.ts',
      HOST_IMPORT_PROJECT['overrides.ts'].replace('WIDTH: 32', "WIDTH: '32'"),
    );
    const wrong = await server.diagnostics('overrides.ts');
    expect(wrong.semantic.map((d) => d.code)).toEqual([2769]);
    expect(wrong.semantic.every((d) => d.source !== 'typeshade')).toBe(true);
  });

  it('still answers the shader itself from the TypeShade program', async () => {
    server.open('terrain.shade.ts');
    expect(all(await server.diagnostics('terrain.shade.ts'))).toEqual([]);
  });
});
