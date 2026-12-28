# Compiler changes this repository has handled

A change to the compiler that alters what these packages or the docs describe is
agreed first as a proposal in the compiler's `changes/` directory (the compiler's
`changes/README.md` explains the process). Each proposal lists, under `downstream`, the work it
will owe this repository.

When a pull request moves the compiler pin (`vendor/typeshade`) past a proposal that names
`vscode-typeshade`, `scripts/downstream-impact.ts` fails the pull request until the proposal's
work is done on that branch and its id is recorded below. Record one list item per proposal: the
id first, then the pull request that did the work.

- 0001: a `for` loop takes a runtime bound and `while` is an open loop: the skill's TS8006
  example and loop advice, and the MCP run tool's step budget, handled in #14.
- 0005: an array's `map`, `forEach`, `some`, `every` and `reduce` compile: the skill's sentence on
  JavaScript array methods and its TS8099 row, the array-methods line and the refusals row of
  references/language.md, and the TS8099 row of references/diagnostics.md, handled in #20.
- 0006: a storage binding's access mode is its second type argument: the skill's binding rule
  and its three examples (SKILL.md, references/language.md, references/examples.md), the TS8005
  and TS8099 rows, the MCP server's KERNEL fixture, and the outline test that reads the access
  mode off the resource line, handled in #20.
- 0007: one diagnostic per mistake, with its fix in it, and switch fall-through refused: the
  skill's working loop and its TS8022 row, the first-error paragraph and the TS8017 and TS8022
  rows of references/diagnostics.md, the switch line of references/language.md, the TS2304 and
  TS8004 note of `docs/design.md` §6, the MCP server's `FOREIGN_NAMES` (the compiler's now, with
  `docs` answering in `foreignNameRemedy`'s words) and its `check` (the compiler's
  `checkOpenDocument` now), `docs/agents.md` §3.1 and §3.5, and the three tests that counted
  TypeScript's TS2304 beside TS8004, handled in #24.
- 0008: a diagnostic says what the program is: references/diagnostics.md drops the TS8012 row,
  its TS8013 row stops listing `new`, which the TS8035 row takes (`new vec3f(...)`, a function,
  an enum, an interface, an abstract class), and its TS8014 and TS8022 rows name a top-level `var`
  and a JavaScript global; references/language.md's top-level `var` line says `TS8014` alone,
  handled in #31.
- 0009: a host file imports a `.shade.ts` through `typeshade/vite` and a generated host view:
  the skill's compiler-only claims (SKILL.md intro, description and host section,
  references/host.md) rewritten around the import; docs/design.md §1.4 (the name is the rule for
  a host import), §1.6 (the host reads the view through `moduleSuffixes`), §1.8 and §8 items 5
  and 9 (`createShaderTsconfig` prints `moduleSuffixes` beside the `exclude`), the preview-scope
  reason; `HOST_IMPORT_PROJECT`, a tsserver fixture for a host file that calls an export with
  vector arguments, handled in #26.
- 0011: WGSL's `matCxRf` aliases are types and constructors: the type table in
  references/language.md names `mat4x4f` beside the other matrix spellings, handled in #25.
- 0012: a `"use typeshade"` directive after another statement is `TS8069`: a `TS8069` row in
  references/diagnostics.md, and the `TS8001` row, which now means no directive at all, handled in
  #25.
- 0014: `console` calls reach the host from WebGPU under `console: 'gpu'`: the skill's
  `console.log` rule (SKILL.md) and its line in references/language.md rewritten around labels and
  the opt-in buffer, the binding rule noting the compiler's `_fp64` and `_console` after the
  author's, a `TS8071` row in references/diagnostics.md, and docs/design.md §5's DAP table gaining
  the `output` row for a console call, pending the stepping engine's sink, handled in #25.
- 0018: a debug session delivers the `console` calls it steps over to a sink: docs/design.md §5's
  DAP row for a console call no longer pending, and the MCP server's `run` tool printing the
  lines a run logged under its result (`tools.test.ts` pins the output), handled in #26.
- 0019: a shader calls `console.table` with one value: the skill's console rule (SKILL.md) and
  references/language.md name `table` and its one argument; the MCP server's `run` tool prints a
  `table` event as indented rows (`tools.test.ts` pins an array of structs and a matrix);
  docs/design.md §5's DAP `output` row says how a `table` event reads, handled in #28.
