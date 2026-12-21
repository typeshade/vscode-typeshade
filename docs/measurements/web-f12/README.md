# Can VS Code for the Web open an ambient declaration file that is not in the workspace?

Measurement for compiler change 0201 (`typeshade/typeshade`, `changes/0201-one-hover-format.md`),
section "Go to definition (F12)", item 9 (the web build), with amendment 8 (a `tsconfig.json` beside
the file). It follows [`../web-plugin-load/README.md`](../web-plugin-load/README.md) and reuses its
method: `@vscode/test-web`, Playwright, the machine's Chromium, a mounted folder and a test module.

The measurement used a stand-in declaration file and a stub plugin. It used no compiler text and no
code of `packages/`. `vendor/typeshade` was not moved (the submodule was not checked out; the
proposal was read from `typeshade/typeshade` at `8e02c83`, `changes/0201-one-hover-format.md`).

Date of the run: 2026-12-21.

## Answer

**Candidate (b) works. Candidate (a) does not.**

- **(a) fails.** The plugin answers `readFile` and `fileExists` for the ambient path from memory.
  The web TypeScript server accepts the file and returns the right location (line 21, column 18).
  VS Code then cannot open the location, because the web TypeScript client maps the path to a URI
  and the workbench has no file system provider for that URI. The four paths that were tried all
  fail (table below). The one path that opens (`untitled`) opens an empty file at line 1.
- **(b) works.** The extension registers a read-only `FileSystemProvider` for the scheme
  `typeshade-ambient`. F12 (`editor.action.revealDefinition`) opens `typeshade-ambient:/lib.typeshade.d.ts`
  at line 21, the line of the declaration. The TSDoc shows in the hover of the opened file. The plugin
  needs no `readFile` or `fileExists` override: the web TypeScript server read the file through the
  provider.
- **The opened file shows no diagnostics in (b), with or without a `tsconfig.json`.** This is not
  a result of the `tsconfig.json`. The TypeScript extension reports no semantic diagnostic for a
  scheme that is not a workspace scheme (below). So the default-lib duplicates do not show in (b).
  The `tsconfig.json` can be served the same way: the web TypeScript server read it through the
  provider. Its effect is not observable in (b). In a control (the same file inside the workspace),
  the duplicates show, and the `tsconfig.json` removes them.

No third design was tried. Do not read this as proof that a TypeScript 7 host (change 0198) behaves the same: only TypeScript 6.0.3 in VS Code 1.151.1 was measured.

## Versions

