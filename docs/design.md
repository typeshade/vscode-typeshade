# TypeShade in the editor: architecture and decisions

Status: **proposal** for review. The pinned compiler is the commit of `vendor/typeshade`, past
TypeScript 7.1 since #79 and at `6522b690` since compiler change 0212, which moves `DocumentSync`
into the compiler and changes no row of §3. Before that it was at `20489de` for compiler change
0201, which changes what go to definition opens (§3, §3.1) and no row of §3, and before that at
`7f4317a9`
(2026-12-21, 07:04 UTC). The move from `3e1e8420` (2026-10-27 UTC) changes one row of §3:
`getDefinitionAndBoundSpan` answers a built-in name with its declaration in
`lib.typeshade.d.ts`, which the plugin writes and names through the host field `ambientLibUri`
(compiler change 0143). The pin `3e1e8420` integrated nullable values (0098), optional implicit
returns (0099), fixed-array destructuring, optional fields and parameters, and the corrected
last-logical-iteration result for fused reductions, and preserved the mappings in §3. Before it
this line named `45ec661` (2026-10-05). The document was first written against `3c0a2d7`, then against `a2240e0` (#51, 2026-09-15) plus three
branches that had not merged then and have since: `claude/d1-debugging-design` (PR #28, the
debugging design), `claude/d1-stepping-oracle` (PR #35, the `./debug` subpath) and
`claude/d1-launch-config` (PR #41, the launch configuration and the value formatter). The move
from `a2240e0` to `ef049e4` renames the package from `@xgis/shader-dsl` to `typeshade`, adds the
`./debug` and `./shade` subpaths, and grows `./language-service` by three exports
(`FUNCTION_DOCS`, `CONSTANT_DOCS`, `MATH_MEMBER_DOCS`) and nothing the plugin maps, so every
mapping in §3 stands as written. The moves from `ef049e4` to `eb0dde6` and on to `7f0b482` remove nothing this
repository names and change no mapping, and so does the move on to `c9dc8c0`, which adds
`typeshade check` as a function (`checkOpenDocument`) and the GLSL and HLSL names
(`FOREIGN_NAMES`). The moves
after `c9dc8c0` record what each owed in `compiler-changes.md` and change no mapping either: at
`41872ee` every service call in §3 type-checks and the tests pass, and `npm run check` passes at
`7c274e2` too. The move to `45ec661` changes no row: it corrects the `out` attribute's hover text. The move to
`ee4f9ab` changes no row either. The move to `a29410f` changed one row: `provideInlayHints` answered the `&` of the compiler's
change 0040, computed in the plugin. The move to `7f4317a` removed that hint with `@inout` and
`@out` (0142), and the row answers an empty list. §1.3, §4 and §7 were re-measured at `7f0b482` with the
plugin as it now ships, `typescript` inlined (PR 3); the figures that name `ef049e4` were measured
there. Every claim about the compiler names the file it comes from.
Nothing here is frozen, and §8 lists what is still open with the answer this document would
take.

Related: the compiler's `docs/language-service-api.md` (the language service contract, whose §1
and §10 item 8 place the language server and this repository's work), its `docs/debugging.md`
(the debugger's design, whose §5 decision 8 places the debug adapter here), and its
`docs/use-typeshade-surface.md` (the language).

## 0. What exists, on both sides

On the compiler side, the language service is built and tested. `createTypeshadeLanguageService`
(`src/language-service/service.ts`) asks TypeScript 7.1's checker about its own in-memory
document store (`src/language-service/session/document-store.ts`) and answers sixteen methods: document
lifecycle, diagnostics, completions, hover, definition, references, document symbols, signature
help, prepare-rename and rename, semantic tokens, compiled output, and the two position
conversions. It is exported as the package subpath `./language-service`
(`package.json` `exports`), it never imports a DOM or Node API, and it holds one cached
front-end analysis per document that diagnostics, symbols, tokens, hover and compiled output
all read. The cache key is `dependencyKey(uri)` (`src/language-service/service.ts`), the
document's own script version followed by the version of every document it imports,
transitively, so an edit to an imported shader invalidates the importer without the importer
being touched (`docs/language-service-api.md` §8).

Four properties of that service decide almost everything below.

1. **It builds its own program, with its own options.** `TYPESHADE_COMPILER_OPTIONS` in
   `src/language-service/session/compiler-options.ts` is `noLib: true`, `types: []`, `strict: true`,
   `experimentalDecorators: true`, `strictPropertyInitialization: false`, and the ambient
   vocabulary arrives as one virtual file under the uri `typeshade:shade.d.ts`
   (`AMBIENT_LIB_URI`), whose text is the `SHADE_DTS` string from
   `src/language-service/ambient.ts`. Where the plugin finds its library file, the text is
   `AMBIENT_LIB_FILE_TEXT`: the same declarations under six header lines (§3).
2. **`lib: []` is required, not preferred.** `SHADE_DTS` declares its own `Array`, `Function`,
   `Object`, `Math` and `Pick` stand-ins, because a `"use typeshade"` file is not a JavaScript
   program. Dropped into a program that also loads the standard library it collides head-on: 19
   errors on `hello.shade.ts`, most of them reported inside `lib.es5.d.ts` and `lib.dom.d.ts`
   (duplicate `Pick`, `Math` redeclared, duplicate index signature for `number`), measured on
   `claude/c6-ambient-lib` and written up in that branch's README section "Type-checking
   `.shade.ts` with tsc".
3. **It knows types TypeScript cannot.** Since #51 the front end records every name a document
   declares, with its `ShaderType` and the span of the declared identifier
   (`src/compiler/ts/symbols.ts`, reaching the service as `CompileTsSourceResult.symbols`), and
   `getHover` renders the compiler's type for those names. That closes a gap the ambient lib
   cannot: the scalar brands are optional, so TypeScript infers `let x = 1.` as plain `number`
   where the compiler means `f32`. It is also why §3 replaces quick info rather than merging it,
   and the probe measured what the unhelped answer looks like, `vec4(...)` reading as `any`.
4. **The service decides which TypeScript diagnostics survive.** The filter table is
   `TS_DIAGNOSTIC_FILTERS` in `src/language-service/diagnostics.ts` (lines 760 to 839), seven
   rules each carrying its own reason: TS1206 under `isDecoratorOnTopLevelFunction`, which
   covers the stage decorator on the function and `@builtin(...)` and `@location(...)` on its
   parameters alike; TS2362, TS2363, TS2365 and TS2322 under four predicates that ask the
   checker whether the operand's own type carries one of `GPU_BRAND_TAGS` (`ambient.ts`); and
   TS2345 and TS2769, the same arithmetic reaching a call's argument, the second for an
   overloaded callee, dropped only when the shape the arithmetic would have produced is one
   some overload accepts. `docs/language-service-api.md` §6 is the policy behind them, and it
   names TS2304, TS2349, TS2564 and TS1206 in prose; the arithmetic rules live only in the
   source file, which is why this document cites the file. `tsc` on its own cannot do any of that filtering: the
   `claude/c6-ambient-lib` branch measured 11 TS1206 left over across the five examples.

On this repository's side there is the workspace of PR 0 and nothing else: a pass-through
plugin skeleton, an extension skeleton, and the gate.

Between the two sits the fact this whole document is about. A TypeShade file needs the program
of point 1, and the editor already has a different one.

## 1. Delivery vehicle

**Decision: a TypeScript server plugin is the core, and the VS Code extension is a thin shell
over it plus the pieces tsserver cannot carry.**

### 1.1 The shape

`@typeshade/tsserver-plugin` is a CommonJS module whose module export is the factory tsserver
calls on the desktop (VS Code for the Web gets a second entry, an ES module with the same factory
as its default export, §3.1) (`ts.server.PluginModule` and `ts.server.PluginCreateInfo` are declared in
`typescript/lib/typescript.d.ts`, not only in the deprecated `tsserverlibrary.d.ts`). tsserver
hands it the project's `LanguageService`, the project's `LanguageServiceHost`, and its own
`typescript` module; the factory returns a service that is the project's own for every file and
TypeShade's for a file carrying the directive.

Inside, the plugin owns one `TypeshadeLanguageService` per project. Documents are synced from
tsserver's own script snapshots, so the plugin never reads a file itself: on each request for a
file it wants to answer for, it compares `info.languageServiceHost.getScriptVersion(fileName)`
with the version it last stored and calls `openDocument` or `updateDocument` with
`getScriptSnapshot(fileName).getText(0, length)` when they differ.

Three rules keep that document set honest, and each exists because of something in the
service's own session (`src/language-service/session/`).

- **A file that loses its directive is closed.** Editing `"use typeshade"` out of a file makes
  it an ordinary TypeScript file, and from the next request the plugin passes it through; if
  the plugin did not also call `closeDocument`, the TypeShade program would hold it forever,
  since the file is still in the project and the pruning rule below cannot fire for it. A file
  that gains the directive is the same transition backwards, and costs nothing: the next
  request syncs it like any other.
- **A file the project drops is closed.** The plugin compares
  `info.project.getProjectVersion()` and prunes documents no longer in the project's file
  names, which is the only other moment the set can shrink.
- **An imported shader is opened as a document, not left to `readDocument`.** The host caches a
  file pulled in through `readDocument` in its `imported` map on first resolution
  (`host.ts`, `resolveModuleNameLiterals`) and never re-reads it while it stays there, so its
  script version is frozen at the revision of that first read and an edit to it would be
  invisible to the importer's diagnostics. The plugin therefore syncs every directive-carrying
  file it resolves an import to, by the same version comparison as above, and `readDocument`
  stays as the fallback for a file tsserver has no snapshot for.

**Where the plugin reads a file itself.** Snapshots are not all of it. A `package.json` the
compiler asks for, and a file tsserver has no snapshot for, are read through the sync host's
`readFile` (the compiler's `DocumentSync`, which `typeshade/language-service` exports). On the desktop that is `info.languageServiceHost.readFile`: the
project's own host goes to `DocumentSync` unchanged (`syncHostOf` in `decorate.ts`). On the web it
is `info.serverHost.readFile`, because that is the reader measured to answer inside the web
worker: it returned a mounted file's text on a cross-origin isolated page and `undefined` on one
that was not (`docs/measurements/web-plugin-load/`). Snapshots, versions, the file list and the
project version come from the language service host on both platforms, since `serverHost` has no
counterpart for them. In TypeScript 5.6.3 and 6.0.3 the two readers are the same function
(`Project.readFile` is `projectService.host.readFile`), which was read from those sources, not
run under both; it is why the desktop path stays as it was.

Every editor that runs tsserver gets the result: VS Code, Cursor, Windsurf, WebStorm, Neovim's
`ts_ls`, Sublime's LSP-typescript. The VS Code extension's part in it is four lines of manifest,
`contributes.typescriptServerPlugins` (§4).

### 1.2 What the alternative would cost

A standalone LSP server is the shape `docs/language-service-api.md` §1 and §10 item 8 name, and
it is a real option: the service is already LSP-shaped, so the server would be document sync,
JSON-RPC, semantic token delta encoding, and nothing else. What it does not solve is the part
that matters:

- **It cannot make TypeScript's own answers go away.** A `.shade.ts` file is a `.ts` file, so
  VS Code's built-in TypeScript extension claims it and publishes diagnostics for it. Measured:
  58 false semantic errors across the compiler's six examples
  (`docs/measurements/two-program-cost/`), and 4 on a nine-line fragment through a real tsserver
  (`docs/measurements/tsserver-plugin-load/`). A separate server publishes its own diagnostics
  beside those, so the user sees both sets. The only supported way to suppress the built-in
  extension's semantic answers for a file is to stop the file being TypeScript, which means a
  separate language id, which throws away TypeScript's own grammar, its rename, and every other
  extension that works on TypeScript. A plugin replaces the answers instead of competing with
  them.
- **It buys nothing the plugin does not have.** Both run the same
  `TypeshadeLanguageService`. The difference is the transport and who owns the buffer.
- **It costs a second editor integration per editor.** The plugin is configuration; a language
  server is a client per editor.

The plugin's own cost is the honest half: a plugin runs inside tsserver, so a slow or throwing
plugin degrades the editor's TypeScript experience for the whole project, and plugin loading is
opaque when it fails. §6 answers the first with a per-request budget and a pass-through on
exception, and the second with the log assertion the probe already makes.

An LSP server stays additive. It would be a second adapter over the same service, for editors
with no tsserver, and nothing in this design forecloses it. That is §8 item 4.

### 1.3 What the two programs cost

**These figures are from before TypeScript 7.1.** The compiler's checker runs outside the plugin
since #76 (§2). Measured for that issue on 2026-12-22 at the compiler `9a690c4b`, with VS Code
1.151.1 on Linux x64 and VS Code for the Web in Chromium, two runs or more:

|                                                      | TypeScript 7.1                                     | Before          |
| ---------------------------------------------------- | -------------------------------------------------- | --------------- |
| Desktop, open to the first diagnostic                | 4.0 to 5.0 s                                       | 5.0 to 6.0 s    |
| Desktop, edit to diagnostic, small shader            | 0.34 to 0.37 s                                     | 0.35 to 0.37 s  |
| Desktop, edit to diagnostic, 73 KB shader            | 2.6 to 5.9 s                                       | 3.0 to 4.5 s    |
| Desktop memory, two tsservers and the extension host | 0.96 to 0.99 GB, and three children of 23 to 56 MB | 1.32 to 1.35 GB |
| Web, open to the first diagnostic                    | 8.4 to 10.8 s                                      | 8.1 to 9.3 s    |
| Web memory, the renderer with all workers            | 0.92 to 1.21 GB                                    | 0.97 to 1.06 GB |

The rest of this section is the earlier measurement. Its argument about the second program holds,
and its sizes do not.

The measurement, its driver and its harness are in `docs/measurements/two-program-cost/`. It
runs under node, because tsserver does, in a process that does nothing else, three times per
mode, over a fixture of 150 plain TypeScript modules plus the compiler's six `.shade.ts`
examples. The plugin's code is measured as it will ship: an esbuild CommonJS bundle of the
compiler's `./language-service` subpath, 10.6 MB (11,102,632 bytes), **carrying its own
`typescript`**.

That last part is a correction, and it is the largest number in this section. Until PR 3 the
bundle left `typescript` external, and this measurement loaded `typescript` before its baseline
so the plugin was not charged for a copy tsserver already had. A real VS Code showed the
argument was wrong: external means node resolves the require by walking up from wherever the
bundle sits, which finds a DIFFERENT copy in a development checkout and nothing at all in a
packaged extension. §2 has what that cost and how it was found. The plugin therefore does carry
a second `typescript`, it does pay for it, and the numbers below say so.

The plugin's own bundle, the same subpath plus everything in `packages/tsserver-plugin/src`, was
10.6 MB (11,131,568 bytes) as built at `7f0b482`, when the figures below were measured. Built at
the pinned `7c274e2` on 2026-09-29 it is 11.7 MB (11,706,860 bytes), and the figures below were
not repeated for it. The two numbers measure different things and are close enough to be mistaken
for each other, so both are spelled out wherever either appears.

**The web plugin is a third number, and the smallest.** VS Code for the Web fetches the plugin
into a worker on every start, so it is built differently from the desktop file
(`scripts/build.mjs`): a browser ES module, minified, with `typescript` still inlined for the
reason above. `packages/tsserver-plugin/dist/index.web.js` is 4.4 MiB (4,601,293 bytes) and
1,294,866 bytes gzipped at level 9, against 11,706,860 bytes for the desktop file. What a CDN
sends for it, whether compressed or not, is not measured (§7, §8 item 12).

Every figure in the table below was measured with the compiler at `7f0b482`. Earlier figures in this
section were taken before the correction, with `typescript` external and loaded ahead of the
baseline, so they measured a bundle that no longer ships and are not repeated.

The phases are separated because they are paid at different times.

| What                                                          | When it is paid           | 6 shaders                 | 60 shaders               |
| ------------------------------------------------------------- | ------------------------- | ------------------------- | ------------------------ |
| Requiring the plugin's bundle                                 | once per tsserver process | 240.5 to 277.1 ms, 45 MB  | 236.5 to 292.1 ms, 45 MB |
| Building the TypeShade program and answering for every shader | once per project          | 206.5 to 215.2 ms, 9.8 MB | 400 to 516.6 ms, 15.1 MB |
| Retained in tsserver, both phases together                    |                           | 54.8 MB                   | 60.1 MB                  |
| One edit plus diagnostics for a shader file                   | once per keystroke        | 9.1 to 10.6 ms            | 8.4 to 9.1 ms            |

Beside them, what the editor does today with no plugin, on the same fixture: 986.1 to
1345 ms to build the project and answer for all 156 files, 63.9 MB of heap for that program,
11.8 to 16.3 ms for one edit to a shader file, and **58 semantic errors on the six examples,
every one of them false**, exactly 58 in every run.

So the plugin adds about 55 MB and about 470 ms, once, to a process that is already holding
63.9 MB for the project itself, and answers a keystroke in a shader file faster than the
project program does. The keystroke figure looks like a mistake and is not: the TypeShade
program re-checks one small file against the ambient lib alone, while the project program
re-checks the same file against `lib.es2022` plus `lib.dom` inside a 156-file program.
`SHADE_DTS` was 11015 characters over 265 lines at `a2240e0`, and is 164,240 characters over
2636 lines at `ef049e4` (both measured through the subpath), ten times larger and still under a
tenth of the 32,672 lines of `lib.es5.d.ts` and `lib.dom.d.ts` alone, which is why the
re-measured keystroke above kept its lead.

**Is 55 MB still worth it?** Yes, and the comparison that settles it is the alternative, not
zero. A standalone language server runs the same service in a process of its own, so it holds
the same second `typescript` and the same second program, plus a process and a client per
editor, and it publishes its diagnostics BESIDE TypeScript's rather than replacing them (§1.2).
Nothing about this number moves the delivery-vehicle decision. What it does raise is a new
question, §8 item 11: sharing one `typescript` between the plugin's service and the host's
tsserver would give back about 15.5 of the 55 MB (what requiring `typescript` 5.6.3 alone
retains, measured the same way), and the only thing standing in the way is that
the host's version is not one the compiler is tested against.

**Where the cost lives, and what it scales on.** The fixed half is by far the larger one:
loading the plugin's own code costs 45 MB whatever the project holds, flat to the tenth of a
megabyte between the two fixtures, and about 15.5 MB of that is the bundled `typescript`. The
per-project half scales on shader files alone, and gently: ten times the shaders costs 5.3 MB
more and roughly twice the time, while the 150 host modules contribute nothing to either, since
a TypeShade program holds the shader files and `SHADE_DTS` and nothing else (§1.7 is why that
is a language fact rather than a configuration choice). The fixture's host count was not varied,
so "a larger project costs the second program nothing" is an argument from what is in the
program, not a measurement of two project sizes.

**The method is part of the finding.** An earlier version of this section reported 63.3 ms and
4.4 MB, and neither reproduced: measured in one process that also held the project program, the
same heap quantity came back as 5.1, 13.1 and 40.3 MB on three runs. Measured in isolation it
is 5.1 MB in every run, to the tenth. The README records the four method faults and the fifth
found during the rewrite, that charging the plugin for loading the HOST's `typescript` (which
tsserver has loaded before it asks for a plugin) tripled the require phase. An independent run
of the corrected method, in PR 2's review, reproduced the heap figures to 0.1 MB.

The fifth fault then came back with the opposite sign, which is the most useful thing this
measurement has done. Not charging the plugin for the host's copy was right; concluding from
that that the plugin needs no copy of its own was not, and the measurement encoded the wrong
half of it for two pull requests. The number only moved when a real VS Code proved the bundle
could not reach the host's instance at all.

### 1.4 How a TypeShade file is recognized

**Decision: by the directive, read off the parsed source file, never by the file name.**

The rule is the compiler's own: a top-level statement that is the string literal `use typeshade`. The
compiler exports it as `hasUseTypeshadeDirective(text)` (`src/compiler/ts/directive.ts`), which scans
the text since TypeScript 7.1. The plugin applies the same rule to the file tsserver has already
parsed, with tsserver's own TypeScript, and shares the exact string, `USE_TYPESHADE`
(`packages/tsserver-plugin/src/directive.ts`). The extension has no parsed file and asks the
compiler.

`.shade.ts` is a convention for what a shader is, and a useful one: it is what the examples are
named. It is not the rule for that, because the compiler's rule is the directive, and an
editor that disagreed with the compiler about which files are shaders would be worse than an
editor with no support at all. For a module a host imports, the name is the rule (the compiler's
Rule 3.8, since proposal 0009): `typeshade/vite` refuses a directive file under any other name
that the bundle reads, with the rename. That rule decides what may be imported, not what is a
shader, so the plugin keeps reading the directive. The extension is free to use the name where the name is all it
has, which is exactly one place: a glob for an activation event (§4).

The cost of reading the directive is a parse, and the plugin pays nothing for it: the source
file it reads is the one tsserver's own program already parsed, taken from
`info.languageService.getProgram()`. A file that is not a shader costs one `statements` scan of
its top level and no more.

### 1.5 What the plugin does for a file without the directive

Nothing at all. Every decorated method checks the directive first and, when it is absent, calls
straight through to the project's own method and returns its result unchanged. There is no
mapping layer in that path, so there is nothing to have a bug in. §6 pins it with a test that
compares a whole protocol session's events with the plugin loaded against the same session with
the plugin absent and requires them to be identical for non-directive files.

### 1.6 A `.ts` file that imports a `.shade.ts` file

**Decision: the host side stays plain TypeScript, answered by tsserver's own program, and the
plugin does not touch it.**

A host module that does `import { height } from './terrain.shade.ts'` is asking a question about
values and types in its own program, not about shader semantics. Since compiler proposal 0009
the compiler answers it with a generated file: `typeshade/vite` (and `tshc sync`, for a
clean checkout) writes a _host view_, `terrain.shade.typeshade.ts`, beside each module, declaring
what a host can call with host types (a `vec2` parameter is `readonly [number, number]`, an entry
point a host cannot call is `never` with the reason). The host `tsconfig.json` adds
`"moduleSuffixes": [".typeshade", ""]`, so tsserver resolves `./terrain.shade.ts` to the view,
and an `exclude` of the shader sources, so the source is not pulled back in. The host file then
type-checks exactly, in its own program, and the plugin has nothing to add: a wrong vector length
is TypeScript's own TS2345 at the host's line. `HOST_IMPORT_PROJECT` in
`packages/tsserver-plugin/src/fixtures.ts` pins this for a helper call; since compiler proposal
0016, for a `@compute` entry's call and a full-screen `@fragment` entry's draw, whose bindings
object is typed exactly; and since proposal 0013, for a kernel function called with a
`Float32Array`, which returns a promise, and with a `Buffer` from `array()` (compiler change
0138), which only queues and is `void`.

A project without that setup still resolves the import to the source itself, under the older
`./x.shade.js` specifier, and gets approximate types (`vec4` is unresolved in the host program,
so an entry's return type degrades to an error type). The plugin does not repair that either:
for it to answer a host file's question about an imported shader, it would have to hold host
files in the TypeShade program, which is the collision of §0 point 2. The shader-to-shader
`./lib.shade.js` specifier of §1.7 is a different case, the service's own resolution, and stays.

### 1.7 A `.shade.ts` file that imports a plain `.ts` file

**Decision: the plugin serves the TypeShade program only files that carry the directive. A
relative import of a non-directive file resolves to nothing, and the shader file reports it as
the compiler's `TS8072`.**

The reason is §0 point 2 again: a plain TypeScript module is written for the standard library,
and the TypeShade program has none. Pulling it in would put its own text under `lib: []` and
produce errors inside a file the user never asked to be a shader. The compiler's own multi-file
story is a story about shaders only. Since proposal 0022 (the compiler's Rule 3.9, surface §68) a
`"use typeshade"` file imports what another one exports, and every path follows the import:
`compile()` and `compileTsSource` read it through a `readDocument` hook, and the service analyses
a document as the entry of its program, reading each import from the text its TypeScript half
holds, an open document's first and the host's `readDocument` otherwise
(`src/language-service/service.ts`). The entry and the shader files it imports are one program
and one module, and a mistake located in an imported file is shown on that file. A plain module
has no place in that program, so the editor is not the place to invent one.

Concretely, the plugin's `readDocument` host hook (`TypeshadeLanguageServiceHost.readDocument`,
`src/language-service/service/types.ts`) reads the file through tsserver's host, parses its first
statements for the directive, and returns the text only when the directive is there. What the
shader file then reports is the compiler's own diagnostic, once: `TS8072` on the import, which
TypeScript's `TS2307` for the same module merges into (the compiler's Rule 12.4), reading
`Cannot find the shader module "./util.js"` and the path it looked for. `compile()` handed the
file says more (`is not a shader module`), but the service's two halves read one program, so the
plugin cannot show the file to one half and keep it from the other. That is §8 item 3, and
`packages/tsserver-plugin/src/tsserver.test.ts` pins the one diagnostic.

Since the compiler's change 0024 a shader imports a package's shader module by the package's
name, `import { fbm } from "shade-noise"`, and the compiler finds the package through the
`package.json` files it asks `readDocument` for, from the importing file's directory up. The
reader serves a `package.json` as it is, read through tsserver's own `readFile`, as TypeScript
reads one for its own module resolution, so no script of the project is made for it and it never
becomes a document of the TypeShade program. The shader module the package publishes under the
`typeshade` condition of `exports` is served as any shader is, and a package's JavaScript is not:
an import that resolves only to `dist/index.js` is `TS8072`, `Cannot find the shader module
"shade-noise"` with the path it looked for, where `compile()` handed the file says it does not
begin with the directive. The extension's `shaderReader` reads the same way. The tsserver test and
`model.test.ts` import a fixture package.

### 1.8 The editor goes green while `tsc` stays red

This is the most visible cost of the decision, and it will be the first bug report.

The plugin replaces the language service's answers, and nothing else. A project whose
`tsconfig.json` includes its `.shade.ts` files keeps compiling them as ordinary TypeScript, so
`tsc --noEmit` on the command line and in CI keeps reporting the same errors §1.3 measured, 58
of them across the six examples, while the editor shows a clean file. An editor and a build
that disagree about whether the code compiles is worse than either being wrong on its own.

The remedy exists and is measured, on `claude/c6-ambient-lib`: the shader sources go in a
project of their own (and, where a host imports them, the main config also gets the host view's
`"moduleSuffixes": [".typeshade", ""]`, since an `exclude` alone does not stop an import from
pulling a source back in, §1.6), a `tsconfig.shade.json` with `lib: []`, `types: ["typeshade/shade"]`,
`experimentalDecorators` and `strictPropertyInitialization: false`, which leaves 11 TS1206 and
one TS2542 across the five examples there (the TS2542 is fixed on `main`, since the ambient
`array<T, N>` index signature is writable now). `lib: []` is not a preference in that file
either, for §0 point 2's reason.

**Decision: the extension notices and offers, and never edits a `tsconfig.json` on its own.**
Concretely: when a directive file is open and the workspace has a `tsconfig.json` whose
`include` reaches it, the status bar item (§4) says so, and a command,
`typeshade.createShaderTsconfig`, writes `tsconfig.shade.json` beside it and prints the two
lines the user must add to the main config: the shader sources in its `exclude`, and
`"moduleSuffixes": [".typeshade", ""]` beside it. Writing into an existing `tsconfig.json`
unasked is the kind of help that loses trust the first time it reformats a file.

The residual TS1206 is not something this repository can close: it is a grammar rule, and only
the language service filters it (§0 point 4). A project that wants a silent `tsc` filters that
code in its own build. That is §8 item 9.

## 2. The compiler dependency before 0.1.0

The compiler is not on npm. Its `package.json` `exports` point at TypeScript sources
(`"." : "./src/index.ts"`), its name is `typeshade` (it was `@xgis/shader-dsl` until #29, which
also brought the `dist/` layout and the publish workflow), and one entry already points at
`dist/`: `"./shade": "./dist/shade.d.ts"`, the ambient lib as a types-only subpath. Every other
checked-in export stays on `./src/*.ts`: `scripts/publish-manifest.ts` rewrites them onto
`dist/` at publish time, in a checkout that is thrown away. That is what makes "the compiler's exports pointing at `.ts` costs us
nothing" true, before and after it publishes.

**Decision: a pinned git submodule at `vendor/typeshade`, bundled from sources with esbuild,
replaced by the npm dependency `typeshade` on the day it publishes.**

This is what the site does with `vendor/shader-dsl`, and it has three properties nothing else
here has. The pin is a commit, so a bisect is possible and a bump is a reviewable diff of one
line. The sources are compiled by our own build, so the compiler's `exports` pointing at `.ts`
costs nothing. And the switch to npm is a one-line change of an import specifier's resolution,
because the bundle is built against the same specifiers the published package will serve
(`typeshade` and `typeshade/language-service`, never a deep path into `src/`).

How it is wired:

- `vendor/typeshade` is a submodule pinned to a commit of `typeshade/typeshade`. CI checks out
  with `submodules: true`.
- `packages/tsserver-plugin` and `packages/vscode-typeshade` import three package specifiers:
  `typeshade`, `typeshade/language-service`, and, once PR 4 needs it, `typeshade/debug`. The web
  plugin adds `typeshade/wasm`, which starts the wasm build. The
  workspace root maps them to `vendor/typeshade` through `tsconfig` `paths` for type-checking
  and through an esbuild alias for the bundle, in one place each, so the eventual npm
  dependency deletes three entries and changes no source file. All three are in the pinned
  `exports` (`"./debug": "./src/debug.ts"` since #35), so the switch to npm waits on nothing but
  the compiler publishing.
- **Two TypeScripts, and neither is the other's.** The repository installs `typescript` 5.6.3, the
  classic one, and `typescript-7`, an npm alias for `typescript` 7.1.2, the exact version the
  compiler depends on.
  - The classic one is what tsserver is. The plugin uses its types, its tests run its
    `tsserver.js`, and eslint needs its API. At run time the plugin never uses a copy of its own: it
    reads every node that came from tsserver with `modules.typescript`, the instance tsserver hands
    it, because a `ts.is*` predicate compares `node.kind` against its own module's `SyntaxKind`
    table (`packages/tsserver-plugin/src/directive.ts`). A real VS Code showed what the other way
    costs: with nodes of TypeScript 6.0.3 and predicates of 5.6.3 the first `navtree` request died,
    and the window reported nothing on any file. That is why the electron suite checks a plain file
    with a real TypeScript error first (§6).
  - TypeScript 7.1 is what the compiler asks. Its sources import subpaths (`typescript/sync`,
    `typescript/ast`), and the build, the type check and the tests map each to `typescript-7`. The
    type check itself runs with the `tsc` of 7.1, since the compiler's sources need 5.7 or newer.
- **TypeScript 7.1 is a program outside the bundle.** Its JavaScript, a client of about 1 MB, is
  inlined in both desktop bundles and in the web plugin. The checker is a Go program:
  `@typescript/typescript-<platform>-<arch>`, a native executable of 26 MB that the client starts as
  a child process, or `@typescript/typescript-wasip1-wasm`, a wasm build of 54 MB that runs inside
  the process. The owner decided on 2026-12-22 (#76): the native program on the desktop, in one
  package for each platform (§7), and wasm on the web (§3.1).
- **How a desktop bundle finds the program.** TypeScript looks for it from its own file,
  `typescript/lib/getExePath.js`, and inlined that file is the bundle. The build changes that one
  expression: the bundle resolves `typescript/package.json`, or `typescript-7/package.json` in this
  repository, takes the one of the version it was built with, and TypeScript's own search goes on
  from there (`scripts/build.mjs`). The build also makes the client throw, with the system's code,
  when the system refuses to start the program: node would raise an event that nothing handles. The
  build fails when a new TypeScript no longer has the text it changes. So a package carries
  `node_modules/typescript` with the manifest and the licenses, and the native package beside it.
- **When the program fails.** The service starts a new child and asks again, once. When that one is
  lost too, or the system refuses to run the program, it throws. The plugin then answers that request
  with nothing, or for the diagnostics with one TS8081 that names the program, and writes a line to
  the tsserver log, so plain TypeScript in the same server goes on
  (`packages/tsserver-plugin/src/compiler-loss.ts`). Nothing in that process then asks the
  compiler for 5 s, because a failure can itself take seconds, and the time doubles up to 5 minutes
  while the program goes on failing. After each pause the plugin has the editor ask again, so the
  error goes when the program is back. A source on which the compiler itself throws gets a TS8081 of
  its own words and no pause, since the program runs. The extension's preview, entry list and Canvas
  ask through the same guard, log to the extension host and keep the last output that compiled.
- **Node 20.16** is what TypeScript's client needs (`process.getBuiltinModule`), so `engines.vscode`
  is `^1.94.0`, the first VS Code that has it.
- Both desktop bundles are esbuild with `platform: 'node'`, `format: 'cjs'`, `target: 'node20'`, and
  `vscode` external in the extension's, because the extension host provides it.

**How the pin is bumped.** A bump is its own pull request, and it carries: the submodule commit
moved to a specific SHA of `typeshade/typeshade` `main` (never a branch), the compiler's
`src/__api__/surface.md` diff between the old and the new SHA quoted in the body (that file is a
generated list of every public export, and `git diff` over two SHAs of it is exactly the list of
what changed for us, which is what the compiler's own `src/api-surface.test.ts` exists to
guarantee), and the full local gate green. A bump that changes what the plugin maps also changes
§3's table in the same pull request. Nothing else may move the pin: no floating branch, and
nothing in CI that moves the pin on `main` (no `--remote` update in a build, no auto-merge).

**Who proposes the bump.** A workflow does, so the pin stops falling behind: by hand it had
drifted 104 commits by #4. `.github/workflows/pin-compiler.yml` runs once a day, on demand, and
on a `compiler-updated` repository dispatch. It resolves the compiler's `main` to one SHA,
commits the submodule at that SHA on the `pin/compiler` branch, and opens one pull request (or
refreshes the one already open) whose body lists the compiler commits it takes in and quotes the
`surface.md` diff between `main`'s pin and the new SHA. A diff over 200 lines is summarised
instead of quoted, by `scripts/surface-diff.mjs`: the export count per subpath, and every export
and every shape definition added, removed or changed. That keeps the decision above intact, not
relaxed. The workflow proposes a specific SHA and never a branch, it never merges, and a person
reads the surface diff, fixes on the branch whatever the new compiler breaks, updates §3's table
if the mapping moved, and merges it.

A run that finds the pull request open merges `main` into its branch, then moves the pin on top,
and never rebases or force-pushes over the fixes on it. Without that merge the branch keeps the
tree of the day it opened, and its CI fails after `main` changes how the compiler is built. A
conflict in the pin is settled by the run, which writes the pin again. A conflict in any other
file is written as one comment on the pull request and waits for a person. Any other failed run
keeps one issue, "pin-compiler: the compiler pin is not moving", which the next good run closes.
A branch with no open pull request starts again from `main`. A branch that holds a person's
commits which no merged pull request took in is left as it is, and the run uses
`pin/compiler-<sha>`. The git steps are `scripts/pin-compiler.sh`, tested against scratch
repositories by `scripts/pin-compiler.test.ts`.

A pull request opened with `GITHUB_TOKEN` starts no
`pull_request` run, so the workflow dispatches `ci.yml` on the branch, which is why `ci.yml`
takes `workflow_dispatch`; `ci.yml` only checks and publishes nothing from any ref. The
repository needs one setting for the pull request step: Settings > Actions > General > "Allow
GitHub Actions to create and approve pull requests". Without it the branch is pushed and the
pull request step fails, so the proposal is never silent.

## 3. The feature matrix

Nullable values use the existing diagnostic and quick-info mappings below. The compiler supplies
`T | null` and three-state hover text, and replaces nullable-read TypeScript errors with TS8003.
The plugin adds no separate nullable type system or diagnostic code (0098).

The compiler's own layering rule (`docs/language-service-api.md` §1) is that adapters convert
and the service decides. The plugin is an adapter, so this table is a mapping table and every
row's right column is a call into `TypeshadeLanguageService`.

Two general rules apply to every row. For a file without the directive, the plugin calls the
project's method and returns its result unchanged (§1.5). For a file with the directive, the
plugin answers from the TypeShade service and never merges the two, because merging is how a
false positive survives.

Which methods matter was read off `typescript.js` rather than off the type declarations: every
`getLanguageService().<method>` and `languageService.<method>` call site in the pinned 5.6.3 was
listed, so a row here names something tsserver actually calls.

| `ts.LanguageService` method                                                             | Directive file                                                               | Service call                        |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ----------------------------------- |
| `getSemanticDiagnostics`                                                                | replaced, minus the entries the syntactic pass already reported              | `getDiagnostics(uri)`               |
| `getRegionSemanticDiagnostics`                                                          | replaced with nothing (below)                                                | none                                |
| `getSyntacticDiagnostics`                                                               | passed through                                                               | none                                |
| `getSuggestionDiagnostics`                                                              | replaced with nothing                                                        | none                                |
| `getQuickInfoAtPosition`                                                                | replaced, so the compiler's own type reaches the tooltip (§0 point 3)        | `getHover(uri, position)`           |
| `getCompletionsAtPosition`                                                              | replaced                                                                     | `getCompletions(uri, position)`     |
| `getCompletionEntryDetails`                                                             | replaced, from the same list matched by name                                 | `getCompletions(uri, position)`     |
| `getSignatureHelpItems`                                                                 | replaced                                                                     | `getSignatureHelp(uri, position)`   |
| `getDefinitionAndBoundSpan`                                                             | replaced; a built-in name opens `lib.typeshade.d.ts` (below)                 | `getDefinition(uri, position)`      |
| `findReferences`                                                                        | replaced, regrouped per file with a `definition` per group                   | `getReferences(uri, position)`      |
| `getReferencesAtPosition`                                                               | replaced, for clients that call it                                           | `getReferences(uri, position)`      |
| `findRenameLocations`, `getRenameInfo`                                                  | replaced                                                                     | `rename(...)`, `prepareRename(...)` |
| `getNavigationTree`, `getNavigationBarItems`                                            | replaced                                                                     | `getDocumentSymbols(uri)`           |
| `getEncodedSemanticClassifications`                                                     | replaced, lossily (below)                                                    | `getSemanticTokens(uri, range)`     |
| `provideInlayHints`                                                                     | answers `[]` for a shader: the `&` hint went with `@inout` and `@out` (0142) | none                                |
| `getCodeFixesAtPosition`, `getCombinedCodeFix`                                          | replaced with nothing, for now                                               | none                                |
| `getDefinitionAtPosition`, `getTypeDefinitionAtPosition`, `getImplementationAtPosition` | replaced, from the same definition list                                      | `getDefinition(uri, position)`      |

**`findReferences` is the one tsserver actually calls**, at `typescript.js:189656` in
`getReferencesWorker`, the `references` command path; `getReferencesAtPosition` has no call site
in the server at all. A matrix that decorated only the latter would leave Find All References on
a shader symbol answered by the project's program, silently, with no test failing, which is why
§6 asserts it.

**"Everything else is passed through" was wrong, and the leak is quiet.** A decoration that
spreads the public `LanguageService` and overrides a few members passes the rest through, and
some of the rest answer from the project's program for a directive file. So the remainder is two
explicit lists rather than one sentence.

**Go to definition on a built-in name opens its declaration.** Since compiler changes 0143 and
0201, `getDefinition` on an ambient name (`mix`, `vec3`, `u32`) answers a location in the file
whose uri the host passes as `ambientLibUri` of `TypeshadeLanguageServiceHost`.

- _The file._ The build writes `lib.typeshade.d.ts` beside the plugin from the bundled compiler's
  `AMBIENT_LIB_FILE_TEXT`. It writes a `tsconfig.json` beside it, with `noLib` and no type
  packages, so the server checks the opened file with no default library. The first line of the
  file, `// @ts-nocheck`, keeps it free of diagnostics where the `tsconfig.json` is absent.
- _The check._ The plugin reads the file when it builds its service. It passes `ambientLib` and
  `ambientLibUri` only if the text equals `AMBIENT_LIB_FILE_TEXT`. Otherwise it passes neither,
  logs the path, and a built-in name has no definition.
- _No second service._ The plugin builds its TypeShade service at the first request about a
  shader. tsserver gives the opened file a project of its own, and that project builds none.

tsserver tests hold go to definition on `mix`, the opened file with no diagnostic, and the hover of
`v.xy` and `u.tint.rgb`. Both extension suites press F12 on `vec4`.

_Passed through, because they are syntactic and a shader file is still TypeScript syntax:_
`getFormattingEditsForDocument`, `getFormattingEditsForRange`,
`getFormattingEditsAfterKeystroke`, `getIndentationAtPosition`, `getOutliningSpans`,
`getBraceMatchingAtPosition`, `isValidBraceCompletionAtPosition`, `getSmartSelectionRange`,
`getTodoComments`, `getSpanOfEnclosingComment`, `getNameOrDottedNameSpan`,
`getBreakpointStatementAtPosition`, `getLinkedEditingRangeAtPosition`,
`getEncodedSyntacticClassifications`, the comment toggles, and `getProgram`.

_Answered with nothing for a directive file, because the project's program would answer from the
wrong program:_ `getRegionSemanticDiagnostics`, `getDocumentHighlights`,
`getApplicableRefactors`, `getEditsForRefactor`, `prepareCallHierarchy`,
`provideCallHierarchyIncomingCalls`, `provideCallHierarchyOutgoingCalls`, `organizeImports`,
`getFileReferences`, `getPasteEdits`, `getSupportedCodeFixes`,
`getDocCommentTemplateAtPosition`, `getJsxClosingTagAtPosition`, `mapCode`. Each is a place a
wrong answer is worse than none, and each becomes a real row when the service grows a method for
it.

_Still forwarding, because they are project-wide:_ `getNavigateToItems` and
`getEditsForFileRename`. The rule that decides the two lists above is that a method names one
file, so the plugin can ask whether that file carries the directive and answer for it from the
right program; the TypeShade service answers per document and has no workspace-wide method at
all. These two name no file: the first takes a search string, the second an old path and a new
one, and both are expected to answer across every file in the project. Filtering them would mean
either dropping the whole answer, which breaks workspace symbol search and file rename for the
plain TypeScript the project is mostly made of, or splitting it per file, which needs a
workspace-wide answer from the service to splice back in. The cost of forwarding is named
exactly: a workspace symbol search lists a shader's symbols as the project's program sees them,
which for a `.shade.ts` file means TypeScript's reading of it, and renaming a file rewrites
import specifiers inside shaders using TypeScript's module resolution rather than the service's
`.shade.js` rewriting (§1.7). Both are cosmetic wrong answers in a list the user is scanning,
not a wrong diagnostic or a wrong edit written into a shader, which is the line §3 draws. This
becomes a real row the day the service answers workspace-wide.

`getRegionSemanticDiagnostics` deserves its own sentence because it is invisible from the types.
tsserver calls it at `typescript.js:190872`, guarded by `shouldDoRegionCheck`, whose threshold is
`regionDiagLineCountThreshold = 500` (line 189923), and it is **not declared in
`typescript.d.ts`**. So a plugin that only overrides declared members leaks TypeScript's own
errors back into any shader of 500 lines or more, and only into those, which is the worst
possible size for a bug to appear at. The plugin overrides it through one cast, with the cast's
reason in a comment, and §6 carries a 500-line fixture.

The service's methods already take a uri and a zero-based position and return data
(`src/language-service/service.ts`), and its internal per-feature functions already take a
`ts.LanguageService` and a `ts.SourceFile`, which is the shape a decoration wants. Those
internal functions are not exported from the `./language-service` subpath
(`src/language-service/index.ts` exports the factory, the types, the docs tables, `SHADE_DTS`,
`AMBIENT_LIB_FILE_TEXT` and the position helpers), and they do not need to be: the plugin talks to the factory's
instance, never to the compiler's private walk. **The subpath as it stands is sufficient for
every row above.** No compiler change is required for PR 2.

Seven conversions carry all the risk, and each is a decision.

**Diagnostic codes collide with TypeScript's own, across the whole sequential range.**
TypeShade's codes run from `TS8001` (`MISSING_DIRECTIVE`) to `TS8038` (`F64_ENTRY_IO`) with 8011
and 8012 retired, then `TS8041` (`TEXTURE_ARGUMENT`), `TS8050` to `TS8052`, `TS8068` (`RESERVED_NAME`)
to `TS8075` (`UNASSIGNED_READ`), `TS8077`, `TS8079` and `TS8099` (`UNSUPPORTED`), with `TS8053`
and `TS8078` retired since (changes 0134 and 0131), all in `src/compiler/ts/codes.ts`, and
`src/compiler/ts/code-gaps.ts` explains each gap:
codes were handed out in blocks while several branches worked at once, and an unspent number is
never reused. TypeScript's own family occupies 8001 to 8039, verified by extracting every
`diag(...)` code from `typescript/lib/typescript.js`: 2063 distinct codes, maximum 95195. So the
overlap covers the whole sequential range, only TS8041, TS8050 to TS8052, TS8068 to TS8075,
TS8077, TS8079 and TS8099 fall outside it, and it starts at the first code: TypeScript's 8001 is "You cannot rename elements that are defined in the standard
TypeScript library", which is a rename diagnostic, and this document maps `findRenameLocations`
and `getRenameInfo`. A `ts.Diagnostic.code` is a number, so something has to give.

**Decision: the numeric part, with `source: 'typeshade'`.** TS8003 reports as
`typeshade(8003)`, the spelling the compiler's own documentation uses, and the source field is
what tells the two apart. The collision is then only dangerous through code-keyed behavior,
which is why `getCodeFixesAtPosition` and `getCombinedCodeFix` answer nothing for a directive
file: VS Code asks for fixes by error code, and a fix TypeScript registered for its own 8003
must never be offered for TypeShade's. The range grew from TS8030 to the list above between
`a2240e0` and `ef049e4`, which is why it is written as "TS8001 upward" in the code and
re-checked when the pin moves (§2).

**Severity maps to category.** `'error' | 'warning' | 'information' | 'hint'` to
`ts.DiagnosticCategory.Error | Warning | Message | Suggestion`.

**Syntactic diagnostics are passed through, and deduplicated out of the semantic list.** The
TypeShade service's `getDiagnostics` includes the TypeShade program's own TypeScript syntactic
diagnostics (`getTypeScriptDiagnostics` in `src/language-service/diagnostics.ts` concatenates
`getSyntacticDiagnostics` and `getSemanticDiagnostics`), so returning that list from the
semantic method while also passing the syntactic method through would underline a missing brace
twice. The plugin therefore drops from its semantic answer any diagnostic with
`source: 'typescript'` that the pass-through syntactic answer already carries at the same start
and length. Passing the syntactic pass through is safe because a parse error does not depend on
the library or the ambient declarations, and because the grammar errors that look syntactic are
not: the probe measured TS1206 arriving in `semanticDiag` with `syntaxDiag` empty
(`docs/measurements/tsserver-plugin-load/`).

**Suggestion diagnostics are replaced with nothing.** The suggestion pass answers "how would
this be better JavaScript" (convert to async, unnecessary await, unused label), and a shader file
is not JavaScript. The one member of that family a shader author would want, an unused local,
belongs in the compiler's diagnostics where it can be right about GPU semantics. That is §8
item 6.

**Completion kinds are lossy in one direction.** `TypeshadeCompletionKind` has `attribute`,
`builtin` and `resource`, which `ts.ScriptElementKind` has no spelling for. The mapping is
`keyword` to `keyword`, `type` and `struct` to `interfaceElement`, `function` to
`functionElement`, `variable` and `resource` to `variableElement`, `field` to
`memberVariableElement`, `attribute` and `builtin` to `keyword`, `snippet` to `string` with
`isSnippet`. The item's own
`detail` carries the true kind, so nothing is lost from what the user reads; only the icon is
approximate.

**Semantic classifications are lossy in the same way, and worse.** The plugin can only speak
the 2020 classifier legend, whose twelve token types are class, enum, interface, namespace,
typeParameter, type, parameter, variable, enumMember, property, function and member
(`typescript.js:148594`), encoded as `(type + 1) << typeOffset | modifiers` with `typeOffset`
8 and `modifierMask` 255 (line 148590). `TypeshadeSemanticTokenType` has thirteen members
(`src/language-service/types.ts`), so seven have no counterpart: `decorator`, `builtin`,
`resource`, `operator`, `number`, `string` and `keyword`. The modifier legend is narrower
still: TypeScript's is declaration, static, async, readonly, defaultLibrary and local, so
TypeShade's `entry` and `gpu` have nowhere to go either, while `declaration`, `readonly` and
`defaultLibrary` map across. The legend belongs to VS Code's built-in TypeScript extension, so
an extension cannot widen it.

**Decision: map what maps (`type` and `struct` to type, `function` to function, `parameter` to
parameter, `variable` to variable, `property` to property), map `decorator` to function and
`resource` to variable, drop the other five rather than mislabel them, and leave the richer
token set to §8 item 2.** A dropped token is not an unpainted token: TextMate still colors it.

**Why `decorator` and `resource` are mapped (2026-12-22).** The first form of this decision
dropped them too. A dropped token takes the color of the TextMate grammar, and the grammar reads
syntax, so one name got two colors:

| Name in a shader                       | Dropped: the grammar's color (Dark+) | Mapped             |
| -------------------------------------- | ------------------------------------ | ------------------ |
| `@fragment`, `@vertex`                 | a variable's                         | function           |
| `@compute([8, 8, 1])`                  | a function's                         | function           |
| `cam` in `declare const cam: uniform…` | a constant's                         | variable, readonly |
| `cam` in `cam.pos`                     | a variable's                         | variable, readonly |

Neither mapping is a mislabel. TypeScript's own classifier gives a decorator's name the type of
its symbol, a function, and gives a `declare const` the type variable with the modifier readonly.
The five types that stay dropped are literals, keywords and operators, and the legend has no type
that says what they are. This was measured with VS Code's TypeScript grammar and the Dark+ theme
through shiki, over the shader files of the compiler's `examples/` at `62178aa`; the electron
suite reads the tokens in a real VS Code (§6).

Two differences remain, and plain TypeScript has both. The grammar gives `this`, `true` and
`null` another color in a type than in a value. TypeScript's classifier gives no token inside an
import clause, so an imported name keeps the grammar's color there.

One implementation note, because it is invisible from the
types: `ts.classifier.v2020` exists only at runtime (`typescript.js:152086`) and
`typescript.d.ts` declares no `classifier` namespace, so the plugin hard-codes the twelve
indices and the two encoding constants rather than importing them, with this paragraph's line
numbers as the comment.

**Hover is Markdown on one side and display parts on the other.** `TypeshadeHover.contents` is
one Markdown string (`src/language-service/types.ts`), while `ts.QuickInfo` wants
`displayParts` and `documentation` as `SymbolDisplayPart[]`, and VS Code renders the display
parts inside a TypeScript code fence, so Markdown put there renders as code rather than as
prose. **Decision: the first fenced code block of `contents` becomes `displayParts` with its
fence stripped, and everything after it becomes `documentation`; a hover with no fenced block
puts all of it in `documentation` and leaves `displayParts` empty.** That is what makes the
compiler's type signature read as a signature and its prose read as prose. §6 pins it with an
assertion on a hover whose text has both halves.

### 3.1 On VS Code for the Web

**Decision (2026-09-29): the web build is the plugin and nothing else.** Change 0201 adds one thing
to it, the read-only file that go to definition opens (below). The plugin is the part of
this extension that is not extension code, so it is the part that can run in the tsserver web
worker with no Node in it. The preview, the Canvas, Run Entry on CPU and the Playground commands
stay on the desktop, and on the web each of them is a command that says so. The Command Palette
shows seven of them only in a shader (`typeshade.isShader`), which only the desktop entry sets, so
on the web the palette lists "Open Playground Link" alone and the rest are reached by a key binding
(`docs/measurements/vscode-dev-live/`, finding 3). The probe that
established the route is `docs/measurements/web-plugin-load/`, and `docs/playground-bridge.md` §4
has the part of the story that is about the Playground.

What runs where, with what backs each row:

| Feature                                                             | On the web                                                                     | What backs it                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TypeShade diagnostics, and TypeScript's false errors gone           | yes                                                                            | The web suite (`test-web/suite.ts`) on VS Code 1.139.1 and 1.110.0, cross-origin isolated: TS2322 arrives on a plain file, nothing on a clean shader, and TS8004 with source `typeshade` on a broken one (7 of 7 cases)                                    |
| Hover                                                               | yes                                                                            | The same suite: hover on `vec4` answers from the compiler where bare TypeScript says `any`                                                                                                                                                                 |
| An import between two shader files                                  | yes                                                                            | The same suite: TS8003 arrives across `./lib.shade.js`, and neither TS8072 nor TS2307 does. Measured in the isolated semantic server, which was the open question after the probe                                                                          |
| Definition                                                          | yes, a built-in name too, from the file the extension serves (below)           | `build-web.test.ts` compares the web bundle's definitions with the desktop bundle's, and lands `vec4` in the served file. The web suite presses F12 on `vec4` in VS Code 1.139.1                                                                           |
| Completion, signature help, references, rename, tree, token colours | the same decorated methods; **not measured in a browser**                      | Nothing asserts them on the web                                                                                                                                                                                                                            |
| Preview (WGSL, GLSL, Reflection), Canvas, Run Entry, Copy Output    | no: a message says they need the desktop version                               | `extension.web.ts` registers a stub for every command the manifest contributes                                                                                                                                                                             |
| Open in Playground, Open Playground Link, the `vscode://` handler   | no, same message                                                               | `docs/playground-bridge.md` §4, "Why the Playground commands stay on the desktop"                                                                                                                                                                          |
| `typeshade.diagnostics.replace` and the other settings              | not read: the web entry sends the plugin no configuration and reads no setting | `extension.web.ts`. On the desktop the plugin has no handler for the configuration `extension.ts` sends either (no `onConfigurationChanged` in `packages/tsserver-plugin/src`), which is a separate issue and not promised on either platform (§8 item 12) |

**Two conditions, and what happens without them.** The page must be cross-origin isolated, and the
VS Code for the Web must be 1.110.0 or newer.

- _Isolation._ Without it the web TypeScript server runs only its syntax half: the plugin loads
  once, in that server, `getSemanticDiagnostics` is never called, and neither TypeScript nor
  TypeShade reports a semantic error (measured in the probe with `--coi` off: TS8004 and TS2322
  both absent, hover still answered). vscode.dev is isolated: §7's manual check on the installed
  0.2.0 (`docs/measurements/vscode-dev-live/`, 2026-09-29) read `crossOriginIsolated` true in the
  page, the extension host frame and worker and both TypeScript servers, with
  `cross-origin-opener-policy: same-origin` and `cross-origin-embedder-policy: require-corp` on the
  page, and the TypeShade diagnostics arrived. github.dev and insiders.vscode.dev were reported
  isolated in the planning notes of this change and not measured since. A self-hosted VS Code for
  the Web, an embedder, Firefox and Safari were not measured.
- _Version._ 1.110.0 is the oldest build measured to load the plugin (web suite, 7 of 7). 1.109.0
  and 1.90.0 were run in the planning runs and did not request the plugin file, so TypeScript's
  false errors stay there. Those runs are not committed; the suite skips the plugin cases on
  1.109.0 because it assumes the plugin does not load, and it does not assert that. 1.95 to 1.108
  were judged from the sources and never run.

`engines.vscode` is `^1.94.0` (§8 item 10), so a VS Code for the Web older than 1.110 can install
the extension. The stub's activation warning is the only safeguard there: it shows once, and says
which of the two conditions failed. The version case is worded so that it never suggests isolation
would help, and the version is checked first (`describeEnvironment`, `web-support.ts`). The
isolation warning names no host as isolated, since a host can change its headers and the
warning only shows where the page is not; it names the two headers a self-hosted page needs.

**The ambient library on the web (change 0201, `docs/measurements/web-f12/`).** The web TypeScript
server has no disk, and VS Code opens a location only through a file system provider.

- `extension.web.ts` registers a read-only provider for the scheme `typeshade-ambient`
  (`ambient-files.ts`). It serves `lib.typeshade.d.ts` and its `tsconfig.json` from the package, so
  no bundle carries the text.
- The web plugin names `/typeshade-ambient/ts-nul-authority/lib.typeshade.d.ts`, which VS Code's
  TypeScript extension maps to that file.
- The plugin names it only where `serverHost.readFile` answers this build's text there. A page that
  is not cross-origin isolated answers nothing, and a built-in name then has no definition.
- The manifest's `onFileSystem:typeshade-ambient` activates the extension before the first read.
- The opened file shows no diagnostic. VS Code reports none for a scheme that is not a workspace
  scheme (measured), and the file's first line turns the checks off too.

**Why a stub entry at all.** The plugin does not need one to run, and VS Code does not treat an
extension as a web extension without a `browser` entry, so the contribution would never be read
(the probe's variant table). So `packages/vscode-typeshade/package.json` has
`"browser": "./dist/web/extension.js"` beside `main`, and that file is a 6 KB entry
(`extension.web.ts`, `web-support.ts`, `ambient-files.ts`). Every command the manifest contributes is registered from
`context.extension.packageJSON` at run time, not from a second list: a command that is contributed
and not registered fails with "command not found", and the editor title menu and a key binding
reach it even where the palette would hide it. Hiding the commands from the palette on the web
was not done. The stub is CommonJS, because the web extension host runs the file with
`new Function('module', 'exports', 'require', text)` and refuses ES modules for extensions
(read from the host's sources in planning; the stub is tested by running it that way, in a `vm`
realm with none of `process`, `Buffer`, `require` or `module`). `eslint.config.mjs` refuses a
Node import in the three web files, because `tsc` here has Node's types and would not.

**The plugin package.** The staged plugin package has `main: ./index.js` in a desktop package and
`browser: ./index.web.js` in the web package (§7), and the web host reads only `browser` (the
probe's `esm-nobrowser` variant did not load). `vsce` checks that the extension's `browser` file
exists and never opens the plugin's `package.json`, so `scripts/package-extension.mjs` does, before
it calls `vsce`: a `main` or `browser` that is not a `./` path to a non-empty file in the stage
throws, and no `.vsix` is written.

**The compiler on the web.** The package carries `tsc.wasm.gz` beside `index.web.js`: 13.6 MB, and
54 MB unpacked. It is packed because the CDN that serves an installed extension was seen to send
another extension's `.wasm` uncompressed. `web-compiler.ts` fetches it, unpacks it and hands it to
the compiler's `initCompiler()`. The first bytes decide whether it is still packed, so a server that
declares the encoding, which makes the browser unpack it, works too.

- _When it starts._ At the first request about a shader. A window with no shader downloads nothing.
- _Where it starts._ In the semantic server. A syntax server beside it, in a worker of its own, does
  not start a second one. A syntax server that is the only server does, so hover still answers: on a
  page that is not isolated, or with `typescript.tsserver.useSyntaxServer: "always"` or
  `typescript.tsserver.web.projectWideIntellisense.enabled: false`. It learns that it is alone from
  the extension's `configurePlugin` call, which VS Code gives to the semantic server when there is
  one.
- _While it starts._ A shader has no TypeShade answers and no false ones: the plugin returns nothing,
  and never the compiler's TS8081, which tells the author of a web page to call `initCompiler()`.
  When the compiler runs, the plugin asks the editor to check again (`Project.refreshDiagnostics`).
- _When it does not start._ A failed download is tried twice more. Then the plugin writes the reason
  to the tsserver log, and a shader reports one TS8081 that names the file and the reason, since a
  shader that nothing checked must not look right. A compiler that stops later is started again at
  once, three times at most, and then reported the same way.
- _The outline._ VS Code always asks the syntax server for it, so on an isolated page it is
  TypeScript's own outline of the file. A second compiler there would keep the compiler's outline,
  which appeared at the first edit before. Measured on 2026-12-22: about 105 MB more in the page and
  a second start of 1.1 to 1.3 s (#79).

The bundle also carries the JavaScript of TypeScript 7.1 and receives the server's TypeScript in
`modules.typescript` (6.0.3 in VS Code 1.139.1). The server's instance reads every tsserver node.
`process.browser` is defined `true` in the web bundle because a bundled classic TypeScript once took
its Node path without it; `build-web.test.ts` runs the bundle with a `process.nextTick` and a
`require` present.

**A `.js` file, minified, in one piece.** The file is `.js` because a browser ignores a package's
`type`, and the probe loaded ES module syntax from `dist/plugin.js` with no `type` field; the
planning notes had confirmed the extension CDN's `application/javascript` for `.js` only. Whether the
installed package's plugin file is served with that type is not measured until it is published
(§7). One file rather than several, and minified with no `keepNames`: it is 2.6
MiB. Function names in a log stack are lost, and the one reader of stack frames in the compiler
(`loc.ts`) runs only while tracing is on. The web worker fetches the file on every start,
once per server, so two fetches in an isolated page; how much a real network makes that cost is
not measured (the local import and evaluation took 350 to 390 ms in the planning runs).

**The plugin is created twice.** Once in the `partialSemantic` syntax server and once in the
semantic server, each in its own worker (the probe's log). The plugin decorates in both, and on an
isolated page the one in the syntax server has no compiler (above).

## 4. The extension surface

The extension is the shell. Its job is to turn the plugin on, and then to own the three things
tsserver has no protocol for: showing generated shader code, running an entry, and debugging
one.

**Activating the plugin.** `contributes.typescriptServerPlugins` with
`{ "name": "@typeshade/tsserver-plugin", "enableForWorkspaceTypeScriptVersions": true }`. The
second flag matters: without it the plugin loads only under VS Code's bundled TypeScript, and a
repository that pins its own `typescript` (which every repository with a `.shade.ts` file in it
does) would silently get nothing.

**The web entry.** The manifest also has `"browser": "./dist/web/extension.js"` beside `main`. It
is what makes VS Code treat the extension as a web extension, and it is a stub whose commands say
they need the desktop (§3.1). The desktop never reads it: the electron suite passes with the
field present, from the development path and from the staged package (§6). It changes the
package's declared `ExtensionKind` from `workspace` to `workspace,web`, which `vsce` infers from
`main` plus `browser`; what that does to an SSH or WSL remote window was not measured.

**Activation events.** `onLanguage:typescript`, `onUri`, and `onFileSystem:typeshade-ambient`, which
only the web entry serves (§3.1). A `"use typeshade"` file is a
TypeScript file, so that is the event that fires for it, and contributed commands activate
implicitly from VS Code 1.74 onward. A uri handler does not, and the site's Open in VS Code
reaches the extension through one (`docs/playground-bridge.md` §2.2), in a window that may have
no TypeScript file open yet. The manifest's floor is higher than that anyway,
`engines.vscode: ^1.94.0`, chosen so the extension can rely on implicit activation, on the
stable `DebugAdapterInlineImplementation` API §5 uses, and on a TypeScript extension recent
enough to pass an extension directory as a plugin probe location without caveats. Lowering it
would buy users on releases from 2022, at the cost of guarding three APIs; §8 item 10 keeps the
question open with that answer. No `workspaceContains:**/*.shade.ts`: it would fire the
extension in projects that have shaders but no open shader, for no benefit.

**A workspace with no `tsconfig.json` still works**, which is worth stating because it is how
most people first open a `.shade.ts` file. tsserver puts such a file in an inferred project, and
`InferredProject`'s constructor calls `enableGlobalPlugins` (`typescript.js:184978`), so a
plugin passed through `--globalPlugins`, which is how `contributes.typescriptServerPlugins`
arrives, is enabled there too. §6 carries a fixture with no `tsconfig.json` for exactly this.

**The preview panel.** One `WebviewPanel`, opened beside the editor, with five tabs: WGSL, GLSL
vertex, GLSL fragment, reflection, and Canvas. Diagnostics are not a tab: they belong to the
Problems view, and a second copy of them in a panel is a second place to be stale. The panel
follows the active editor, updates on edit behind a debounce (default 300 ms), and shows the
previous output greyed out while the current text has an error, because a blank panel while you
are mid-edit is worse than a stale one that says it is stale.

**The Canvas tab draws the active shader** (`docs/playground-bridge.md` §3), and it is the one
tab that is not text, so it is built differently. The webview gets no compiler: the extension
host compiles the active file's workspace with the compiler it already holds (`canvas.ts`),
packs each file into the manifest the compiler's program runtime loads (`packModule`), works
out what every binding of each program gets (`canvas-plan.ts`), and posts the result. The
webview runs a second, browser-side bundle (`dist/webview/canvas.js`, 430 KB, built from
`src/webview/canvas.ts`) that carries `typeshade/runtime` and none of the compiler. It loads the
manifests, records one render pass per file each frame and puts the last into the canvas. The
panel writes the Canvas document once, on the switch to the tab, and then only messages it, since
it holds a GPU device, an animation loop and the pointer, which a document rewritten on every
keystroke would throw away; a text tab is rewritten as before. The content security policy is
the text tabs' (`default-src 'none'` and the nonce), because the bundle is admitted by the same
nonce as an inline script, and `localResourceRoots` is the one directory the bundle sits in.

What it draws is the Playground's drawing. A file that declares no `@vertex` entry is compiled
behind the site's fullscreen triangle, which is how the Playground reads a fragment program
alone. With a `typeshade.json` at the root of the file's workspace folder that names the active
file, as its main file or one of its passes, it draws the passes in order and then the main
file; otherwise the active file alone. The passes follow compiler change 0026: each is a program
of its own, drawn into a texture the size of the canvas in `rgba16float`, and a `texture_2d<f32>`
named like a pass reads that pass's output, this frame's when the pass is drawn earlier, the
frame before's when it is the reader itself or is drawn later, zeroes on the first frame. The
uniform fields `time` (`f32` seconds), `resolution` (`vec2` pixels), `mouse` (`vec2`, 0 to 1
from the bottom left), `frame` (`u32`) and `timeDelta` (`f32`) are filled as the site's
live-shader contract fills them, and only when the uniform struct declares them at those
types; every other field is zero. A `texture_2d<f32>` that is no pass gets the site's checker,
and a sampler is linear and clamped. A binding the Canvas cannot fill (a storage buffer, a
comparison sampler, a texture of another kind) is refused with a sentence that names it, and so
is a program without exactly one `@vertex` and one `@fragment` entry or with more than one
colour output; a file that does not compile keeps the last graph on screen with a banner that
says why, as the text tabs do.

The runtime is WebGPU only. Where the webview has no `navigator.gpu`, or no adapter, the tab
says so in one sentence and draws nothing, and every entry point of the script ends in a report
rather than a throw. What a real VS Code does is measured, not assumed (`docs/playground-bridge.md`
§7 has the numbers): the webview has `navigator.gpu` and, under `--disable-gpu`, no adapter, so
CI's electron run sees the sentence; with a software adapter it draws.

**Where the panel's text comes from is a real decision.** `getCompiledOutput` lives in the
`TypeshadeLanguageService`, and the plugin's instance of that service lives inside the tsserver
process. VS Code gives an extension no supported request channel to a tsserver plugin: the
built-in TypeScript extension's exported API carries `configurePlugin(pluginId, config)`, which
is one-way, and the `typescript.tsserverRequest` command that some extensions use for this is
not part of its API surface. **Decision: the extension runs its own `TypeshadeLanguageService`,
in the extension host, holding only the documents the panel is showing.** The two services are
pure functions of the text they hold, so two of them cannot disagree, only duplicate work. The
alternative, an unsupported command, would put the panel's correctness on an API that can be
removed in a VS Code patch release.

A shader that imports another is compiled with it (compiler proposal 0022), so the extension's
service reads the file an import names by the plugin's rule (§1.7): an open editor's text first,
else the file on disk, and only when it carries the directive. The reflection tab, the entry list
and Run Entry compile the document with the same reader, so a shader that imports its helpers
reflects and runs with them.

What it costs is mostly fixed rather than mostly per-document, measured with the same harness
as §1.3 (`SHADE_LIMIT=1`): requiring the bundled service 243.3 to 294.3 ms and 45 MB, then
building a one-document program and compiling it 109 to 164.3 ms and 7.3 MB, for **52.3 MB
retained** against 54.8 MB for the six-document case, at `7f0b482`. So the panel's marginal cost per file is
small and its fixed cost is what matters, and §7 has to count it twice: the plugin's copy in
tsserver and the extension's copy in the extension host, roughly **107 MB across the two
processes** on top of what each already holds. About 15.5 MB of each copy is the bundled
`typescript` that §1.3 explains and §8 item 11 asks about.

**Commands.**

| Command                        | Title                           | What it does                                                                                                                  |
| ------------------------------ | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `typeshade.showWgsl`           | TypeShade: Show WGSL            | Opens the panel on the WGSL tab for the active file                                                                           |
| `typeshade.showGlsl`           | TypeShade: Show GLSL            | Opens the panel on the GLSL vertex tab                                                                                        |
| `typeshade.showReflection`     | TypeShade: Show Reflection      | Opens the panel on the reflection tab (`reflect(module)`, exported from the compiler's root barrel)                           |
| `typeshade.showCanvas`         | TypeShade: Show Canvas          | Opens the panel on the Canvas tab, which draws the active file's workspace with the compiler's program runtime                |
| `typeshade.runEntry`           | TypeShade: Run Entry on CPU     | Picks an entry from the file's document symbols, asks for the invocation, runs it on the CPU oracle, shows the returned value |
| `typeshade.copyOutput`         | TypeShade: Copy Output          | Copies the active tab's text                                                                                                  |
| `typeshade.openInPlayground`   | TypeShade: Open in Playground   | Opens the active shader's workspace in the site's Playground, as a link (`docs/playground-bridge.md` §2.3)                    |
| `typeshade.openPlaygroundLink` | TypeShade: Open Playground Link | Writes the workspace a Playground link carries to a folder and opens it (§2.2)                                                |

Every command but Open Playground Link is enabled only when the active editor's file carries
the directive, expressed as a `when` clause over a context key the extension sets from its own
service. Open Playground Link opens a new folder, so it is for a window with no shader in it yet.

**Status bar.** One item, shown only for a directive file, reading `TypeShade` plus the entry
count, with the compiled-output panel as its command. It is also where a plugin that failed to
load becomes visible: if the extension's own service parses the file as a shader and the
Problems view still shows `ts` diagnostics on it, the plugin did not load, and the item says so
rather than leaving the user to guess.

**Settings.**

| Setting                         | Default | Meaning                                                              |
| ------------------------------- | ------- | -------------------------------------------------------------------- |
| `typeshade.preview.autoUpdate`  | `true`  | Recompile the panel on edit                                          |
| `typeshade.preview.debounceMs`  | `300`   | How long after the last keystroke                                    |
| `typeshade.diagnostics.replace` | `true`  | The plugin's replacement of TypeScript's answers, as an escape hatch |
| `typeshade.debug.precision`     | `f32`   | The stepping engine's arithmetic (§5)                                |
| `typeshade.trace.server`        | `off`   | Plugin request logging, into the TypeScript server log               |

`typeshade.diagnostics.replace` reaches the plugin through `configurePlugin`, which is what that
one-way channel is for.

**What stays out, and why.**

- **A TextMate grammar.** The file is TypeScript and already has one. The site's
  `typeshade-syntax.mjs` exists for a web editor with no TypeScript grammar at all.
- **A separate language id for `.shade.ts`.** It would replace TypeScript's grammar, rename,
  and every other extension that works on TypeScript, to gain an icon.
- **A file icon.** VS Code only lets icon themes decide file icons, and shipping an icon theme
  to decorate one glob would override the user's chosen theme.
- **Formatting.** TypeScript's formatter already formats these files correctly, and the plugin
  passes the formatting methods through.
- **A WGSL or GLSL language server for the output panel.** The panel is read-only.
- **A renderer of the extension's own.** The Canvas tab draws, but only through the compiler's
  program runtime, `typeshade/runtime` (change 0025), which requests its own device, binds by
  the names the source declares and packs plain values by the manifest's layouts, so the
  extension keeps no copy of the bindings and no second copy of the site's 2,160-line
  `shader-runtime.ts`. What the runtime does not do stays out of the tab: no WebGL2 or CPU tier
  (version 1 of the runtime is WebGPU only, and a webview without an adapter draws nothing),
  no controls for the shader's own uniform fields (they are zero), no dropped picture on a
  texture (the checker is the only source, and `typeshade.json` carries no bindings),
  and no scene, camera or material, which the runtime does not have either.

## 5. The debugger

Designed here, implemented in PR 4, now that PR #35 and PR #41 have merged. Its engine is the
compiler's, on the `./debug` subpath (`src/debug.ts`), and its design is `docs/debugging.md`,
whose §5 decision 8 puts the adapter in this repository and decision 7 puts the engine on that
subpath. The adapter holds no TypeShade semantics: per that document's §2.3, its size is a
measure of drift.

**What the engine offers**, from those two pull requests. PR #35 has
`startDebugSession(module, entry, args, opts)`, returning a `DebugSession` with `stepOver`,
`stepIn`, `stepOut`, `continue` and `setBreakpoints`, plus `pause`, `done`, `result`,
`discarded`, `stubbedIntrinsics` and `precision`. A `DebugPause` carries a reason (`entry`,
`step`, `breakpoint`), the statement's `SourceSpan`, the `stmt`, the frames innermost first,
and the run's bindings as their own map. A `DebugStackFrame` carries the function name, the
function's span, the call's span, the current statement's span, and the frame's locals as a
name-to-value map. A `DebugBreakpoint` is a zero-based line plus an optional file.

PR #41 adds the layer this adapter actually talks to, and it removes work this document
previously assigned to PR 4: `startDebugSessionFromConfig(module, config)`, described in its own
source as "the one call an adapter makes"; `DebugLaunchConfig` and the frozen
`DEBUG_LAUNCH_SCHEMA`, written "for an extension to contribute verbatim"; `resolveInvocation`
and `resolveBindings`, which turn an invocation keyed by WGSL builtin id into the positional
arguments the engine takes; `DebugConfigError`, which collects every fault in a configuration
as sentences before anything runs; and `formatCpuValue` with `createValueFormatter` for
rendering a value in the type the author wrote. The adapter uses all of them rather than
re-implementing any, which is the layering rule this section opened with.

**The adapter, request by request.**

| DAP request                             | Implementation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `initialize`                            | Declares `supportsConfigurationDoneRequest`, `supportsEvaluateForHovers`, `supportsSetVariable: false`, and, importantly, reads the client's `linesStartAt1` and `columnsStartAt1`                                                                                                                                                                                                                                                                                                                                                                                                 |
| `launch`                                | Reads the program text, compiles it with the compiler's `compile()` and a `readDocument` that reads each shader file it imports (compiler proposal 0022), then hands the module and the launch configuration to `startDebugSessionFromConfig`. A `DebugConfigError` becomes one `output` event per sentence and a failed launch response, because a configuration is wrong in several ways at once                                                                                                                                                                                 |
| `setBreakpoints`                        | Converts the client's lines to zero-based and calls `setBreakpoints`, each breakpoint carrying the request's source path as its `file`, since the module holds the statements of every file the program imports; a breakpoint is `verified` when the module has a statement whose span starts on that line, which is the engine's own resolution rule                                                                                                                                                                                                                              |
| `configurationDone`                     | Either stays on the entry statement (`stopOnEntry`) or calls `continue`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `threads`                               | One thread, id 1, named after the entry and its stage                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `stackTrace`                            | `pause.frames`, mapped one for one, spans converted back to the client's base. `DebugStackFrame.span` is `SourceSpan \| undefined`, and it is undefined for a statement the compiler synthesised (a `while` loop's counter), so a frame with no span reports the function's own `fnSpan` and, failing that, line 0 with a name saying the statement is compiler-generated: a frame that cannot be placed is still a frame                                                                                                                                                          |
| `scopes`                                | Three per frame: Locals (the frame's own locals), Parameters (the entry's parameters, from the outermost frame), Bindings (`pause.bindings`)                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `variables`                             | `createValueFormatter` once per session and `formatCpuValue` per value, so a vector, a column-major matrix, a struct and an array read as the author wrote them, in the compiler's own rendering rather than the adapter's. A value that came from `stubbedIntrinsics` is labelled a stand-in rather than a number, which is `docs/debugging.md` §5 decision 4                                                                                                                                                                                                                     |
| `next`, `stepIn`, `stepOut`, `continue` | The four engine methods, then a `stopped` event with the new pause's reason                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `evaluate`                              | `docs/debugging.md` §4.5's synthesised snippet, which is the compiler's own work and not the adapter's. Until it lands, `evaluate` answers only a bare name that the frame has, and says so for anything else                                                                                                                                                                                                                                                                                                                                                                      |
| (no request) `terminated`, `exited`     | When a step or `continue` leaves `session.done` true, the adapter emits `output` with `session.result` (or "discarded" when `session.discarded`), then `terminated`. Without this row a finished invocation looks like a hung one: the engine simply stops handing back pauses                                                                                                                                                                                                                                                                                                     |
| (no request) `output` for `console`     | A `console.log` the program steps over becomes one `output` event of category `console`, its labels as written and its values through `formatCpuValue`, the event the session's `consoleSink` delivers at the step that runs the call (compiler proposals 0014 and 0018, surface §66). A `console.table` event is the same `output` event, its one value formatted as a `console.log` of it would be, with a matrix already split into its columns (proposal 0019). The adapter passes the sink as `startDebugSessionFromConfig`'s third argument, beside the launch configuration |
| `disconnect`, `terminate`               | Drops the session                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

**The launch configuration is contributed verbatim.** `contributes.debuggers[0].type` is
`typeshade`, and its `configurationAttributes.launch` is `DEBUG_LAUNCH_SCHEMA`, imported from
`typeshade/debug` and written into the manifest by the build rather than copied by hand. A
schema the extension retyped would drift from the engine that validates against it, and the
frozen export exists precisely so it cannot. `entry` is the only required field there; the
extension adds `program` to its own required list, since the engine is handed a compiled module
and only an adapter needs to know which file to compile. Since compiler change 0124 the schema
holds `maxSteps`, the compiler's statement budget: a positive integer that
`startDebugSessionFromConfig` checks with the rest of the configuration and hands to the engine
unchanged. A run that reaches it ends with the engine's own sentence, and a configuration that
omits it has no budget.

```jsonc
{
  "type": "typeshade",
  "request": "launch",
  "name": "fs at (100, 50)",
  "program": "${workspaceFolder}/src/hello.shade.ts",
  "entry": "fs",
  "stopOnEntry": true,
  "precision": "f32",
  "derivatives": "zero",
  "invocation": { "position": [100.5, 50.5, 0, 1], "inputs": { "uv": [0.5, 0.25] } },
  "bindings": { "camera": { "pos": [0, 0, 5] } },
}
```

`derivatives` is in that snippet deliberately, and the generated configuration the code lens
starts sets it too. `startDebugSessionFromConfig` passes `gpuStubs: config.derivatives ===
'zero'`, so a configuration that omits it leaves GPU stubs off, and the first step through a
fragment shader calling `fwidth` or `dpdx` throws instead of returning a marked stand-in. The
`stubbedIntrinsics` label in the `variables` row can only ever fire when this field is set,
which is what makes the field part of the contract rather than a nicety.

**The code lens.** "Debug this entry" over every `@vertex`, `@fragment` and `@compute` function,
built from `getDocumentSymbols`, whose entry symbols carry the stage in `detail` and the kind
`entry` (`src/language-service/types.ts`, `TypeshadeDocumentSymbol`). Clicking it starts a
session with a generated configuration rather than requiring a `launch.json`, which is the
difference between a debugger people try and one they do not.

**Where it runs, and how it is carried.** The session class is transport-neutral: it takes DAP
requests as objects and returns responses and events as objects, holding no stream of its own.
Two carriers wrap it. The extension registers it as an inline adapter
(`vscode.DebugAdapterInlineImplementation`) rather than spawning a process, because there is
nothing to isolate (the engine is a synchronous interpreter over one invocation) and a process
would add a protocol hop and a second copy of the compiler bundle. Beside it, a small
`bin/typeshade-dap.js` pumps the same class over stdin and stdout, which is what the protocol
test of §6 drives and what any other DAP client (Neovim's `nvim-dap`, an IntelliJ run
configuration) would use. Neither carrier holds logic, which is the same rule §5 opened with.

## 6. Testing

**The plugin is tested against a real tsserver.** Not against a hand-built
`ts.LanguageService`: the part most likely to break is the loading and decoration contract, and
only the real server exercises it. The harness spawns
`node_modules/typescript/lib/tsserver.js` with `--globalPlugins @typeshade/tsserver-plugin
--pluginProbeLocations <repo root>` and drives the protocol over stdio, newline-delimited JSON
in and `Content-Length`-framed JSON out. `docs/measurements/tsserver-plugin-load/` already
proves that works here: the plugin loads, `create` runs, and `open`, `geterr` and `quickinfo`
answer. `--allowLocalPluginLoads` turned out not to be needed, and both runs are identical.
The scoped name resolves too, which was worth checking rather than assuming, since a scope puts
a path separator inside what looks like a module name: the probe was re-run after the rename
and tsserver reported "Loading @typeshade/tsserver-plugin from <probe location> (resolved to
<probe location>/node_modules)", with the same events as before.

The fixture project holds a directive file, a non-directive file, a directive file with real
TypeShade errors, a pair of directive files where one imports the other, a host file that
imports a shader, a directive file of 500 lines or more, a directive file whose functions write the
caller's object (the compiler's change 0142) and one that reads a local before it
is assigned (0043), and a second workspace with no `tsconfig.json` at all.

One assertion this table first carried has been corrected by writing it: "no diagnostic on a
directive file carries `ts` as its source" is false, and should be. The service's own answer is
a MERGED list (`src/language-service/diagnostics.ts` puts the front end's diagnostics together
with the TypeScript ones its own program reports, after filtering), so a TypeScript error the
front end does not also report reaches the editor as TypeScript's: a broken paren is
TypeScript's TS1005. Where the two report one mistake, the merge keeps one diagnostic, the
compiler's, which names the fix (the compiler's Rule 12.4, since typeshade/typeshade#210): a
shader calling a function that does not exist reports TypeShade's TS8004 alone, where it used
to report TypeScript's TS2304 beside it. Replacement means the false positives are gone, not
that TypeScript is silenced, and the assertion says that as a contrast between a server with
the plugin and one without.

The last two files are fixtures for specific holes: the 500-line file is the
only size at which `getRegionSemanticDiagnostics` fires (§3), and the config-less workspace is
the inferred-project path most people meet first (§4). The assertions:

| Assertion                                                                                                                                                                                       | Why it is the one worth making                                                                                                                              |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| On a clean directive file, zero diagnostics                                                                                                                                                     | The six examples measured 58 false errors without the plugin                                                                                                |
| On a clean directive file, an unhelped server reports the false-positive classes and this one reports none                                                                                      | Replacement, not merging, stated as the contrast it is                                                                                                      |
| On a directive file with a type error, the expected `TS8xxx` code with `source: 'typeshade'`                                                                                                    | The mapping of §3, end to end                                                                                                                               |
| An import between two shaders resolves, call and all; an import of a plain module is one TS8072                                                                                                 | §1.7's `readDocument` rule and the compiler's one program (proposal 0022), and the one place a cross-file answer can be checked                             |
| `quickinfo` on `vec4(...)` is not `any`                                                                                                                                                         | The probe measured `any` today, which is the user-visible symptom                                                                                           |
| `completionInfo` after `@` offers the attribute list, and inside `builtin<"` the builtin ids                                                                                                    | The context completions are the service's own and must survive the mapping                                                                                  |
| An attribute item carries a replacement span that starts at the typed `@`, and accepting it in VS Code writes one `@`                                                                           | Without the span the editor wrote `@@name` (compiler #3347)                                                                                                 |
| A whole session's events on non-directive files are identical with and without the plugin                                                                                                       | §1.5, and the only test that can prove a pass-through has no mapping layer in it                                                                            |
| A syntax error is reported once                                                                                                                                                                 | The deduplication of §3                                                                                                                                     |
| `references` on a shader symbol answers from the TypeShade program                                                                                                                              | tsserver calls `findReferences`, not `getReferencesAtPosition`; decorating only the latter fails silently (§3)                                              |
| A 500-line directive file answers a RANGED `geterr` with an empty `regionSemanticDiag`                                                                                                          | `getRegionSemanticDiagnostics` is undeclared in `typescript.d.ts`, fires only past that threshold, and is reached only by a `geterr` carrying `ranges` (§3) |
| In a workspace with no `tsconfig.json`, a directive file still reports zero diagnostics                                                                                                         | The inferred-project path, which `enableGlobalPlugins` covers (§4)                                                                                          |
| Deleting the directive brings TypeScript's own errors back, and the document set shrinks                                                                                                        | The transition §1.1 closes with `closeDocument`; nothing else would catch a leak here                                                                       |
| A hover whose text has a fenced block and prose splits into `displayParts` and `documentation`                                                                                                  | The seventh conversion of §3, which VS Code renders wrongly if the split is wrong                                                                           |
| `quickinfo` on a function that writes the caller's object says so                                                                                                                               | The compiler's hover of change 0142 must survive the conversion; the editor's TypeScript sees the parameter as its plain type                               |
| A read before an assignment is `typeshade(8075)` once                                                                                                                                           | The compiler's change 0043 replaced TypeScript's TS2454                                                                                                     |
| `encodedSemanticClassifications-full` gives `@fragment` and `@compute(…)` one type, and a resource one type at its declaration and its uses; a plain file gets the same spans as with no plugin | The grammar colors these names by syntax, so a dropped token gives one name two colors (§3)                                                                 |
| The tsserver log contains no plugin exception                                                                                                                                                   | A plugin that throws degrades the whole project's TypeScript, silently                                                                                      |

The harness lives in `packages/tsserver-plugin/src/` beside the code, as vitest tests, with the
30 second timeout the root config already sets for exactly this reason.

**The extension is tested with `@vscode/test-electron`, and PR 3 got it running.** This
document predicted the launch would not work here, on the evidence that
`xvfb-run -a code --version` produced no output and had not exited after 300 s. That was a wrong
conclusion from a real observation: `code --version` on a fresh download stalls, and
`runTests` from `@vscode/test-electron` under `xvfb-run` does not. VS Code 1.137.0 starts,
loads the extension from `extensionDevelopmentPath`, runs the suite and exits, in about 40 s
after the one-time 327 MB download. `npm run test:electron` is the command, and CI runs it as
its own job under `xvfb-run` on `ubuntu-latest`. The `desktop` job runs the same suite on Windows
x64, against the package for it (§7). It ran on macOS arm64 too until 2026-12-23. GitHub often had
no such machine and cancelled the job, which held releases, so the owner took it out. The step
`test` of `publish-extension.yml` still runs the suite on both macOS packages.

That job earned its place immediately. The plugin loaded into VS Code's own tsserver, which is
TypeScript 6.0.3 where this repository pins 5.6.3, threw on the first `navtree` request and
left the window with no diagnostics at all; §2 has the cause. **A suite that only asserted "a
shader reports nothing" would have called that a pass**, which is why the first assertion about
a shader is preceded by one about a plain `.ts` file with a real type error: TS2322 has to
arrive before silence on a shader means anything. The suite is nine cases and uses no test
framework, because the runner's contract is a module exporting `run()` and `node:assert` covers
the rest.

The extension's logic lives in modules that do not import `vscode` (the compiled-output model,
the invocation form's validation, the panel's HTML, the Canvas's plan and message, the launch
configuration mapping, and the web entry's decisions in `web-support.ts`), each
unit-tested with vitest, so the electron suite is left with exactly what only a real host can
answer: that the extension activates, that its commands register, that the panel opens beside
the editor, that the Canvas tab's script loads and reports that it drew or why it could not (the
extension returns that status from `activate`, since nothing else can tell whether a webview
drew), and that the plugin the manifest contributes actually loaded.

**The web build is tested in three places, and each answers something the others cannot.**

- _In Node, by vitest._ `packages/tsserver-plugin/src/build-web.test.ts` loads the web plugin
  bundle in a child process with `process`, `Buffer`, `setImmediate` and `require` deleted, over a
  real `ts.createLanguageService`, once as a normal server and once as a `PartialSemantic` one, and
  compares it with the desktop bundle over 8 fixtures (§3.1). It also resolves an import whose
  `package.json` only `serverHost` can read, and leaves the same import unresolved through the
  desktop bundle as the control. `packages/vscode-typeshade/src/web-build.test.ts` runs the web
  stub in a `vm` realm that has none of those globals, with a `require` that throws for anything
  but `vscode`, and checks that the file is under 32 KB and names no `node:` module. The staged
  package's `browser` fields are checked by `manifest.test.ts` and by
  `scripts/package-extension.mjs` itself (§7).
- _In a real browser build of VS Code, by `@vscode/test-web`._ `npm run test:web` builds, stages the
  package and runs `scripts/test-web.mjs`, which serves a browser build of VS Code named by commit,
  opens the staged directory as the extension under test in Playwright's headless Chromium, and
  runs `test-web/suite.ts` inside the web extension host. `@vscode/test-web` is pinned to exactly
  0.0.81. The suite has seven cases: the extension activates and reports the page it runs in,
  compared with an independent reading of `crossOriginIsolated` and `vscode.version`; every
  manifest command is registered and a stub does not open a tab; the plugin cases the
  electron suite runs (`test-shared/plugin-cases.ts`, one source for both platforms); hover; and
  the import between two shaders. The plugin cases are reported as skipped, with the reason, where
  the page is not isolated or the host is older than 1.110, so a run that never exercised the
  plugin cannot read as one that did. The runner writes what it asked of the page into
  `expect.json`, and the first case fails when the page disagrees: otherwise a `--coi` that quietly
  stopped working would turn every run into the skipped half and pass. A manifest without
  `browser` makes the web host log "not a web extension" and never start the suite, so the runner
  fails the run after `TYPESHADE_WEB_TIMEOUT_MS` (600 s by default) and names that cause.
- _In CI._ The `web` job of `ci.yml`, `extension tests in VS Code for the Web (<label>)`, is
  three cells, each one VS Code build named by commit: 1.139.1 isolated
  (`04c0d99f4fb0d8afe6ce4f0c58e31e183ac3e4b1`), 1.110.0 isolated
  (`0870c2a0c7c0564e7631bfed2675573a94ba4455`, the plugin's floor) and 1.139.1 not isolated.
  Each installs Chromium, packs the web `.vsix`, checks in shell that its manifest names the target
  `web`, the kind `web` and the `__web_extension` tag and that it lists both web files, unpacks it and
  runs the suite against that directory, so a file the packaging dropped is missing as it would be
  for a user. The build directory is cached per commit. The two commits are bumped by hand.

**Measured on 2026-09-29 on this machine, before the job had run on a GitHub runner:**

| Run                                                       | Result                                                                                               |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Web suite, VS Code 1.139.1, isolated                      | 7 of 7 passed                                                                                        |
| Web suite, 1.110.0, isolated                              | 7 of 7 passed                                                                                        |
| Web suite, 1.139.1, not isolated                          | 2 of 7 passed, 5 skipped                                                                             |
| Web suite, 1.109.0, isolated                              | 2 of 7 passed, 5 skipped, for "does not load the plugin" (a local run, not a CI cell)                |
| Web suite, 1.139.1 isolated, against the unzipped `.vsix` | 7 of 7 passed                                                                                        |
| Electron suite, 1.139.1, development path                 | 8 of 8 passed, with `browser` in the manifest and `dist/web/extension.js` built                      |
| Electron suite, 1.139.1, the staged package               | 8 of 8 passed                                                                                        |
| Manifest without `browser`                                | the web host does not load the extension and the suite never starts; the watchdog then exits 1       |
| The plugin's `package.json` without `browser`             | exit 1, 3 of 7 passed; four cases red: the replacement case, the Problems view, hover and the import |

That last run also showed two cases that passed with the plugin removed, and both were tightened:
the replacement case now requires the list to stay empty for 5 s, and hover asks at `vec4`, where
bare TypeScript says `any`. What has not been measured: the `web` job on a GitHub runner (it has to
run at least three times before it is trusted, since a red cell holds a release, §7), Firefox,
Safari, vscode.dev itself, and a real CDN's content types. The last two were measured once the
extension was published, by hand rather than by the suite (`docs/measurements/vscode-dev-live/`).

**The debug adapter is tested at the protocol level**, with `@vscode/debugadapter-testsupport`'s
`DebugClient` over a pipe: launch a fixture shader, set a breakpoint on a known line, assert the
`stopped` event's line, read `scopes` and `variables`, step, and assert the value of a local
after the step. The engine's own correctness is the compiler's `step.test.ts` and
`step-differential.test.ts` (`src/core/debug/`); the adapter's test asserts
translation only, which is the same split §5 states for its size.

**The gate.** Everything above runs in `npm run check`: typecheck, eslint, prettier, the em dash
gate, and vitest. CI runs it on node 20 and node 22, with the submodule checked out. The
electron tests are their own job, because they need `xvfb` and a 327 MB download. The web tests
are a third job, which needs Chromium and a build of VS Code per commit (199 MB unpacked for
1.139.1, 109 MB for 1.110.0). None is a
required check on `main`, and `publish-extension.yml` calls all of `ci.yml`, so each holds a
release (§7). An earlier version of this paragraph said a publish must not wait on the electron
job; the workflow calls it. A pull request that changes only documents skips all three jobs (`change scope` in
`ci.yml`, and the README's Develop section); a release runs them.

## 7. Packaging and release

**The plugin ships inside the extension, as a real directory.** Two halves make that work, and
each is verified in a different place. VS Code passes the extension's own directory as a plugin
probe location: `plugins.ts:79` in `extensions/typescript-language-features` collects
`uri: extension.extensionUri` for every extension contributing
`typescriptServerPlugins`, and `spawner.ts:253-259` passes the collected locations to the
server. What tsserver then does with such a location is what this repository's probe measures
directly, and its log says it verbatim: "Loading @typeshade/tsserver-plugin from
/home/user/vscode-typeshade (resolved to /home/user/vscode-typeshade/node_modules)". The probe
passes the flag itself, so it establishes the tsserver half and not the VS Code half, which is
what its own README says under "What is not established".

In this workspace that `node_modules` path is a symlink npm created, and a symlink is not what
should end up in a `.vsix`. So the package step builds the plugin to a single bundled CommonJS
file and copies it, with a minimal `package.json`, into
`packages/vscode-typeshade/node_modules/@typeshade/tsserver-plugin/` as a real directory before
`vsce package` runs.

**What the one `.vsix` weighed, before the ten and before TypeScript 7.1.** It carried the compiler's language service
twice, and `typescript` twice with it. The plugin bundle was 10.6 MB (11,131,568 bytes) and
the extension bundle 10.7 MB (11,178,709 bytes) as built at `7f0b482`, so the `.vsix` carried
about 21 MB of JavaScript before compression and before anything else. At run time that was
roughly **107 MB of live heap across two processes**: about 54.8 MB in tsserver (§1.3) and about
52.3 MB in the extension host (§4). Built at `7c274e2` on 2026-09-29 the two are 11,706,860 and
11,837,156 bytes, and the `.vsix` is 13 files, 28,227,897 bytes before compression and 5,398,701
bytes as packed, of which the two web files (`index.web.js`, `dist/web/extension.js`) are
1,304,220 bytes compressed. The heap figures were not repeated at `7c274e2`. Sharing one bundled module between the two is possible later and
nothing in this layout prevents it. It is not worth doing before the numbers are a complaint.

**The `.vsix` needs its own LICENSE.** `vsce` packages the directory its manifest sits in, and
`packages/vscode-typeshade/` has no LICENSE file, so the extension would ship without one while
the repository root has Apache 2.0. The package step copies the root `LICENSE` and `NOTICE` in beside
the manifest before packaging.

**There is one package for each platform.** `scripts/package-options.mjs` lists the ten targets, by
the names VS Code gives them: `win32-x64`, `win32-arm64`, `linux-x64`, `linux-arm64`,
`linux-armhf`, `darwin-x64`, `darwin-arm64`, `alpine-x64`, `alpine-arm64` and `web`. The compiler
asks TypeScript 7.1, which is a native program for each platform and a wasm build for the
browser (§2, #76, decided 2026-12-22), and a package for each platform carries only its own. The
extension has one version, and all ten packages carry it.

- The native program of another platform comes from npm, at the version and with the checksum that
  `package-lock.json` holds. The one for Linux is static, so the `alpine` packages carry it too.
- Windows has no executable bit, and VS Code on Linux and macOS unpacks the program with the bits
  the package has. So on Windows the script packs `win32-*` and `web` and refuses the others.
- A desktop package holds the desktop bundles, and the web package holds the web ones. Measured on
  2026-12-22 with TypeScript 7.1.2: a desktop `.vsix` is 12.7 to 14.1 MB and the web one 14.2 MB.
- Every package keeps `browser` in its manifest, a desktop package too. `vsce` turns that field into
  the tag `__web_extension`. A registry keeps the tags of an extension and not of a package, and
  VS Code drops the web package from the list while the tag is missing (read in the gallery code of
  VS Code 1.151.1, not tried against a registry).
- A platform with no package of its own, such as FreeBSD, stays at 0.3.0, the last version with one
  package for all.

**The publish workflow is `.github/workflows/publish-extension.yml`**, in the shape
that `publish-mcp.yml` set (compiler change 0212 removed that file): a push of the tag
`extension-v<version>` on a commit on `main` is the publish, and the run checks both before it builds. It has four parts.

1. `verify` calls `ci.yml`, with the electron, `desktop` and `web` jobs.
2. `pack` packs all ten on one Linux runner with `scripts/package-extension.mjs --target all`.
3. `test` unpacks a `.vsix` on a runner of its own platform and runs the electron suite against it
   (`TYPESHADE_EXTENSION_PATH`), or the web suite for `web`. So what the suite tests is what the
   registries receive. GitHub has no runner for `linux-armhf` and the two `alpine` targets: those
   three are packed and not tested.
4. `publish` installs nothing but the two publishing tools. It attaches the ten files to the tag's
   release and then uploads the same bytes, so a publish can be reproduced from the exact artifact
   that went out.

If an upload stops half way, some of the ten are published. Re-run the failed `publish` job alone: it
finds all ten on the release and passes `--skip-duplicate`, which skips what is published. Never move the tag after an
upload; bump the version. A run whose packages differ from the ones on the release stops before it
uploads, so one version cannot hold two builds.

A `workflow_dispatch` run packs and tests and never
uploads, so the packaging can be exercised without a tag. CI runs the packaged suite on every pull
request too, so a packaging regression is red before a release.

**The package is staged, not packed in place.** `scripts/package-extension.mjs` copies what ships
into `out/stage/<target>`: the manifest without its scripts and dev dependencies, the extension's
bundle, the Canvas tab's webview bundle (`dist/webview/canvas.js`, §4), the plugin's bundle as a real `node_modules/@typeshade/tsserver-plugin` directory with a
minimal `package.json`, TypeScript's packages (§2), the extension's README and CHANGELOG, and the repository's LICENSE and
NOTICE. The staged manifest's dependencies are those packages, which is what makes vsce's `npm list`
pack those directories of `node_modules` and nothing else. Measured on 2026-09-28: 10 files,
3.86 MB, and the electron suite passes against it in VS Code 1.139.1, the plugin replacing
TypeScript's answers included. With the Canvas tab's webview bundle it is 11 files and 3.9 MB,
and the suite passes against the staged directory again, so a `.vsix` that forgot the bundle
would fail the Canvas case rather than ship a tab that never loads.

**The web package is staged the same way, and checked before `vsce` runs.** It holds
`dist/web/extension.js`, the plugin's `index.web.js` and `tsc.wasm.gz`, and `lib.typeshade.d.ts` with
its `tsconfig.json`, which every package carries. Its manifest has `browser` and no `main`,
and its plugin `package.json` has `browser: ./index.web.js` (§3.1). `vsce` infers the
`ExtensionKind` from those fields: `web` for the web package, `workspace,web` for a desktop one.
The self-check runs before `vsce` and throws when an entry of either manifest is not a `./` path to
a non-empty file in the stage, because `vsce` checks only the extension's own `browser`. Both the
electron and the web suites run against the staged bytes.

**Both registries, in one run.** The same job publishes to the Visual Studio Marketplace with
`npx @vscode/vsce publish` and then to Open VSX with `npx ovsx publish`, creating the `typeshade`
namespace there first when it does not exist yet, over the ten `.vsix`
files it already built, so the two registries cannot end up carrying different bytes for one version.
The Marketplace takes no stored token: `vsce publish --oidc` exchanges the GitHub OIDC token of the
run (`id-token: write`) for a credential that lives for minutes. The publisher's trusted publishing
policy names the repository and `publish-extension.yml`, so renaming that file breaks the publish.
`OVSX_PAT` reaches `ovsx` through the environment, read from `secrets`, never as a command-line
argument, so it cannot land in a log line. Open VSX second
rather than first because the Marketplace is the one whose failure should stop the run.

**The publishers and the tokens exist.** The owner has created the Marketplace publisher
(display name TypeShade, id `typeshade`, website `https://typeshade.dev`, support
`https://github.com/typeshade/vscode-typeshade/issues`) and added the repository secret `OVSX_PAT`,
an open-vsx.org access token. A second secret, `VSCE_PAT`, was an Azure DevOps personal access token.
It expired, which stopped the publish of `0.4.0` on 2026-12-23, so `0.4.0` is on neither registry.
`0.5.0` is on neither too: `vsce` 4.0.0 could not exchange the OIDC token, and 4.1.1 can.
Azure DevOps retires tokens of that kind on 2027-01-27, and nothing reads the secret any more.
`packages/vscode-typeshade/package.json` already carries `"publisher": "typeshade"`, that same
`homepage` and that same `bugs.url`, so PR 5 needs no manifest change to match what was
registered.

**Version policy.** The extension's version is its own, and it started at `0.1.0` on the first
Marketplace release. `0.1.0` is published on the Marketplace and on Open VSX, as a workspace-only
extension, and a registry takes a version once, so the first release that carries the web build is
`0.2.0` (decided 2026-09-29, a normal release and not a pre-release). The compiler's version is not the extension's: a bug fix in the panel
should not wait for a compiler release, and a compiler release should not force an extension
one. What the extension does carry is the pin, stated in two places that cannot drift because
the build writes them: the `CHANGELOG.md` entry for the release, and a `typeshade.version`
value the extension reports in its status bar tooltip and its output channel, read from the
vendored package's own `package.json` at build time. Once the compiler reaches 1.0 the
extension's major follows it, because a compiler major means the language moved.

**Releasing the web build, and taking it back.** The steps for `0.2.0` are the ones for `0.1.0`:
the change merges through a pull request, and the owner then creates the tag `extension-v0.2.0` on
`main`, which the publish workflow verifies, packs and uploads to both registries. The `web` job
of `ci.yml` is not a required check (§3.1), but it is part of `verify`, so a red cell holds the
release: run it at least three times, and run `publish-extension` with `workflow_dispatch` and
no tag once, before the tag, and confirm it passes on the `verify` path. No end to end test of the
installed package is possible before it is published, since an unpublished web build cannot be
installed on vscode.dev. After the release, once by hand on vscode.dev or insiders.vscode.dev
(§8 item 12 has who is not decided):

1. Install the extension, open a `"use typeshade"` shader: TypeScript's false errors should be
   gone, `typeshade:8004` should arrive on a broken one, hover should answer, and the stub message
   and (on an old or non-isolated page) the warning should read as §3.1 says.
2. Read the response headers of
   `https://typeshade.vscode-unpkg.net/typeshade/vscode-typeshade/<version>/extension/node_modules/@typeshade/tsserver-plugin/index.web.js`:
   `content-type` should be `application/javascript`, and note `content-encoding` (whether 4.4 MiB
   is compressed is not known: an 11.7 MB file was seen going out uncompressed and a 2.4 MB one
   under Brotli in the planning runs, and the threshold between them was not measured), and
   the CORS and CORP headers.
3. Open a virtual workspace (github.dev) and see whether `capabilities.virtualWorkspaces` is
   needed; it is not declared and was not measured.
4. Write the result into `docs/measurements/web-plugin-load/` as a sibling document.

If only the web is wrong, the way back is a new version whose manifest has no `browser` field:
the extension kind returns to `workspace`, which the desktop does not notice. A registry does not
take the same version twice, so that rollback needs a new number too.

**The plugin package publishes to npm separately**, as `@typeshade/tsserver-plugin`, so an
editor that is not VS Code can install it with two lines in a `tsconfig.json`. That is not PR 5:
it waits on the compiler publishing, because until then the plugin's own dependency is a
submodule and an npm package cannot carry one honestly.

When it does publish, the workflow is the shape the compiler's own
`.github/workflows/publish.yml` uses (typeshade/typeshade#33), for the reason that file gives:
npm forbids republishing a version, so one bad upload burns the number permanently. Concretely:
the release event is the trigger, a `workflow_call` into this repository's `ci.yml` re-runs the
gate rather than restating it, the release tag must equal the package's `version`, the packed
tarball is installed into a scratch directory and imported before anything is uploaded, and the
publish is `npm publish --provenance --access public`. `--access public` is not optional here
the way it was for an unscoped name: a scoped package defaults to restricted, and a first
publish without it fails on a private-package payment error rather than on anything that reads
like the real cause.

**Authentication is meant to be trusted publishing, once the package exists.** With npm's OIDC
flow the workflow needs no secret at all: the job asks for `id-token: write` and npm verifies it
against a publisher the package owner registers once on npmjs.com, naming this repository and
this workflow file. npm registers a publisher only for a package that already exists, so the
first release goes through an `NPM_ACCESS_TOKEN` secret that the workflow writes to `.npmrc`.
And npm does not yet match the OIDC subject GitHub gives repositories created after 2026-07-15,
this one included ([npm/cli#9969](https://github.com/npm/cli/issues/9969)), so for now the token
publishes every release. Two more things are the kind
that are only ever learned the expensive way. Trusted publishing needs npm 11.5.1 or newer, so
the job upgrades npm before publishing rather than trusting the runner's bundled 10.x. And
**renaming the workflow file breaks trusted publishing**, because the registered publisher names
the filename, so the file is named once and left alone.

**What the owner had to do once, and nobody else could.** Two of three are done, on
2026-09-14: the Marketplace publisher, which now needs a trusted publishing policy in place of its
`VSCE_PAT`, and the Open VSX decision with its `OVSX_PAT`. The third is only needed when the plugin publishes to npm, which is after PR 5: a
token for the first release, then npm trusted publishing for `@typeshade/tsserver-plugin`,
naming `typeshade/vscode-typeshade` and the workflow file. Trusted publishing is the better end
state, since there is nothing to leak and nothing to rotate, but it cannot come first (§8,
item 4).

## 8. Open questions

Each with the answer this document would take, in the shape `docs/debugging.md` §5 uses.

1. **Does the plugin replace the whole of `getCompletionsAtPosition`, including the keyword and
   snippet entries TypeScript would add?** _Suggested: yes, entirely._ A merged list is a list
   where `Promise` and `document` are offered inside a shader. The TypeShade service's own
   completions already include keywords (`docs/language-service-api.md` §5).
2. **The semantic token legend is VS Code's, and five of TypeShade's thirteen token types
   have no place in it (`builtin`, `operator`, `number`, `string`, `keyword`), nor do the
   `entry` and `gpu` modifiers (§3).** _Suggested: drop those tokens for now, and revisit with a measurement of what the editor actually looks like, not with a second
   token provider._ Two providers on one document is a coin flip about which one paints.
3. **A `"use typeshade"` file that imports a plain `.ts` file reports "Cannot find module"
   (§1.7).** _Answered by the compiler's `TS8072` (proposal 0022)_: every import the compiler
   does not follow is one diagnostic of its own, which the service keeps in place of TypeScript's
   `TS2307`, so the editor names the mistake once, in the compiler's words, and the adapter
   invents nothing. The words are "Cannot find the shader module" rather than the "is not a
   shader module" `compile()` says when it is handed the file, because the plugin keeps a plain
   module out of the one program both halves of the service read (§1.7).
4. **A standalone LSP server for editors with no tsserver plugin support (§1.2).** _Suggested:
   not now, and not never._ It is a second adapter over the same service; the plugin covers the
   editors that matter first.
5. **Hover on an imported entry inside a host `.ts` file reads as TypeScript sees it (§1.6).**
   _Answered by the compiler's host view (proposal 0009)_: with `moduleSuffixes`, the hover is
   the view's declaration, host types and all. A project without the setup keeps the
   approximate answer, and the plugin still does not repair it.
6. **Unused locals in a shader file get no hint, because the suggestion pass is replaced with
   nothing (§3).** _Suggested: ask the compiler for an `UNUSED` diagnostic rather than borrowing
   TypeScript's, since only the compiler knows whether a binding is dead in GPU terms._
7. ~~**Open VSX as well as the Marketplace (§7).**~~ **Decided 2026-09-14: yes**, in the same
   run, with `OVSX_PAT` added beside `VSCE_PAT`. Cursor is a first-class target of this design
   and it reads Open VSX.
8. **Whether the extension's own service should be dropped once VS Code offers a supported
   request channel to a tsserver plugin (§4).** _Suggested: only if it becomes API, and the
   panel is not worth an unsupported command in the meantime._
9. **The residual TS1206 on a `tsconfig.shade.json` build (§1.8).** A project that wants a
   silent `tsc` has to filter that code itself, because only the language service can drop it.
   _Suggested: document the one-line filter in the extension's README when PR 3 ships the
   command that writes the file, and do not build a `tsc` wrapper._ The command's printed lines
   include `moduleSuffixes` beside the `exclude` (§1.8), for a project that also imports its
   shaders. A wrapper is a second build
   tool to maintain for one diagnostic code.
10. **The `engines.vscode` floor (§4).** It is `^1.94.0` since the compiler moved to TypeScript 7.1,
    which needs Node 20.16 (#76, known to the owner). It was `^1.90.0`, which buys implicit
    activation events, the stable inline debug adapter API, and a TypeScript extension that
    passes extension directories as probe locations without caveats; lowering it would guard
    three APIs to reach users on 2022 releases. **The web build does not raise it (2026-09-29):** a VS Code for the Web older than 1.110
    can install the extension and gets a warning instead (§3.1); raising the floor to `^1.110.0`
    would have cut off desktop users below 1.110 for the sake of the web.
11. ~~**Whether the plugin's bundled `typescript` could be the host's instead (§1.3, §2).**~~
    **Closed by TypeScript 7.1 (#76).** The compiler no longer uses the classic API, so the host's
    `modules.typescript` cannot stand in for what it needs, and the bundles carry no classic
    `typescript`. Decided earlier, on 2026-09-24: no, until the compiler is tested against the
    versions editors ship (typeshade/typeshade#259).
12. **What the web build leaves undone.** The web build is the plugin and stubs (§3.1). Each item
    below was left out on purpose, and none is measured beyond what it says.
    - _The rest of the extension host on the web (called 3c)._ A browser build of the whole
      `extension.ts` (browser platform, CommonJS) was run in planning: it activated in the web
      host, registered the eight commands and drew the Canvas with a software adapter, at 11.85 MB
      (4.67 MB minified). It needs `node:fs`'s `diskText` removed and imports read up front
      (a fixed point that collects the URIs the compile missed and fills them through
      `workspace.fs`, two rounds and 143 ms in the planning run), and the model re-fed under a new
      version number after each fill. Those runs are not committed, and it is not equivalent to
      the desktop until it is built and tested.
    - _`workspace-link.ts` in a browser._ `node:zlib` and `Buffer` would become
      `CompressionStream('deflate-raw')` and base64url, which the planning run found present in a
      web host and byte-identical to zlib on Node 22. The encoder would become asynchronous, so both
      call sites in `bridge.ts` and the whole of `workspace-link.test.ts` change, which raises the
      desktop risk. A synchronous `fflate` would be a new dependency.
    - _A short Playground link in a browser._ Needs the site to serve a CORS-readable JSON route
      first (`docs/playground-bridge.md` §4).
    - _Unmeasured on the web:_ `showOpenDialog` and `vscode.openFolder`, the `vscode://` handler,
      whether vscode.dev's webview has a WebGPU adapter for the Canvas, virtual workspaces
      (`capabilities.virtualWorkspaces` and `untrustedWorkspaces` are not declared), Firefox,
      Safari, github.dev with a sign-in, a self-hosted VS Code for the Web, an SSH or WSL remote
      window now that the kind is `workspace,web`, and 1.95 to 1.108.
    - _Hiding the stubs on the web_ (`menus.commandPalette` with `when: !isWeb`): not done; the
      title menu and key bindings reach the stubs regardless.
    - _Bundle splitting under 2.4 MB_, if a CDN turns out to compress below a threshold: not
      needed for now. §7's header check found the 4.4 MiB plugin bundle served under Brotli at
      1.18 MB (`docs/measurements/vscode-dev-live/`, step 5).
    - _The two pinned `test-web` builds_ (`ci.yml`) are bumped by hand when a new stable is worth
      testing; the 1.109.0 row is not in CI, since the job has to be stable first. The `web`
      job is not a required check, and making it one is a ruleset change that is the owner's.
    - _`typeshade.diagnostics.replace`_ does nothing on either platform, because the plugin has no
      handler for what `extension.ts` sends it (§3.1). Fix it or delete the setting in a separate
      issue.
    - _Who does the manual vscode.dev check_ (§7) is not decided. For 0.2.0 an agent ran it, on
      vscode.dev only (`docs/measurements/vscode-dev-live/`); steps 1 and 2 hold, step 3 was not
      done.

## Decisions for the owner

Three of these were answered on 2026-09-14, through the orchestrating session, and are kept
here as a record of what was decided rather than a list of what is waiting, as are the two
PR 3 raised, answered on 2026-09-24, and the web build's, answered on 2026-09-29 (items 7 to 9).
One item, the fourth, is still open and is not needed until after PR 5.

1. **The Marketplace publisher.** Publisher `typeshade`, display name TypeShade. It was set up with
   the secret `VSCE_PAT`, which trusted publishing replaced in December 2026 (§7).
2. **Open VSX: yes.** `OVSX_PAT` is set, and one run publishes to both
   registries over the same `.vsix` (§7).
3. **The plugin's npm name is `@typeshade/tsserver-plugin`.** The owner holds the `@typeshade`
   npm organization (`@typeshade/core` is already reserved there), and the pattern is
   TypeScript's own: the main package stays unscoped (`typeshade`, as `typescript` is) and the
   satellites take the scope, as `@typescript/vfs` and `@typescript/twoslash` do. An earlier
   revision of this document recorded the unscoped name; `packages/tsserver-plugin/package.json`
   and the probe now carry the scoped one, and the probe was re-run to confirm tsserver resolves
   it (§6).
4. **Still open: how the plugin's first release authenticates to npm**, which matters only when
   it publishes, after PR 5. npm registers a trusted publisher only for a package that already
   exists, so trusted publishing cannot come first. npm stops such tokens from publishing in January 2027, so a first
   release after that needs another route, such as a maintainer publishing it by hand with 2FA.
   And trusted publishing does not authenticate this repository at all until npm fixes
   [npm/cli#9969](https://github.com/npm/cli/issues/9969).
5. **The plugin keeps its bundled `typescript`** (§8 item 11, closed since by TypeScript 7.1). Handing the bundled compiler the
   host's `modules.typescript` would save about 15.5 MB per tsserver process, and waits on the
   compiler being tested against the TypeScript versions editors ship.
6. **That testing is the compiler's to add**, as a CI matrix beyond its pinned 5.6.3:
   typeshade/typeshade#259. VS Code 1.137 to 1.139 ship TypeScript 6.0.3, outside the
   compiler's `>=5.0.0 <6` peer range, and the electron suite passing there is an observation
   rather than a guarantee.

7. **The web build is the plugin and stubs, not the whole extension** (decided 2026-09-29, through
   the orchestrating session). §3.1 has what it does and what it leaves to the desktop; §8 item
   12 has what remains.
8. **`0.2.0` is the release with the web build**, a normal release and not a pre-release; the
   owner creates the tag after the merge (§7). `engines.vscode` stayed `^1.90.0` with a runtime
   warning below 1.110 (§8 item 10).
9. **The other choices took the plan's recommendation:** the web plugin is one minified file, the
   plugin decorates in the syntax server too, the desktop-only commands are registered stubs, the
   pinned VS Code builds are bumped by hand, `typeshade.diagnostics.replace` is left for its own
   issue, and the new `web` job is not a required check (no ruleset change).

Nothing before that step is blocked on an answer.

Last updated: 2026-09-29
