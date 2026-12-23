# TypeShade for coding agents: an MCP server, a skill and a Claude Code plugin

Status: **proposal**, with all three built and tested in the pull request that adds this file,
and `@typeshade/mcp` on npm since 2026-09-23 (§6). The owner answered its open questions on
the same day, taking every suggestion (§8). The pinned compiler is the commit of `vendor/typeshade`, past TypeScript 7.1 since #79; before that it was `7f4317a9`, as in `docs/design.md`. Every claim about the compiler names the file it comes from,
and every claim about another tool names where it was checked, because the tools this document
compares move faster than the compiler does.

Related: `docs/design.md` (the editor: the tsserver plugin and the VS Code extension, whose
layering this document keeps) and the compiler's `docs/language-service-api.md` (the service all
of them adapt).

## 0. The question this answers

A coding agent editing a `"use typeshade"` file needs what a person in the editor has: the real
errors, the compiler's types, the generated code. It does not get them from the tools an agent
already has. An agent that reads diagnostics from a plain TypeScript language server sees what an
unhelped editor sees, which on the compiler's six examples is 58 errors, every one of them false
(`docs/design.md` §1.3). The obvious next question is whether a TypeScript language server
exposed over MCP already solves this. It does not, and the reasons decide the design.

### 0.1 What exists

Checked on 2026-09-23 by reading each project's source and, where marked, running it.