| Part                         | Version                                                                                                                                                                                                    |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| VS Code web build            | 1.151.1, stable, commit `5333c1dd678257d8b3d71cbd683e0923ad2d3d0d` (`vscode-web.tar.gz` sha256 `dea6c1c09c46ec1223fff110a5c0a87bb154cbad8cf18a30f1ab10c01f1988d7`, equal to the update API's `sha256hash`) |
| `@vscode/test-web`           | 0.0.81                                                                                                                                                                                                     |
| TypeScript in that build     | 6.0.3 (the stub plugin's `create()` logs `ts 6.0.3`)                                                                                                                                                       |
| typescript-language-features | 10.0.0                                                                                                                                                                                                     |
| Playwright / browser         | playwright 1.66.1 (from test-web), driving Chrome for Testing 158.0.8127.88 (`/opt/pw-browsers/chromium`, revision 1243, through a symlink shim)                                                           |
| Node                         | v22.23.5                                                                                                                                                                                                   |
| Repository                   | `vscode-typeshade` `main` at `d375abe`; `vendor/typeshade` pin `7f4317a` (not checked out, not moved)                                                                                                      |

## How the web client maps a path to a URI (read from the shipped bundle)

`extension.js` of typescript-language-features, `toResource(filepath)`, with project-wide
IntelliSense on web (quoted, shortened):

```js
if (filepath.startsWith('/lib.') && filepath.endsWith('.d.ts'))
  return Uri.joinPath(extensionUri, 'dist', 'browser', 'typescript', filepath.slice(1));
let m = filepath.match(/^\/([^\/]+)\/([^\/]*)\/(.+)$/); // /<scheme>/<authority>/<path>
if (m) return Uri.parse(m[1] + '://' + (m[2] === 'ts-nul-authority' ? '' : m[2]) + '/' + m[3]);
```

So a path that the plugin returns is `/<scheme>/<authority>/<path>`. The authority `ts-nul-authority`
means "no authority". The root `/lib.*.d.ts` goes to the TypeScript extension's own folder.

The schemes for which the extension reports **semantic** diagnostics (`hasCapabilityForResource`,
the function `_7()` of the same bundle):

```js
function _7() {
  let e = [
    vN /* untitled */,
    S0 /* walkThroughSnippet */,
    G0 /* vscode-notebook-cell */,
    C6 /* vscode-chat-code-block */,
  ];
  return ft() /* web */
    ? [...(workspace.workspaceFolders ?? []).map((f) => f.uri.scheme), ...e]
    : ['file', ...e];
}
```

## What was run

Everything is in this directory. `make-ext.mjs <variant> [tsconfig]` generates `$WORK/ext` (a web
extension with `"browser": "./extension.js"`, `contributes.typescriptServerPlugins` and the stub
plugin under `node_modules/typeshade-web-f12-plugin/`) and `$WORK/folder` (the mounted workspace:
`a.ts` with `bar(1);`). `tests/index.js` runs in the extension host after the workbench is up.

- The **stand-in file** (`LIB_TEXT` in `make-ext.mjs`, 935 characters): the line
  `/// <reference no-default-lib="true"/>` first, TSDoc on each of `foo`, `bar`, `baz`, and three
  declarations that give errors where the default library is loaded: `declare const NaN: number;`
  and `declare const Infinity: number;` (the default library declares both: TS2451) and
  `declare const Sentinel: NoSuchType;` (TS2304, an error of its own, so that a file that is checked
  shows at least one diagnostic). `declare function bar` is on line 21.
- The **stub plugin** decorates `getDefinitionAtPosition` and `getDefinitionAndBoundSpan`. For `a.ts`
  it returns one fixed definition: the ambient path, the span of `bar`. In the variants that say
  "plugin answers", it also replaces `info.serverHost.readFile` and `info.serverHost.fileExists` for
  the ambient path (and for the `tsconfig.json` beside it, when asked) with answers from memory.
- The **test** polls `vscode.executeDefinitionProvider` for `a.ts` (position 0:1) until it answers,
  logs the location, tries `vscode.workspace.openTextDocument` on it, runs the real F12 command
  `editor.action.revealDefinition` from `a.ts`, reads the active editor (URI, line, text), asks the
  hover provider at `bar` in the opened file, and polls `vscode.languages.getDiagnostics` of the
  opened file for 25 s.

Setup (the proxy and the Chromium revision needed a shim, as in `web-plugin-load`):

```bash
export WORK=/path/to/empty/dir && cd $WORK && npm init -y && npm i @vscode/test-web@0.0.81
curl -sS https://update.code.visualstudio.com/api/update/web-standalone/stable/latest   # -> commit, url, sha256
C=5333c1dd678257d8b3d71cbd683e0923ad2d3d0d
curl -sS -L -C - --retry 20 --retry-delay 2 --retry-all-errors -o dl/vscode-web.tar.gz \
  https://vscode.download.prss.microsoft.com/dbazure/download/stable/$C/vscode-web.tar.gz
D=.vscode-test-web/vscode-web-stable-$C
mkdir -p $D && tar xzf dl/vscode-web.tar.gz -C $D --strip-components=1 && echo -n "vscode-web-stable-$C" > $D/version
# playwright 1.66.1 wants revision 1260, the machine has 1243: symlinks, no "playwright install"
mkdir shim-browsers && cd shim-browsers
ln -s /opt/pw-browsers/chromium_headless_shell-1243 chromium_headless_shell-1260
ln -s /opt/pw-browsers/chromium-1243 chromium-1260
```

One run (a variant, optional `tsconfig`), and all runs:

```bash
export WORK=... COMMIT=5333c1dd678257d8b3d71cbd683e0923ad2d3d0d PLAYWRIGHT_BROWSERS_PATH=$WORK/shim-browsers
docs/measurements/web-f12/run.sh b tsconfig     # test-web --browserType=chromium --headless --coi, one run
docs/measurements/web-f12/run-all.sh            # 10 runs; writes output/<variant>.txt
```

`output/<variant>.txt` holds the `[f12-test]`, `[f12-plugin]` and `[f12-ext]` lines of each run. The
Chromium process that test-web starts ends when the run ends. No server stayed running.

## What was observed

One run for each row, `--coi`. "Opens" is `openTextDocument` and F12 together: the two agreed in
every run. Diagnostics: the codes seen in the opened file in 25 s.

| Variant (`output/`)           | Path the stub plugin returns                                              | URI the client builds                                                                                                   | Opens? F12 lands                                                                   | Diagnostics of the opened file                                                        |
| ----------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| a-root                        | `/lib.typeshade.d.ts`                                                     | `http://localhost:3000/static/build/extensions/typescript-language-features/dist/browser/typescript/lib.typeshade.d.ts` | **No.** `Unknown (FileSystemError): Not Found`                                     | none                                                                                  |
| a-mem                         | `/typeshade-ambient/ts-nul-authority/lib.typeshade.d.ts`                  | `typeshade-ambient:/lib.typeshade.d.ts`                                                                                 | **No.** `Unable to resolve resource`                                               | none                                                                                  |
| a-mem-tsconfig                | the same, `tsconfig.json` served from memory too                          | the same                                                                                                                | **No.** The same error                                                             | none                                                                                  |
| a-untitled                    | `/untitled/ts-nul-authority/lib.typeshade.d.ts`                           | `untitled:/lib.typeshade.d.ts`                                                                                          | Opens an **empty** untitled file, line 1, 0 characters (not the text)              | none                                                                                  |
| a-ws                          | `/vscode-test-web/mount/.typeshade/lib.typeshade.d.ts`                    | `vscode-test-web://mount/.typeshade/lib.typeshade.d.ts`                                                                 | **No.** `Unable to resolve nonexistent file`                                       | none                                                                                  |
| b                             | `/typeshade-ambient/ts-nul-authority/lib.typeshade.d.ts`                  | `typeshade-ambient:/lib.typeshade.d.ts`                                                                                 | **Yes**, line 21 (text `declare function bar(x: number): number;`), 935 characters | none (the sentinel too)                                                               |
| b-tsconfig                    | the same, provider also serves `tsconfig.json`                            | the same                                                                                                                | **Yes**, line 21                                                                   | none                                                                                  |
| b-mem                         | the same, plugin also answers from memory                                 | the same                                                                                                                | **Yes**, line 21                                                                   | none                                                                                  |
| ws-control (control)          | `/vscode-test-web/mount/lib.typeshade.d.ts`, a real file of the workspace | `vscode-test-web://mount/lib.typeshade.d.ts`                                                                            | **Yes**, line 21                                                                   | TS2451 (`NaN`, line 33), TS2451 (`Infinity`, line 36), TS2552 (`NoSuchType`, line 39) |
| ws-control-tsconfig (control) | the same, with a `tsconfig.json` in the workspace                         | the same                                                                                                                | **Yes**, line 21                                                                   | TS2304 (`NoSuchType`, line 39) only: the duplicates are gone                          |

Findings, each with its evidence:

1. **The plugin side of (a) works.** In `a-mem`, tsserver called `fileExists` and `readFile` of the
   path on the plugin's `serverHost`, and the definition came back with line 21, column 18, which
   needs the text. The error is on the editor side:

   ```
   [f12-plugin] getDefinitionAndBoundSpan /vscode-test-web/mount/a.ts 1 -> /typeshade-ambient/ts-nul-authority/lib.typeshade.d.ts
   [f12-plugin] serverHost.fileExists /typeshade-ambient/ts-nul-authority/lib.typeshade.d.ts -> true (memory)
   [f12-plugin] serverHost.readFile /typeshade-ambient/ts-nul-authority/lib.typeshade.d.ts -> memory
   [f12-test] definition locations [{"uri":"typeshade-ambient:/lib.typeshade.d.ts","line1":21,"col1":18,"endCol1":21}]
   [f12-test] openTextDocument {"ok":false,"error":"cannot open typeshade-ambient:/lib.typeshade.d.ts. Detail: Unable to resolve resource typeshade-ambient:/lib.typeshade.d.ts"}
   [f12-test] F12 {"landed":false,"activeUri":"undefined","line1":null,"lineText":null,"expectedLine1":21,"docLength":null}
   ```

   A memory answer in the worker cannot reach the editor. The workbench reads the URI through its own
   file system providers, and the workspace's provider has no such file (`a-ws`).

2. **(b) needs only the provider.** In `b` the plugin overrode nothing (`answers=false`). The
   `stat` and `readFile` of the web TypeScript server arrived at the provider before the definition
   was returned (the `[f12-ext]` lines before `definition locations` in `output/b.txt`), and the
   location was right:

   ````
   [f12-plugin] create() ran; ts 6.0.3; answers=false; ambient /typeshade-ambient/ts-nul-authority/lib.typeshade.d.ts; tsconfig false
   [f12-plugin] getDefinitionAndBoundSpan /vscode-test-web/mount/a.ts 1 -> /typeshade-ambient/ts-nul-authority/lib.typeshade.d.ts
   [f12-ext] stat typeshade-ambient:/lib.typeshade.d.ts
   [f12-ext] readFile typeshade-ambient:/lib.typeshade.d.ts
   [f12-test] definition locations [{"uri":"typeshade-ambient:/lib.typeshade.d.ts","line1":21,"col1":18,"endCol1":21}]
   [f12-test] isWritableFileSystem(typeshade-ambient) false
   [f12-test] openTextDocument {"ok":true,"languageId":"typescript","length":935,"expectLength":935}
   [f12-test] F12 {"landed":true,"activeUri":"typeshade-ambient:/lib.typeshade.d.ts","line1":21,"lineText":"declare function bar(x: number): number;","expectedLine1":21,"docLength":935}
   [f12-test] hover in the opened file "\n```typescript\nfunction bar(x: number): number\n```\n\nReturns `x` rounded up. The F12 target of the measurement.\n\n*@param* `x` \u2014 the value.  \n\n*@returns* \u2014 the rounded value."
   ````

   The provider is read-only by `isReadonly: true` and `FileSystemError.NoPermissions` in the write
   methods. `isWritableFileSystem` answers `false`. Whether the editor refuses a keystroke was not
   tried in the UI.

3. **The `tsconfig.json` is read through the same provider.** In `b-tsconfig` the provider logged
   `stat` and `readFile` of `typeshade-ambient:/tsconfig.json`. Its effect cannot be seen, because
   the opened file has no semantic diagnostic with or without it (finding 4).
4. **No semantic diagnostic for a scheme that is not a workspace scheme.** The file of `b` has the
   sentinel error (TS2304) and the two duplicates, and none of them shows. The same text in the
   workspace (`ws-control`) shows all three at the first poll. The hover works in both. The bundle's
   list of semantic schemes (above) holds the workspace folders' schemes, `untitled`,
   `walkThroughSnippet`, `vscode-notebook-cell` and `vscode-chat-code-block`, and not
   `typeshade-ambient`. This is an inference from that list and from the two runs. The reason was
   not tested by changing the list.
5. **The `tsconfig.json` of amendment 8 does what it should where the file is checked.** In the
   control, the 30-error shape of the duplicates (here two) goes away with `noLib: true` and
   `types: []`, and only the sentinel stays.

## What this answers for item 9 of change 0201

1. Use candidate (b) for the web build: `extension.web.ts` registers a read-only
   `FileSystemProvider` for a scheme of the extension's own, and the plugin returns
   `/<scheme>/ts-nul-authority/lib.typeshade.d.ts`. Candidate (a) alone does not open the file.
2. The requirement "the opened file shows no diagnostic" holds in (b) on this VS Code build, with
   no `tsconfig.json`. The reason is that the extension reports no semantic diagnostic for the scheme,
   and not that the file is clean. A later VS Code build can change the list of schemes.
3. The provider must also serve `tsconfig.json` if the plugin wants the project of amendment 8 for
   a host that does check the file. It is read through the provider (finding 3). Its effect is
   measured only for a file in the workspace (finding 5).
4. The extension host (the provider) and the worker (the plugin) are two places that hold the text of
   the file. This measurement does not decide how they share it.

## Not measured

- **vscode.dev and github.dev.** Only `@vscode/test-web` with `--coi` was run. Without
  cross-origin isolation `serverHost.readFile` answered nothing in `web-plugin-load`. Whether (b)
  works on a page that is not isolated was not run.
- **A key press in the UI.** F12 was the command `editor.action.revealDefinition` from the
  extension host, not a key press through Playwright.
- **TypeScript 7**, the real plugin, the real `AMBIENT_LIB_FILE_TEXT` and its size (about 663,000
  characters in the proposal): the stand-in is 935 characters. The cost of a large `readFile` through
  the provider was not measured.
- **Reading the ambient file through `serverHost` from the plugin's own service** (as `decorate.ts`
  would): the stub returns a location and does not create a second service.

Files here: `make-ext.mjs`, `run.sh`, `run-all.sh`, `tests/index.js` and `output/`. The generated
`$WORK/ext`, `$WORK/folder`, the build, `node_modules` and the Chromium shim stay on the machine that
ran it: the commands above regenerate them.
