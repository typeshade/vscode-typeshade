# TypeShade for editors

Editor support for [TypeShade](https://github.com/typeshade/typeshade), the TypeScript
shader language whose files start with the `"use typeshade"` directive and compile to WGSL and
GLSL ES 3.00.

This repository holds two packages, and the marketplace file of the TypeShade Claude Code plugin:

| Package                                                    | What it is                                                                                                                                                                                                                                                                                      |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`packages/tsserver-plugin`](./packages/tsserver-plugin)   | `@typeshade/tsserver-plugin`, a TypeScript server plugin. Every editor that runs tsserver (VS Code, Cursor, WebStorm, Neovim) gets TypeShade diagnostics, hover, completions, signature help, definitions, references and rename for `"use typeshade"` files, with no separate language server. |
| [`packages/vscode-typeshade`](./packages/vscode-typeshade) | The VS Code extension. It activates the plugin and adds what tsserver cannot carry: a WGSL and GLSL preview panel with a Canvas that draws the shader, commands, and a debug adapter for stepping a shader on the CPU.                                                                          |

## Status

Early. The VS Code extension is on the Visual Studio Marketplace and Open VSX.
Its [changelog](./packages/vscode-typeshade/CHANGELOG.md) records each version, published by pushing its tag `extension-v<version>` ([`docs/design.md`](./docs/design.md)
§7). The TypeScript server plugin is not published on its
own: the extension carries it, and a package for other editors waits for the compiler itself to
be on npm. The plan, the architecture and the decisions behind them are in
[`docs/design.md`](./docs/design.md).

| Piece                            | State                                                |
| -------------------------------- | ---------------------------------------------------- |
| Workspace, CI, conventions       | done                                                 |
| Design document                  | done, [`docs/design.md`](./docs/design.md)           |
| TypeScript server plugin         | done, tested against a real tsserver                 |
| VS Code extension and preview    | done, tested in a real VS Code                       |
| Debug adapter (`typeshade` type) | after the compiler's stepping engine lands           |
| Marketplace publish workflow     | done; publishes tags matching `extension-v<version>` |

## Use with a coding agent

The MCP server (`@typeshade/mcp`), the agent skill and the Claude Code plugin live in
[`typeshade/typeshade`](https://github.com/typeshade/typeshade/tree/main/packages/mcp) since
compiler change 0212. Its [README](https://github.com/typeshade/typeshade/blob/main/packages/mcp/README.md)
shows how Claude Code, Codex, Cursor, Gemini CLI and VS Code start the server.

In Claude Code, this repository is still the marketplace of the plugin, so the install commands do
not change:

```text
/plugin marketplace add typeshade/vscode-typeshade
/plugin install typeshade@typeshade
```

The entry in [`.claude-plugin/marketplace.json`](./.claude-plugin/marketplace.json) takes the
plugin from the npm package `@typeshade/mcp`, so one release updates the skill and the server.

## Develop

The compiler is a pinned git submodule under `vendor/typeshade` until it publishes to npm
([`docs/design.md`](./docs/design.md) §2), and every artifact bundles it, so a checkout without
it fails at the first import:

```bash
git clone --recurse-submodules https://github.com/typeshade/vscode-typeshade
# or, in an existing checkout
git submodule update --init

npm install
npm run check        # build, typecheck, lint, format, prose, tests
```

`npm run build` comes first in that list because the tsserver suite loads the built bundle: the
plugin is what tsserver `require`s, so a suite run against stale output would be testing
nothing.

Individually: `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run test`.
`npm run format` rewrites instead of checking.
[`.github/workflows/ci.yml`](./.github/workflows/ci.yml) runs the same steps on every push and
pull request. On a pull request it also runs the compiler's
`scripts/downstream-impact.ts`, which fails while a file here still names an export or a file
that the new pin removes, while a compiler `LINT.ThenChange(//vscode-typeshade/...)` target has
not changed with its block, or while a compiler change proposal that the new pin implements
names this repository and [`compiler-changes.md`](./compiler-changes.md) does not record its
id. The compiler's `scripts/ifchange.ts` checks this repository's own `LINT.IfChange` pairs the
same way. In a Claude Code session, `scripts/commit-gate.mjs` runs the fast checks (prettier,
eslint, the em dash check) before every commit, so a convention costs a local retry rather than
a CI round trip.

`npm run test:electron` is separate, and separate on purpose. It launches a real VS Code with
the extension loaded and asserts what only a real host can answer, including that the server
plugin loaded at all. It downloads VS Code once (327 MB) and needs a display, so on a headless
machine run it as `xvfb-run -a npm run test:electron`; CI runs it as its own job for the same
reason.

`npm run test:web` runs the same plugin cases in a browser build of VS Code for the Web, in
Playwright's Chromium, against the packaged extension
(`node scripts/package-extension.mjs --target web` first). The browser comes from `npx playwright install chromium`. CI sets
`PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD` so that no `npm ci` downloads one except through that command
in the `web` job, which runs one cell per VS Code build and per isolation setting
(`docs/design.md` §6).

To install the extension from a checkout, build it and pack it with `--local`:

```bash
npm run build
node scripts/package-extension.mjs --local   # prints the path of the .vsix
code --install-extension out/vscode-typeshade-<target>-<version>.vsix
```

There is one package for each platform, and the script packs the one of your machine. `--target
linux-arm64` names another, and `--target all` packs all ten ([`docs/design.md`](./docs/design.md)
§7).

Then run "Developer: Reload Window". `--local` puts the time in the version, such as
`0.3.20261222044100`. A package of the version that is already installed fails with `EPERM` on
Windows while a VS Code window is open, and a new version installs beside it. That version is above
every release of the same minor, so uninstall the extension before you go back to the Marketplace.

CI also runs the electron suite on Windows, against the package for it (the `desktop` job). The
macOS packages are tested by the release workflow only. None of the electron, `desktop` and `web` jobs is a required check on `main`, but
[`publish-extension.yml`](./.github/workflows/publish-extension.yml) calls all of `ci.yml`, so a
red run of any of them holds a release.

A pull request that changes only documents (`.md` files outside `packages/`, whose Markdown
ships in a package) skips all three: they test the packaged extension and read no
document. The `change scope` job decides from the diff. The required checks still run, because
the prose check, the tests and the compiler-bump job read documents.

## Conventions

The conventions are the compiler repository's, so that a reader moving between the two
repositories does not have to switch styles: JSDoc on every exported symbol, comments that
explain why rather than what, no em dashes, no `any`, prettier clean, and tests beside the code
they cover. `npm run check:prose` fails on an em dash in a tracked file, because a convention
nothing checks is a convention that drifts.

## License

Apache License 2.0. See [`LICENSE`](./LICENSE) and [`NOTICE`](./NOTICE). The license grants no right to use the TypeShade name (section 6). Commits before the change to Apache 2.0 were released under the MIT License, and stay available under it.