- 0022: a `"use typeshade"` file imports what another exports, and every path follows the
  import: the tsserver test's call across two shaders reports nothing, the TS2305-after-rename
  assertions (tsserver.test.ts, documents.test.ts, the MCP server's tools.test.ts) expect the
  compiler's TS8072, and a new tsserver case pins the one TS8072 on an import of a plain module;
  SKILL.md's rule 10 (imports, `TS8072`, `readDocument`), its intro, binding rule, TS8004 and
  TS8072 rows and `compile()` snippet; references/language.md's import section and its two-file
  example, which skill.test.ts compiles as one program, its slots line and its `new` row;
  references/diagnostics.md's TS8004 and TS8072 rows; references/host.md's `compile()` recipes,
  which pass a `readDocument`, and the Vite plugin following imports; the MCP server's `compile`
  and `run`, which read imports through the workspace, print a diagnostic at the file it is
  located in and take `run`'s breakpoints as lines of the file named, with the fixture that
  imported `double` now calling it; the extension's reflection, entry list and Run Entry, which
  compile with a `readDocument` and rebuild when an imported file changes, and its reader, which
  serves an open editor's text or the file on disk when it carries the directive;
  docs/design.md §1.7, §4, §5's `launch` and `setBreakpoints` rows, §6 and §8 item 3, and
  docs/agents.md §2, §3.3, §4 and §8 item 3, handled in #31.
- 0016: a host file calls a `@compute` entry and draws a full-screen `@fragment` entry through
  the host view: the skill's host section (SKILL.md) gains the draw beside the helper call and
  the entry call, and references/host.md says how the bindings object is typed, what a
  device-held array (the runtime's handle at that pin) keeps and in what order the calls run,
  where an entry runs and what `configure` orders, and what a draw draws into and on which tier;
  `HOST_IMPORT_PROJECT` gains a compute module, a fragment module, the views the pin writes for them and `gpu.ts`, which the
  tsserver test type-checks with the pinned compiler linked as `node_modules/typeshade`, a missing
  binding and a missing uniform field being TypeScript's own TS2769 and TS2741; docs/design.md's
  host-side paragraph says what the fixture pins, handled in #32.
- 0023: the compiler's command is `tshc`: `HOST_IMPORT_PROJECT`'s terrain view opens with the line
  the pin writes (`tshc sync` rewrites it); the skill's host section and references/host.md say
  `tshc sync`; docs/design.md's host view paragraph and docs/agents.md §3.1 say `tshc sync` and
  `tshc check`, and so do the MCP server's comments in format.ts and tools.ts, handled in #32.
- 0013: a top-level loop of an exported function that takes an array runs as a GPU kernel when the
  compiler proves its iterations independent: the skill's compute section (SKILL.md) gains the
  kernel function beside the `@compute` entry, with an example the skill test compiles, and its
  host section the call; references/host.md says what a kernel function is, how the call is
  typed and awaited, what a device-held handle of its array did, and which tier runs it;
  references/diagnostics.md's `TS8070` row already said what the pin says; `HOST_IMPORT_PROJECT`
  gains a module of kernel functions, the view the pin writes for it and `kernel.ts`, which the
  tsserver test type-checks with a `Float32Array` (a promise) and with a device-held array (`void`), and
  the fixture's other views take the default export every view now carries, handled in #33.
- 0024: a shader file imports a package's shader module by the package's name: the readers
  that served only a file beginning with the directive serve a `package.json` too (the
  extension's `shaderReader`, and `DocumentSync.readDocument`, which the tsserver plugin and the
  MCP server share, reading it through the host's `readFile`); SKILL.md's rule 10 and its TS8072
  row; references/language.md's import section with a package's `exports`, its stem line and its
  TS8072 list; references/diagnostics.md's TS8072 row; references/host.md's plugin and
  `readDocument` lines; a tsserver case, a `documents.test.ts` case, two `model.test.ts` cases and
  a `tools.test.ts` case that import a fixture package; docs/design.md §1.7, handled in #34.
- 0027: WebGL2 gives WGSL's answer for integer division, remainder and shift, and for a float's
  conversion: references/language.md's conversion line drops "GLSL leaves an out-of-range value
  undefined, so clamp first" and says a float converts the same way on every target, handled
  in #39.
- 0025: the program runtime and its load-time emitter: references/host.md gains the program
  runtime (`typeshade/runtime`) beside the import and `compile()`, says the calls request a device
  or use the runtime's under `configure({ runtime })`, and gains the printed console line and the
  plugin's `console` and `ir` options, and SKILL.md points to it; the MCP server's `run` tool
  prints each logged line in the host console's form, the tier, the file and line and the
  invocation, which `tools.test.ts` pins; docs/design.md §4 records that the runtime gives a
  preview its own device and binds by name, and docs/playground-bridge.md §3 that 0025 is at the
  pin, handled in #40.
- 0028: what the program runtime's first hosts need: references/host.md's program runtime
  section names the override values `render()` and `compute()` take, the texture layout the
  calls that read a texture decide, the console's counts `submit()` resolves to, and `read()` and
  `readFloats()`, handled in #48.
- 0030: a host view types the bindings each shader entry reaches: references/host.md states that
  generated host views let `tsc` check draw and dispatch bindings, and that JSON manifests need a
  `Pack<BindingsOf<…>>` cast, handled in #47.
- 0035: a class with no instance fields is a value: references/language.md's class section says
  that `class Empty {}`, a class of methods or getters only and a class of static members are
  built with `new`, that the host and a CPU run see `{}`, and that the GPU code carries a hidden
  `u32`; its class example builds a class of methods only. No skill text or fixture here refused
  such a class, handled in #51.
- 0036: an unannotated local integer takes its type from the declared parameter of a call it is
  passed to: SKILL.md's rule 1 and references/language.md's literals section name the declared
  use, and say that an index decides nothing, so rule 1's `TS8003` example stands; an MCP
  `tools.test.ts` case checks a local `-1` passed to an `i32` parameter as clean and hovers it as
  `let objectIndex: i32`, handled in #51.
- 0037: the declared use extends to a constructor, a method and a typed assignment: SKILL.md's
  rule 1 and references/language.md's literals section name them and the `TS8003` of uses that
  disagree; references/diagnostics.md's TS8003 row gains that cause; the tsserver fixture
  `references.shade.ts` passes `-1` to a constructor whose parameter declares `i32`, and the
  hover test reads the local's type there, handled in #51.
- 0038: a derived class value goes where its base is declared when the compiler proves the base
  view read-only: references/language.md's class section says when, and that there is no
  runtime dispatch through a base type, with a compiled example of the accepted case and an
  `expect: TS8003` example of an override the proof refuses; references/diagnostics.md's TS8003
  row names the refusal and its remedy, handled in #51.
- 0039: a parameter or a local may shadow a module value: references/language.md's scope line
  says so, with the example of a local `u` beside a uniform `u`, and that a local that repeats a
  parameter is still `TS8023`; references/diagnostics.md's and references/language.md's TS8023
  text says "in one scope". No text here told an author to rename for a module value, handled
  in #51.
- 0040: parameters declared `@inout` and `@out`, with unmarked arguments (the third amendment;
  the `Ref<T>` and `ref()` of the earlier text never reached a pin here, so nothing named them):
  the tsserver plugin answers `provideInlayHints` for a directive file with `&` at each argument
  such a parameter takes, computed from the syntax in `packages/tsserver-plugin/src/inlay.ts`,
  since the compiler delivers no inlay hint (its deviation 7), with `inlay.test.ts` and a
  tsserver case; the tsserver and MCP hover tests read the compiler's hover of a qualified
  parameter (`(parameter) @inout w: f32`) and of its function, which the plugin passes through
  unchanged; the MCP `docs` tool answers `@inout` and `@out` from the compiler's attribute table
  with no change to the server, and a test pins that and that `in`, `Ref` and `ref` are no
  names; a `run` test runs a function that passes variables to both; SKILL.md's rule 5
  (parameter writes, the qualifiers, `TS8073`, `TS8074`, no `@in`) with a compiled example, its
  local-function sentence and its TS8018 and TS8073 rows; references/language.md's parameter
  line and a new section on the qualifiers with a compiled example and an `expect: TS8073`
  example; references/diagnostics.md's TS8018 row and its TS8073 and TS8074 rows, and an
  `@inout` fix of the TS8018 example; docs/design.md §3 (the `provideInlayHints` row, the
  paragraph on what the hint resolves and its limits), §6 and §8 item 13; the extension's
  CHANGELOG, handled in #51.
- 0043: a read of a local before it is assigned is the compiler's `TS8075`, and every target
  starts a local at zero: references/diagnostics.md gains the TS8075 row, an `expect: TS8075`
  example and its fix, and says that TS2454 is the compiler's TS8075 now; SKILL.md's diagnostics
  section says the same and gains a TS8075 row; references/language.md's `let x: f32` line says
  that GLSL now writes the zero; the tsserver test reports `typeshade(8075)` once on a read
  before an assignment and nothing on an `@out` argument, and the MCP `check` test the same,
  handled in #51.
- 0044: `bitcast` takes a vector, `bitcast<vec4u>(v)` and `bitcast<vec4>(w)`:
  references/language.md's bitcast line names the vector forms and the width refusal, handled in
  the pull request that pins the compiler at fd39ba3.
- 0045: a NaN or subnormal `f32` word has no portable `bitcast`: references/language.md says to
  keep integer words in a `storage<array<u32>>` or `storage<array<vec4u>>` binding, handled in the
  same pull request.
- 0047: `array<T, N>()` is the zero value of a fixed-size array: references/language.md's
  Constructors line names `array<u32, 32>()` beside `vec3()`, handled in the pull request that
  pins the compiler at e56b886.
- 0053: `Geometry.vertices` and `Geometry.indices` accept device-held buffers: references/host.md
  named the accepted device-held types of that pin and their device residency, handled in #47.
- 0057: an `override<u32>` may set a compute dimension and a workgroup array's outer length:
  SKILL.md and references/language.md document the source form; references/host.md shows host
  selection through `compute(..., { constants })`, `workgroupShape` and the WebGL2 limitation,
  handled in #47.
- 0058: a host fuses a chain of kernel-function calls into one dispatch inside a `fuse` scope from
  `typeshade/fuse`: SKILL.md's kernel-function passage gains the shader side of a chain, and its
  host section gains the call, the `typeshade({ fuse: true })` option, what lets a call join a
  group, the report and its `why`, scratch arrays, the tiers and the refusals inside the body;
  references/host.md gains the `fuse` bullet beside the device-held handle of that pin, a section with the same parts in
  full, and the fuse scope beside the load-time emitter in the program runtime section;
  references/diagnostics.md is unchanged, since 0058 adds no diagnostic code, handled in the pull
  request that pins the compiler at 5fb79c7.
- 0060: the package root no longer exports the IR builder: the packages import `stageOf` and
  `typeKey`, which stay at the root, and no name that left it; SKILL.md, the four references,
  docs/design.md and README.md name no builder spelling, so this change needed no text, handled in
  the pull request that pins the compiler at 5fb79c7.

- 0069, this pull request: the host reference accepts tiled and workgroup entry calls in fuse groups and removes the entry refusal.
- 0071, this pull request: the host reference documents device ownership, options, array pooling, release and disposal.
- 0072, this pull request: the host reference teaches both common-module faces and their shared CPU oracle.
- 0073, this pull request: the host reference documents `fp64Flavor` and selection through `recommendFp64Flavor`. The 0084 follow-up corrects the earlier automatic-selection wording to the explicit choice at the pin.
- 0074, this pull request: the host reference documents time budgets, chunk sizing, timing and rates.
- 0075, this pull request: the host reference documents indirect entry calls, count-buffer ownership and fuse reporting.
- 0078, this pull request: the language reference documents ordered push, host capacity and the appended count.
- 0079, this pull request: the language reference documents kernel array methods and reduction order.
- 0080, this pull request: the language and host references document Map and Set parameters, tiers and insertion order.
- 0081, this pull request: pin `ee4f9ab` moves to `94203d3c`. The references document key types, dense numeric Records and host conversions. D1 remains open upstream.

- 0082, #59: pin `85b803f9` includes the first private input-projection implementation from compiler PR #738. The host reference describes eligibility, complete logical validation and the full-layout fallbacks. Physical-device whole-call validation remains pending upstream.
- 0083, #59: pin `85b803f9` includes compiler PR #736's runtime-information implementation integrated with 0082. The host reference describes `buildInfo`, `Device.info` and the info of the program runtime of that pin, nullable identity, immutable historical snapshots and truthful packaging provenance. These host names do not enter the shader ambient library.

- 0084: pin `3b40e065e17fd4d6929d4c30ab45656da73f0fcd` includes
  typeshade/typeshade#743 and its public host example. The skill and host/language references
  teach `entry(bindings, workgroups, { constants })`, authored defaults, direct and device-held
  return types, device plans, normalized caches, owner-selected fp64, limits and report shapes.
  A complete shader/host example covers the last partial group and CPU/WebGL2 behavior.
  The references also correct stale one-dimensional-only and automatic-fp64 wording against
  the actual pin. The tsserver fixture views were regenerated with the compiler's `hostFace`;
  integration coverage accepts direct, queued and planned constants and rejects string values.
  Build, typecheck, lint, formatting, prose and all 397 tests passed on Node 24.19.0 with
  TypeScript 5.6.3. The pin also includes typeshade/typeshade#742's fp64 workgroup-array fix.
  The pin integrates main's 0083 runtime-information API and 0082 private input projection.
  PR #742 is merged; #743 awaits merge. Extension publication is not claimed by this record.

- 0086: this pin adds fixed-array binding patterns. The language reference covers omitted
  positions and nesting; the editor fixture accepts a fixed-array pattern and omitted fields.
- 0088: the authoring reference now covers undefined optional values and narrowing.
- 0093: optional fields, array elements and parameters are documented, with the remaining
  TS8010 and TS8020 refusals corrected and an editor fixture for omitted fields.
- 0098: pin `3e1e8420` adds null-only and three-state optional values.
  The language and diagnostic references cover constructors, class fields, accessors,
  callbacks, generics, initialization and refused boundaries. Editor fixtures verify clean
  compilation, three-state hover and TS8003 in place of duplicate TypeScript nullable errors.
  Optional fields and parameters are no longer listed as blanket TS8010/TS8020 refusals.
- 0096: the kernel-function reference describes the final workgroup's idle lanes without
  changing the reported results.
- 0099: the reference documents bare return and fall-through for optional results, including
  null-only and three-state values. The compiler owns the corresponding diagnostic filtering.
- 0050: `texture.write()` joins `texture.read()` in references/host.md (data, layer, mip level, origin, size). The webview keeps its queue path, since the proposal leaves the editor's use of it open. Handled in #68.
- 0106: swizzle assignment: the skill's assignment-target and TS8018 text, and the examples the skill test compiles. Handled in #68.
- 0107: numerics(...), the numerics option and TS8078 are named nowhere in the skill or the docs, and 0131 removes them. No work beyond the check, which found none. Handled in #68.
- 0108: a host view carries the author's JSDoc: references/host.md quotes it so, and the tsserver fixtures are the views `tshc sync` writes at the pin. A test asserts the hover on `render` in a host file is the author's comment alone. Handled in #68.
- 0109: host classes: references/host.md says what an exported class is in a host file. The tsserver fixtures have no class module, so no fixture changed. Handled in #68.
- 0110: class consistency: the skill's class and kernel-function text says a changing method on an element works. Handled in #68.
- 0112: one spelling per builtin: the skill's builtin list names the kept spellings. The editor takes its completions from the compiler, so a new MCP test pins `pow` as `Math.pow` only, `arrayLength` absent and `select` kept. This repository has no snippets or grammar. Handled in #68.
- 0116: the host type family: the tsserver fixtures use the `f32` and `vec3` host types and the views the pin writes; references/host.md follows. Handled in #68.
- 0117: subgroup operations: the editor serves the declarations through the ambient library, and a tsserver test checks that `subgroupAdd` compiles clean and hovers with the compiler's text. The builtin completions list the subgroup ids. Handled in #68.
- 0118: fuse group tier: references/host.md lists the new report fields. No fuse report fixture exists in packages. Handled in #68.
- 0119: subgroup reduction variant: nothing an author writes changes. The skill names no kernel lowering detail that moved, so no edit. Handled in #68.
- 0121: fuse group dispatch counts: references/host.md names the group count. No fuse report fixture exists in packages. Handled in #68.
- 0122: portable fuse origin: the check found no caller to migrate and no text that the pin makes false. Handled in #68.
- 0123: f64 module constants: the module-constant text in references/language.md, and a tsserver test for the hover `const TAU: f64` and the single TS8036 on `exp(f64(2))`. Handled in #68.
- 0124: the debug launch step budget: the MCP `run` tool starts an entry (or a helper without arguments) through `startDebugSessionFromConfig` with `maxSteps`, and `resolveInvocation` is retired. A helper called with positional arguments keeps `startDebugSession` and `resolveBindings`, since a launch configuration has no `args`. New tests: a runaway entry ends with "reached 1000 statements", and an invalid budget is refused. This repository has no debug adapter code to change: Run Entry uses `compileModule`. docs/agents.md §3.4 and docs/design.md §5 follow. Handled in #68.
- 0125: optional empty bindings: a new `solid.shade.ts` fixture with its view, a host call without a binding, and an assertion that `fs(canvas)` with missing required bindings is TS2554. Handled in #68.
- 0126: the pure shader alias: two model tests: an alias keeps the target's entries, unused binding and uncalled helper as a direct compile does, and a mistake in the target is reported at the target's uri and line. Handled in #68.
- 0127: bare uniforms on WebGL: the MCP fixture that expected a backend refusal now uses `texture1d` (TS8015), and a new test checks that BARE_UNIFORM compiles clean with `tint_block_` in its GLSL. Handled in #68.
- 0128: fuse scratch report: references/host.md names the metrics and what a missing value means. No fuse report fixture exists in packages. Handled in #68.
- 0129: failure propagation through queued calls: references/host.md says how a failure reaches later calls and how to recover. Handled in #68.
- 0130: stage attributes: the skill's references show them. The TS1206 filter lives in the compiler, and the FALSE_POSITIVE_CODES test passes. Every shader literal in the fixtures moved to the current attribute forms with `tshc migrate`. Handled in #68.
- 0131: numerics removed: the skill and the docs name no numerics(...), numerics option or TS8078. No work. Handled in #68.
- 0135: entry IO inferred from the WGSL: references/language.md says every IO field carries a location or a builtin. The fixtures use `location<0, vec4>` and `builtin<"position">`. Handled in #68.
- 0136: every for loop is counted and an entry may return a value: references/language.md follows. Handled in #68.
- 0137: the qualifier before the parameter: no work. `@inout` and `@out` are refused at this pin (change 0142, TS8073), the skill says so, and the editor's `&` inlay hint went with them (inlay.ts removed, `provideInlayHints` answers an empty list, docs/design.md §3 and §6 follow). Handled in #68.
- 0143: go to definition on a built-in name: the plugin build writes `lib.typeshade.d.ts` from the bundled `SHADE_DTS`, the plugin passes its uri as `ambientLibUri`, and a tsserver test shows go to definition on `mix` landing on its declaration there. The plugin factory moved to `plugin.ts` so the web bundle carries no `node:` import. docs/design.md §3 follows. Handled in #68.
- 0150: `select` evaluates all three arguments left to right and `?:` one arm: SKILL.md and references/language.md. Handled in #68.
- 0156: the optimizer makes no refused constant: references/language.md and the TS8003 row of references/diagnostics.md follow. Handled in #68.
- 0159: `number` and `boolean` written as types. It was not in the proposal's downstream list, which names this repository. references/language.md and the skill's type tables no longer call them refused: `boolean` is `bool`, and `number` takes its width from its uses. The TS8002 rows drop them. Handled in #68.
- 0160: a union of GPU types is a value with a tag. references/language.md has a section on unions (the narrowing forms, the tag from the value written, the refusals that stay) and references/diagnostics.md lists the `TS8002`, `TS8003` and `TS8099` causes. The skill never named the refusal. Handled in #70.
- 0161: a base-typed value holds a subclass. It was not in the proposal's downstream list. references/language.md says a method call through the base runs the body of the value's own class, direct where the class is known and a branch on a tag where it is not. The TS8003 row of references/diagnostics.md drops the derived-class refusal. Handled in #68.
- 0162: a function is a value: held, chosen, returned, stored in a fixed-size array or a field, and called by a branch on a tag. references/language.md says so, with the refusals the pin keeps (a binding, an entry parameter, `===`), and references/host.md keeps "takes no function" for a host helper. Handled in #70.
- 0163: recursion on an explicit stack. It was not in the proposal's downstream list. references/language.md says a function may call itself and that the compiler unrolls known depth and uses an explicit stack otherwise. The TS8031 row of references/diagnostics.md says only a cycle with no written result type is refused. Handled in #68.
- 0164: a host call may omit a trailing parameter with a constant default. references/host.md says which defaults a host call fills and which stay required, and references/language.md points to it. Handled in #70.
- 0165: an object type literal stands wherever a type stands. references/language.md says one struct is made for each field set, and the type table of SKILL.md names it. Handled in #70.
- 0166: an interface value that declares a method. It was not in the proposal's downstream list. references/language.md says an interface that declares a method works the same way as a base class, by a tag. Handled in #68.
- 0168: constants written in place compile (a crossed clamp, a division by a constant zero, a shift past the width): references/language.md, with the TS8003 row corrected. Handled in #68.
- 0169: a module constant or variable with a run-time value: references/language.md follows. Handled in #68.
- 0177: mip levels of a runtime texture: references/host.md covers `device.texture()` mip options, `generateMipmaps`, `view()`, `device.sampler()` mip filter and clamps, and `read({ mipLevel })`. Handled in #68.
- 0178: GLSL uniform struct blocks: references/host.md says how a WebGL2 host binds the per-binding block and names `glslBlock` in the `reflect()` fields. No GLSL block fixture existed in packages. Handled in #68.
- 0179: the compiler entry for a Node consumer: the skill's compile() and reflect() text imports from `typeshade/compiler`. Handled in #68.
- 0184: host view doc comments read like a library: references/host.md and the hover assertion under 0108. Handled in #68.
- 0186: compressed texture blocks: references/host.md gains the compressed texture bullet and `device.textureCompression`. Handled in #68.
- 0187: compact shader text in production: no work. The editor reads the ambient library and never the emitted text. Handled in #68.
- 0189: `select` and `?:` initializer inference: the literal-typing bullets in references/language.md. Handled in #68.
- 0138: the host resources `array()`, `zeros()`, `uniform()` and `Buffer` replace `resident` and `Resident`: the tsserver fixtures use them and the views the pin writes, the skill's host and fuse text names `Buffer` with `set()`, `read()` and `dispose()`, and the history entries of this file that named the removed handle say what it was at that pin. Handled in #68.
- 0142: objects are references and `@inout` and `@out` are refused (TS8073): the skill says so, the REFERENCES fixtures of the plugin and the MCP server show a function that writes the caller's object, the hover tests assert the compiler's new text, and the `&` inlay hint is removed with `inlay.ts` and its tests. Handled in #68.
- 0174: `createRuntime()`, `runtime()` and `Runtime` go, and a `Device` loads and draws: `src/webview/canvas.ts` opens `createDevice({ prefer: ['webgpu'], programs })`, and references/host.md teaches the `Device`. The Canvas bundle grows from 413 KB to 436 KB: a device brings the kernel calls, and `scripts/build.mjs` leaves out its CPU and WebGL2 tiers, which the Canvas never asks for. Handled in #75.
- 0197: `@typeshade/prettier-plugin` formats a shader file: SKILL.md names it, says that it is not on npm yet and that it rewrites `1.` as stock Prettier does. The extension has no formatter, so it owes nothing. Handled in #75.
- 0198: the compiler moves to TypeScript 7.1. The desktop packages carry its native program and the web package its wasm build, which the plugin starts for the first shader and whose TS8081 it hides while it starts. `isTypeshadeSource` takes the text alone. No package here passes a `SourceFile` to the public API (searched on 2026-12-22, and the type check with 7.1.2 agrees). references/diagnostics.md gains the TS8081 row. Handled in #79.
- 0201: one hover format, and go to definition into the ambient library. The extension's part is
  items 7, 8, 9(b), 10 and 12 of "Go to definition": the desktop plugin passes
  `AMBIENT_LIB_FILE_TEXT` only when the file beside it holds that text, the web extension serves the
  file from the scheme `typeshade-ambient`, and a project that holds only that file builds no
  TypeShade service. The pin `20489de` holds typeshade#2736, #2750 and #2888. Handled
  in #83.

This adoption updates the compiler source pin and documentation. Publishing extension or npm
packages is a separate release; this record does not claim publication.

- 0204: the command is `typeshade`: the host-view fixtures of the plugin write its first line. The
  MCP server's comments and the skill left this repository with 0212, and at `6522b690` the skill
  names the `typeshade` command. Handled in the pull request of D8 step 3 of 0212.
- 0205: the skill's project-setup reference names the agent section and `tshc init`. The skill left
  this repository with 0212, and at `6522b690` it does not name them: work for
  `typeshade/typeshade`. No work here.
- 0207: the skill's language reference and the loop counter. The skill left this repository with
  0212, and at `6522b690` it has no sentence that says a counter needs `f32(i)`. No work here.
- 0212: the MCP server, the skill, the plugin and `docs/agents.md` left this repository, and the
  plugin imports `DocumentSync` and `SyncHost` from the pin. The marketplace file stays and points
  at the last commit that holds the plugin. Handled in the pull request of D8 step 3.
- 0210: one layout file for a shared bind group. No code: the pinned language service brings the
  `TS8023` text and the hover of `group<G, T>`. The skill's text on resources was to gain the
  layout file. The skill left this repository with 0212, and at `6522b690` it does not describe
  it: work for `typeshade/typeshade`.
- 0203: the lost-write warning `TS8082`. The skill left this repository with 0212, and at
  `d5224fd` it has the `TS8082` row. No code here: the pinned language service brings the
  warning. Handled in #94.
- 0209: host symbols (`declare function` and `extern<T>`): the pinned language service brings
  hover, completion and diagnostics. The preview's module now holds `externs`, so the
  reflection lists them under `requires` and Run Entry names the symbol it cannot run
  (`model.test.ts`). The Canvas shows the runtime's refusal of host shader text. The skill left
  this repository with 0212, and at `d5224fd` it does not describe the two forms: work for
  `typeshade/typeshade`. Handled in #94.
- 0211: `typeshade explain`: no editor feature is owed. The skill left this repository with
  0212, and at `d5224fd` it does not name the command: work for `typeshade/typeshade`.
- 0214: a function type on a module constant and a static field: no test here pinned the old
  `TS8020` sentence. Handled in #94.
- 0215: a constant names the length of an array: no code here, the pinned language service
  brings the hover. The skill left this repository with 0212: its text on arrays is work for
  `typeshade/typeshade`.
- 0216: an expression of written numbers has one value on every target: no text to correct here.
  The skill left this repository with 0212, and at `87313c7` its language reference already states
  the new value: work done in `typeshade/typeshade`. The same search of this repository's fixtures,
  tests and documents found no sentence that says a constant keeps its builtin call or rounds each
  `f32` operation, and every test passes at the pin. Handled in #96.
- 0193: the determinism report gains host rows (`hostDeterminism`). No code here: nothing in this
  repository reads a determinism report. The skill left this repository with 0212, and at `2727944`
  its references/host.md does not name `hostDeterminism`: work for `typeshade/typeshade`.
- 0217: in a module, a declared type name is the file's, also under a builtin type name. No code
  here: the pinned language service brings it, and every test passes at the pin. At `2727944` a
  search of the skill for "builtin type" and "wins over" found no sentence that says the old rule.
- 0218: `@pure declare function`. No grammar in this repository lists the attributes: the
  extension contributes no TextMate grammar, snippet or language configuration, and the plugin's
  semantic classifications give `@pure` the type of `@vertex`. The pinned language service brings
  the completion, the hover and `TS8028`, which the tsserver tests and the colour test of the
  electron suite now cover.
- 0221: a program compares two functions with `===`. A search of this repository's tests, fixtures
  and documents for "comparing function values" found nothing. At `2727944` the skill still says
  that `===` of two function values is `TS8002`, in references/language.md and in
  references/diagnostics.md: work for `typeshade/typeshade`.
- 0222: the warning `TS8083`. The skill left this repository with 0212, and at `2727944` it has the
  `TS8083` row. No code here: the pinned language service brings the warning.
- 0220, stages 1 and 2, and 0223: a production build of the Vite plugin ships less code and leaves
  out unread GLSL. This repository does not use the Vite plugin. The preview and the Canvas compile
  in the extension host and pass whole manifests from `packModule`, and the Canvas still leaves out
  the CPU and WebGL2 tiers (`scripts/build.mjs`). `docs/design.md` gives the new size of the Canvas
  bundle.