| Tool                                                                   | What it is                                                                                                                                                                   | TypeShade-aware?                                                        |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Claude Code's own `LSP` tool, fed by plugins such as `typescript-lsp`  | A built-in tool (definition, references, hover, symbols, call hierarchy) plus diagnostics pushed after each edit; `typescript-lsp` runs `typescript-language-server --stdio` | Only with the tsserver plugin loaded (§0.2)                             |
| [Serena](https://github.com/oraios/serena)                             | Symbol-level tools over language servers; installs its own TypeScript and `typescript-language-server`                                                                       | No: its initialization options are fixed                                |
| [lsmcp](https://github.com/mizchi/lsmcp)                               | LSP over MCP, TypeScript presets (`typescript-language-server`, `tsgo`)                                                                                                      | Possibly, through `initializationOptions` (read in the source, not run) |
| [cclsp](https://github.com/ktnyt/cclsp)                                | LSP over MCP for Claude Code                                                                                                                                                 | Possibly, through per-server `initializationOptions` (read, not run)    |
| [mcp-language-server](https://github.com/isaacphi/mcp-language-server) | A Go bridge from any LSP server to MCP                                                                                                                                       | No: its initialization options are fixed; dormant since mid 2025        |
| TypeScript 7 (`tsc --lsp --stdio`)                                     | The native compiler's own language server                                                                                                                                    | No: it has no plugin support at all, and no tsserver                    |

### 0.2 The plugin would make most of them TypeShade-aware

All of the bridges except TypeScript 7's end in tsserver, and tsserver loads plugins two ways:
the ones listed in a project's `tsconfig.json` under `compilerOptions.plugins`, and the ones
`typescript-language-server` passes with `--globalPlugins`, from its
`initializationOptions.plugins`. The second was run while writing this, with this repository's
built plugin, `typescript-language-server` 6.0.0 and TypeScript 5.6.3, over three of the server's
test shaders:

| Shader                               | Without the plugin                                                               | With it                                                        |
| ------------------------------------ | -------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `clean.shade.ts`, nothing wrong      | 6 diagnostics, all false (`TS1206` on the decorators, `TS2304` on `f32`, `vec4`) | 0                                                              |
| `gradient.shade.ts`, nothing wrong   | 8, all false                                                                     | 0                                                              |
| `broken.shade.ts`, two real mistakes | 6: one real, five false                                                          | 4, the same four `check` reports, `typeshade(8004)` among them |
| hover on `vec4(...)`                 | `any`                                                                            | the constructor's signature and documentation                  |

So once `@typeshade/tsserver-plugin` is installable, one line in a project's `tsconfig.json` (or
the language server's own plugin list) gives every tsserver-based tool, Claude Code's `LSP` tool
among them, the answers `docs/design.md` §3 maps.

Three things keep that from being the whole answer today. The plugin is not on npm
(`docs/design.md` §7), so there is nothing to name. The TypeScript versions need care:
TypeScript 7 has no tsserver at all, so the language server has to run a TypeScript 5 or 6 beside the
7.1 that the compiler asks. `typescript-language-server` 6 ran 5.6.3 here through its `tsserver.path`
option, although its README now asks for TypeScript 6. And each agent wires a language server in its own way (a Claude Code
plugin's `lspServers`, Serena's configuration, lsmcp's), while one MCP server works in Claude
Code, Codex, Cursor, Gemini CLI and VS Code alike.

### 0.3 What no language server carries

The LSP-shaped half of the service is only half of what an agent needs. The rest has no LSP
request at all, which is the same finding `docs/design.md` §4 made about the preview panel:

- the emitted WGSL and GLSL, and whether an emitter refuses the module;
- the reflection: bind groups, uniform layouts with byte offsets, entry points;
- the determinism report;
- a run of one function on the CPU, with the compiler's own interpreter;
- the vocabulary, looked up by name rather than by position.

**Decision: an MCP server, as a third adapter over the same `TypeshadeLanguageService`, and the
tsserver plugin in `tsconfig.json` as the LSP route once the plugin is published.** The two are
not alternatives: the plugin gives an agent's LSP tool correct answers where one runs, and the
server gives every agent, in every client, the answers only TypeShade has.

## 1. Where it lives

In this repository, as `packages/mcp-server` (`@typeshade/mcp`), for three reasons. The
compiler's `docs/language-service-api.md` §1 puts the adapters here and keeps the service
editor-neutral. The server bundles the pinned compiler exactly as the plugin does, through the
same three specifier mappings (`tsconfig.base.json`, `scripts/build.mjs`,
`vitest.config.mts`), so a pin bump moves both at once. And it reuses the plugin's
`DocumentSync` (§3), which is the part of the plugin that took the longest to get right.

It adds no dependency to the compiler, which keeps the compiler's near-zero-dependency rule
(its `AGENTS.md`) intact: the MCP SDK and zod are the server's own dependencies, not anything
the compiler ships.

## 2. The tools

| Tool         | Answer                                                                                                      | Source                                                            |
| ------------ | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `check`      | Diagnostics for a file, several, every shader under a directory, or source text                             | `getDiagnostics`, then `compile()`'s `BACKEND` diagnostics (§3.1) |
| `compile`    | WGSL, GLSL ES 3.00 (both stages), reflection, determinism report, of a shader and what it imports           | `compile()` with a `readDocument`, `reflect()`                    |
| `hover`      | The compiler's type and the documentation                                                                   | `getHover`                                                        |
| `definition` | Where a name is declared, or that it is part of the language                                                | `getDefinition`, then the vocabulary                              |
| `references` | Every use across the workspace's shaders                                                                    | `getReferences`, over every shader under the roots                |
| `outline`    | Structs, resources with their slots, functions, entries, each with its type                                 | `getDocumentSymbols`, with `getHover` for each type               |
| `docs`       | A name's sentence and every overload; a name from another shading language, corrected; the whole vocabulary | `TYPE_DOCS` and the five other tables, `SHADE_DTS`                |
| `run`        | One function's result at f32 or f64, with the lines it logged and breakpoint stops that list every local    | `typeshade/debug` (§3.4)                                          |

Three conventions hold for every tool, and each is there for the model reading the answer.

- **Positions are one-based, and a symbol can stand in for a column.** A model reads line numbers
  off a file viewer that numbers from one, and it names an identifier far more reliably than it
  counts columns, so `{ "line": 13, "symbol": "tint" }` is the usual shape. A symbol that is not
  on the line is an error that quotes the line, so the next attempt can be right.
- **Answers are text shaped like compiler output.** `error TS8004 [typeshade] a.shade.ts:5:13`, the
  message, the line with a caret under the span. The source is printed beside the code because
  TypeShade's codes overlap TypeScript's from 8001 to 8039 (`docs/design.md` §3).
- **A mistake the agent made is a tool result, not a protocol error.** A path outside the
  workspace, a missing function, arguments of the wrong shape: each comes back with `isError`
  and a sentence, because clients show protocol errors to the person and tool results to the
  model, and only the model can fix the call. Anything else that throws is labelled as the
  server's own fault, so a model does not rewrite a correct shader to work around it.

Every tool is annotated read-only; nothing in the server writes a file.

## 3. Decisions inside the server

### 3.1 Diagnostics: the editor's, plus what only the emitters see

`check` returns what the plugin shows, and what `tshc check` prints, because it calls the
command's own function: `checkOpenDocument` (compiler `src/language-service/check.ts`), over the
server's service and its open documents. That is the service's merged list, TypeScript's
findings with the false positives filtered (`TS_DIAGNOSTIC_FILTERS`, compiler
`src/language-service/diagnostics.ts`) and one diagnostic where the two report one mistake, and
the front end's own. The service analyses with `emit: false` (compiler
`src/language-service/service.ts`), so it never meets an emitter that refuses a module the front
end accepted: a non-struct `uniform<vec4>` is valid TypeShade that the GLSL ES 3.00 emitter
refuses, as a `BACKEND` (`TS8015`) warning. So the check also runs `compile()` and adds its
`TS8015` entries. "No problems" then means what an agent assumes it means: the file emits. The
server assembled the same list itself until the compiler exported the function; two copies of
one check are two answers about one file as soon as either changes.

### 3.2 Files come from the disk, through the plugin's own sync

The plugin's `DocumentSync` keeps the TypeShade program in step with tsserver's snapshots, and
its three rules (`docs/design.md` §1.1) are exactly what a long-lived server needs too. The one
that matters most is the third: the service's host caches a shader it reached through an import
and never re-reads it, so an agent that edits `lib.shade.ts` would otherwise get stale answers
about `main.shade.ts`. The server feeds the same class from the disk instead of from snapshots: a
script version is a hash of the file's current text, read at most once per request. The test
`sees an edit to an imported shader from the file that imports it` pins it.

One service lives as long as the server, because the ambient lib is most of the cost of a
program (`docs/design.md` §1.3) and a long-lived service parses it once.

### 3.3 Which files it may read

The arguments are text a model wrote, possibly after reading text someone else wrote. So every
path resolves against the first root, is canonicalized with symbolic links followed, and is
refused unless it lands inside a root; the reader the service calls for an import applies the
same rule, and so does the one `compile` and `run` hand the compiler. The roots are the
directories given with `--root`; else the workspace folders the client reports through MCP
roots, asked for once the handshake completes and again when the client says they changed; else
the directory the client started the server in. Roots come before the working directory because
not every client starts a stdio server in the project, and a client that answers `roots/list`
has said where the project is.

### 3.4 Running a function: the debugger's engine, with a step budget

`run` uses `typeshade/debug`, the engine `docs/design.md` §5 gives the debug adapter, so a
result is the compiler's own reference, at f32 by default because that is what a GPU computes
(`docs/debugging.md` §5 decision 6 in the compiler). An unattended server must not be held by a
run that does not finish. The compiler bounds no loop's trips: a `for` may count to a runtime
value and a `while` is an open loop (typeshade/typeshade#209). Even when it capped each loop at
256 trips it did not cap their product: three nested loops of 256 compile clean and took 30.8 s
at the compiler's `bbf3eff`, and a fourth nest would take hours. So every run has a budget of
two million statements, which a real shader stays far below; the three nested loops reach it in
about 1.6 s and end with the engine's own sentence.

The budget is the compiler's. Compiler change 0124 adds `DebugLaunchConfig.maxSteps`, a positive
integer that `startDebugSessionFromConfig` checks before it starts the session and hands to the
engine unchanged; omitted, it means no budget. The pin `7f4317a9` carries it. So `run` makes the
adapter's one call, `startDebugSessionFromConfig`, with `maxSteps` in the launch configuration,
and no longer rebuilds an entry's call from `resolveInvocation` (§8, item 2). A helper with
positional arguments still resolves its bindings with `resolveBindings` and starts with
`startDebugSession`, since a launch configuration has no `args`. An invalid budget is the compiler's own `DebugConfigError`.

GPU-only intrinsics (derivatives, texture reads) have no CPU value, and the engine refuses them
unless stand-ins are asked for. The server keeps the engine's default and its reason, "a
plausible wrong number is the worst failure mode for a reference": `gpuStubs` is opt-in, and a
run that used a stand-in says which.

A helper takes positional arguments, checked against its parameters before anything runs, so a
`vec3` passed for a `vec2` is a sentence rather than a `NaN` in the result. An entry point takes
its inputs keyed by `builtin<"id">`, which is the launch configuration's own shape.

### 3.5 The vocabulary is the compiler's, and a foreign name is translated

`docs` reads the six documentation tables the service's hover and completions read, and the
signatures out of `SHADE_DTS`, so it cannot disagree with the editor and needs no change when a
builtin is added. What it adds is for the way models write shaders: they reach first for the
names they have read most, which are GLSL's and HLSL's. `FOREIGN_NAMES` maps 112 of
those to TypeShade's (`lerp` to `mix`, `gl_FragCoord` to `builtin<"position">`, `fmod` to the
`%` operator). The table began in this server and is the compiler's now (compiler
`src/compiler/ts/foreign-names.ts`), because the compiler's refusal of `lerp` names `mix` from
it. `docs` answers a foreign name with that refusal's own sentence (`foreignNameRemedy`,
"HLSL's lerp is mix here."), then the TypeShade name's entry, so the tool and the error say one
thing. A test holds the table to two rules, in the compiler and again here against the server's
lookup: every target is a name the tables have, and no source is one, since the tables are
asked first and such an entry could never be reached. Anything else gets the nearest names by
edit distance.

### 3.6 The SDK, and what the bundle carries

`@modelcontextprotocol/server` 2.0.0: the v2 line has been the stable one since 2026-07-27 and
v1 is in maintenance. The SDK, zod and `typescript` are the package's dependencies, installed by
npm beside it. `typescript` is 7.1.2, the exact version the compiler asks, and npm installs its
native program for the machine as an optional dependency of it. The bundle holds only the compiler
and this repository's code, both under the Apache 2.0 `LICENSE` and `NOTICE` the publish copies in
beside the manifest (§6). It is an ES module of 4.5 MB: TypeScript 7.1 is an ES module, and Node takes
one through `require` only from 20.19, while the package runs from Node 20.16. Its handshake
reports the compiler it carries, as the vendored `package.json` version and the submodule's
commit, because a model told which language it is talking to can tell a language change from
its own mistake.

The first version bundled the SDK and zod as well, which left `typescript` the only dependency.
It stopped when the package was prepared for npm. The SDK's own build inlines ajv, ajv-formats,
fast-uri, fast-deep-equal and json-schema-traverse without their license texts, and fast-uri's
BSD license asks for its notice in every redistribution, so a bundle of it would republish that
code without the notices. Installed by npm, each package arrives as its own publisher shipped it.
The cost was measured, three runs each through a raw stdio client: the handshake takes 420 to
471 ms against 358 to 381 ms bundled, and no tool call moves. The SDK is pinned exactly, so what
`npx` starts is the SDK the tests ran; zod takes a caret range inside the SDK's own, so npm
installs one copy for both.

## 4. The skill

`plugins/typeshade/skills/typeshade/SKILL.md` teaches the language to an agent in the
[Agent Skills](https://agentskills.io) format, which Claude Code, Codex, Cursor and Gemini CLI
all read. It uses only the portable fields (`name`, `description`), so the directory can be
copied into any of them as it is.

It is short where the compiler's documentation is long, and it spends its words on what an agent
gets wrong: the GLSL or HLSL name for a builtin, a string passed to `console.log`, a loop spelled
the way another language needs it, an entry's missing return annotation, the integer literal
rule. It says to run `check` after every edit and how to use the other tools, and it keeps
working without the server.

**Every `"use typeshade"` block in the skill compiles.** `skill.test.ts` extracts each one and
compiles it against the pinned compiler, the way the compiler's own
`src/compiler/ts/doc-snippets.test.ts` holds its documentation; a block meant to fail names its
expected code and must produce exactly that. A block that `// name.shade.ts` headers split into
files is one program, compiled from its last file with the others read through `readDocument`,
which is how that test reads a multi-file example too. So the pull request that moves the pin
fails when the language moves under the skill, which is the moment to rewrite it.

The same suite holds the skill's two tables to their sources: the GLSL and HLSL names in
`SKILL.md` must translate exactly as the server's `docs` tool translates them, and
`references/diagnostics.md` must list every code in the compiler's `src/compiler/ts/codes.ts`,
by the name it has there. Its first run caught one mistake already: an example local named
`smooth`, which WGSL reserves (`TS8068`).

One formatting rule follows from that. Prettier formats the TypeScript inside Markdown code
blocks, and TypeShade is not TypeScript to a formatter: it rewrote `"use typeshade"` as
`'use typeshade';` and `vec3(0.)` as `vec3(0)`, which turns a float into an integer-written
literal. So `.prettierrc.json` turns embedded formatting off for the skill's Markdown, and the
suite fails on a shader block whose directive has been rewritten, instead of skipping it.

## 5. The Claude Code plugin

`.claude-plugin/marketplace.json` makes this repository a marketplace with one plugin,
`plugins/typeshade`, which carries the skill and the server:

```text
/plugin marketplace add typeshade/vscode-typeshade
/plugin install typeshade@typeshade
```

Both manifests and the skill pass `claude plugin validate` (Claude Code 2.1.280), and the
plugin installs from a local checkout of the marketplace: `claude plugin details` counts one
skill and one MCP server, about 230 tokens loaded into every session and about 5,000 when the
skill is used. The skill works as soon as the plugin is installed, and so does the server entry
(`plugins/typeshade/.mcp.json`), which runs `npx -y @typeshade/mcp`. With 0.1.0 on npm (§6),
`claude mcp list` reports it as connected, in a Claude Code configuration that installed the
plugin from this repository on GitHub (checked on 2026-09-23). A local build registered with
`claude mcp add` (`packages/mcp-server/README.md`) is the way to try a change before it is
released.

**No language server in the plugin, yet.** A plugin can declare one (`lspServers`), and §0.2
shows what it would run. It waits for three things: `@typeshade/tsserver-plugin` on npm, so there
is a package to load; the TypeScript version question of §0.2; and a way to live beside the
official `typescript-lsp` plugin, since both would claim `.ts` files. Until then, a project that
installs the tsserver plugin itself can name it in `compilerOptions.plugins` and get the same
effect in every tsserver-based tool, with no plugin change at all.

## 6. Publishing

**Removed by compiler change 0212 (D8 step 1): this repository has no `publish-mcp.yml`, and
nothing here publishes `@typeshade/mcp`.** The package moves to `typeshade/typeshade`, whose
`publish.yml` will publish it. Push no `mcp-v` tag here: a tag on an old commit would still run the
old workflow, while npm still names it as a trusted publisher. The rest of this section records how
versions 0.1.0 to 0.2.0 were published.

**Decided 2026-09-23: `@typeshade/mcp` publishes before the compiler's 0.1.0** (§8, item 1).
Unlike the tsserver plugin, it does not have to wait for the compiler: the bundle carries the
compiler, and its dependencies are all on npm. The other two packages stay private.

**Published 2026-09-23:**

- **0.1.0**, from the release `mcp-v0.1.0`
  ([run 35847533779](https://github.com/typeshade/vscode-typeshade/actions/runs/35847533779)).
- **0.1.1**, the compiler at `eb0dde6`, from the pushed tag `mcp-v0.1.1`
  ([run 35851490904](https://github.com/typeshade/vscode-typeshade/actions/runs/35851490904)),
  the first run of the tag trigger.

**Published 2026-12-23:**

- **0.2.0**, the compiler at `6cc14c4e`, from the tag `mcp-v0.2.0` on `8590d7ea`
  ([run 51243994339](https://github.com/typeshade/vscode-typeshade/actions/runs/51243994339)), the
  first version that trusted publishing uploaded. The package on `main` has other contents under
  the same version since #79, so the next release needs a new version.

Each carries an SLSA provenance attestation that `npm audit signatures` verifies.

`.github/workflows/publish-mcp.yml` published them, in the shape `docs/design.md` §7 sets for this
repository's npm packages, after the compiler's own `publish.yml`:

- **A pushed tag `mcp-v` and the version is the trigger**, `mcp-v0.1.1` for the version in
  `packages/mcp-server/package.json`. `git push origin mcp-v0.1.1` starts it, and so does a
  GitHub release created on the web with a new tag, since that pushes the tag. The release
  itself is not a trigger, so the two never start two runs. 0.1.0 went out under the earlier
  trigger, a published release.
  - The `tags: ['mcp-v*']` filter starts the workflow for this package's tags only. The
    extension's publish workflow (PR 5) needs a prefix of its own.
  - **The tagged commit must be on `main`**, so a tag on an unreviewed branch cannot publish.
    A tag whose version does not match fails as well. Both checks run before anything is packed.
  - Pushing a tag is publishing, so a tag ruleset that limits who may create `mcp-v*` is the
    other half of the guard. Only the owner can set it.
- **The gate runs again**, by calling `ci.yml`, because npm forbids republishing a version.
- **The tarball is tested as a user gets it.** A `pack` job builds, copies the root `LICENSE`
  in beside the manifest, and packs. It installs the tarball into an empty directory with the
  dependencies npm resolves for it, and runs `server.test.ts` against that installed copy
  (`TYPESHADE_MCP_BIN`).
- **The job that can publish runs no dependency code.** The `publish` job is the only one with
  `id-token: write`. It installs nothing, and uploads the tarball `pack` tested with
  `npm publish --provenance --access public`.
- **Trusted publishing is the credential, and the token is the fallback.** npm tries trusted publishing first
  and falls back to the token in `.npmrc` without a word, so a publish log cannot show which one
  published. Trusted publishing authenticates this repository since 2026-12-23 (below).
- **A manual run never uploads.** `workflow_dispatch` runs every step and ends in
  `npm publish --dry-run`. npm refuses a dry run of a version it already has, so dispatch it on
  the branch that bumps the version. npm exchanges the `id-token` before it looks at
  `--dry-run`, and the dry run holds no token, so it also says whether trusted publishing
  authenticated it, with the registry's reason in a warning when not.

**What the owner does, because nobody else can.** npm lets a trusted publisher be registered
only for a package that already exists (`npm trust` says so in as many words), so the first
release needs a token:

1. Create an npm granular access token with **Read and write** on the `@typeshade` scope (or on
   all packages) and **Bypass two-factor authentication** on. A token for the package alone
   cannot exist before the package does. Put it in the Actions secret `NPM_ACCESS_TOKEN`: the
   organization's secret of that name reaches this repository, and a repository secret of the
   same name would take precedence.
2. Publish a GitHub release tagged `mcp-v0.1.0` on the commit to release (the trigger at the
   time). npm tries trusted publishing first and, with no publisher registered, falls back to
   the secret.
3. On `https://www.npmjs.com/package/@typeshade/mcp/access`, register a trusted publisher:
   GitHub Actions, organization `typeshade`, repository `vscode-typeshade`, workflow
   `publish-mcp.yml`, no environment. Under allowed actions, let it publish directly: npm always
   allows `npm stage publish`, and the workflow runs `npm publish`. Registering a publisher
   needs two-factor authentication on the account, which npm offers to set up on the spot. Publishing
   access can move to the stricter option, which refuses such tokens, since 0.2.0 went out through
   the publisher (below). The compiler's `RELEASING.md` §0 walks the same screens for `typeshade`.

Steps 1 and 2 were done on 2026-09-23. The first attempt was refused with
`E403 ... granular access token with bypass 2fa enabled is required to publish packages`, since
that token did not bypass 2FA, and nothing was uploaded. A token that does, put in the same
secret, and a re-run of the failed job published the same tested tarball. Step 3 was done the
same day, after 0.1.1, so 0.1.1 went out on the token as well.

**Trusted publishing authenticates this repository since 2026-12-23.** The publisher registered in
September never did: npm answered `POST 404`, `OIDC token exchange error - package not found`, for a
package that exists, in the dry runs of 2026-09-23 and 2026-12-23. The publish of 0.2.0 then fell back
to the token, and npm refused that with `E404` on the `PUT`. The owner registered the publisher
again on npmjs.com, with the same fields, and a re-run of the publish job alone uploaded the tested
tarball. Inferred, not confirmed: the September registration did not match the
[immutable OIDC subject](https://github.blog/changelog/2026-04-23-immutable-subject-claims-for-github-actions-oidc-tokens/)
of a repository created after 2026-07-15 ([npm/cli#9969](https://github.com/npm/cli/issues/9969)),
and a new registration does. So when the exchange answers `package not found`, register the
publisher again before anything else.

npm shows a new version some minutes after the publish job ends: the version first, and its
tarball about five minutes later for 0.2.0. An install in between ends with `E404`.

**Which credential published a version is in the registry.** Each version in
`https://registry.npmjs.org/@typeshade%2fmcp` has an `_npmUser`. For 0.1.0 and 0.1.1 it is the
account that owns the token. 0.2.0, which trusted publishing uploaded, has `GitHub Actions`
there, with a `trustedPublisher` entry.

The secret is the organization's, and the compiler's workflow reads it too. Delete it only once
both packages publish through trusted publishing.

**The token has a deadline: January 2027.** `@typeshade/mcp` does not need it any more. It
matters for a first release of a new package, and for the compiler until a release of it goes out
through trusted publishing. In CI nobody can type a one-time password, so the token has to bypass two-factor
authentication, and npm is retiring such tokens.

- Since 2026-07-31 such a token needs an interactive 2FA challenge to change a package's access,
  maintainers or trusted publishers.
- From January 2027 it can no longer publish at all
  ([GitHub changelog](https://github.blog/changelog/2026-07-31-restricting-npm-bypass-2fa-granular-access-tokens/)).
- The first run of this workflow printed npm's notice of it.

Staged publishing, where a maintainer approves each release with 2FA before it goes live
(`npm stage publish`, npm 11.15.0 or newer), also needs a package that exists. So it can follow
the first release but not replace the token for it. A trusted publisher limited to staging, with
the publish step switched to `npm stage publish`, would make every later release wait for that
approval.

## 7. Measured

On this container, through the packed 0.1.0 tarball installed into an empty directory (so with
the SDK, zod and TypeScript 5.9.3 as npm resolved them) and a raw stdio client, three runs:

| What                                      | Time           |
| ----------------------------------------- | -------------- |
| Start to the end of the handshake         | 404 to 444 ms  |
| First `check` (builds the program)        | 151 to 175 ms  |
| The same `check` again                    | 7 ms           |
| `check` of a second file                  | 18 to 20 ms    |
| `hover`                                   | 12 to 15 ms    |
| `compile` to WGSL and GLSL                | 6 to 7 ms      |
| `run` of a fragment entry                 | 8 ms           |
| First `docs` (parses the ambient lib)     | 40 to 46 ms    |
| `run` that reaches the two-million budget | 1.56 to 1.66 s |

## 8. Open questions

The owner took every suggestion on 2026-09-23, so these are kept as a record of what was decided
rather than a list of what is waiting.

1. ~~**Publish `@typeshade/mcp` before the compiler's 0.1.0?**~~ **Decided 2026-09-23: yes.** It
   bundles the compiler and depends on nothing unpublished, and the plugin's server entry was
   inert until it existed. §6 is how, and 0.1.0 was published the same day.
2. ~~**Should `startDebugSessionFromConfig` take `maxSteps`?**~~ **Decided 2026-09-23: yes, as
   an issue on the compiler**, filed as
   [typeshade/typeshade#215](https://github.com/typeshade/typeshade/issues/215), and implemented
   as compiler change 0124, which the pin `7f4317a9` carries. `run` makes the adapter's one call
   with the budget in its launch configuration (§3.4).
3. ~~**A call across two shader files reports `TS8004` at this pin**~~, from the service and from
   `compile()` alike: both analyse one file, and the compiler's multi-file form,
   `compileTsSources`, is not on its public surface (`src/__api__/surface.md` does not list it).
   **Decided 2026-09-23: report what they report.** The server is an adapter, and the fix belongs
   to the compiler. **The compiler made that fix in proposal 0022**: a shader file imports what
   another exports, the service analyses a document as the entry of its program, and `compile()`
   reads each import through a `readDocument` hook. `check` answers for the program with no
   change here; `compile` and `run` pass a `readDocument` over the workspace, under §3.3's rule,
   print a mistake in an imported file at that file, and take a `run`'s breakpoints as lines of
   the file named. A name the imported file stops exporting is the compiler's `TS8072`, which
   TypeScript's `TS2305` merges into.
4. ~~**A hook that checks every edited shader without being asked?**~~ A plugin can run a command
   after each `Edit` or `Write`. **Decided 2026-09-23: not yet.** Only after the package is on
   npm, and only if the skill's instruction to call `check` turns out not to be followed. A hook
   that starts `npx` on every edit costs a process per keystroke-sized change.
5. ~~**The language server in the plugin** (§5).~~ **Decided 2026-09-23: later**, when
   `@typeshade/tsserver-plugin` is published, as a separate plugin, so a user of the official
   `typescript-lsp` plugin can choose.

Last updated: 2026-09-28
