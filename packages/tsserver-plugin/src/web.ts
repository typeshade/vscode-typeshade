// === The plugin's entry in VS Code for the Web ===
//
// The web extension host loads a plugin's `browser` field as an ES module and calls its DEFAULT
// export (`tsserver.web.js` does `(await import(url)).default`; the probe of
// `docs/measurements/web-plugin-load/` found `default` undefined when the module only had a
// named `init`). `index.ts` is the desktop entry and exports the factory as CommonJS, which the
// web host cannot load, so this file is the one line that exports the same plugin as a default.
//
// It asks for `readFrom: 'serverHost'` because that is the reader measured to answer inside the
// web worker: it returns the text on a cross-origin isolated page and undefined without
// isolation. In TypeScript 5.6.3 and 6.0.3 the two readers are the same function
// (`Project.readFile` is `projectService.host.readFile`), so the desktop entry keeps
// `languageServiceHost.readFile` and nothing about it changes. This module must stay free of
// Node imports: a browser bundle has no `process`, `Buffer` or `require`.
//
// The ambient library is the file the web extension serves under `WEB_AMBIENT_LIB_PATH`
// (compiler change 0201). The plugin names it only where `serverHost` reads this build's text
// there, which an isolated page does and a page without isolation does not.
//
// It also starts the compiler, which on the web is a wasm build (`web-compiler.ts`). VS Code runs a
// semantic server, a syntax server, or both, each in a worker of its own with a copy of this module.
// The semantic server starts the compiler, at the first shader. A syntax server beside it does not: a
// second compiler would cost about 100 MB for the few requests that reach it. A syntax server that is
// the only one does, and it cannot tell by itself: the page may lack isolation, or a setting may turn
// the semantic server off. So the extension sends the plugin a configuration, and VS Code gives it to
// the semantic server when there is one. A syntax server that receives it is alone.

import type ts from 'typescript';
import { WEB_AMBIENT_LIB_PATH } from './ambient-paths.js';
import type { CompilerStart } from './decorate.js';
import { createPlugin } from './plugin.js';
import { wasmCompiler } from './web-compiler.js';

/** The wasm build that the package has beside this file (`scripts/package-extension.mjs`). */
const WASM = new URL('./tsc.wasm.gz', import.meta.url);

const compiler = wasmCompiler(WASM);

/** What a shader reports when that build does not start. */
const unchecked = (reason: string): string =>
  'The TypeShade compiler did not run, so nothing checked this file. It needs ' +
  `${WASM.href}, which failed: ${reason} Reload the window. If this error stays, check that this ` +
  'page can reach that file.';

/** Whether the extension's configuration reached this server (`extension.web.ts`). */
let configured = false;

/** The compiler as a syntax server sees it: absent until the server knows that it is alone. */
const compilerWhenAlone: CompilerStart = {
  state: () => (configured ? compiler.state() : 'absent'),
  start: (settled, log) => {
    if (configured) compiler.start(settled, log);
  },
  failure: () => compiler.failure(),
  stopped: () => compiler.stopped(),
};

/**
 * The plugin factory the web tsserver calls.
 *
 * @param modules - the modules the server shares with its plugins.
 * @returns the plugin object, reading files through `serverHost`.
 */
export default function init(modules: { readonly typescript: typeof ts }): ts.server.PluginModule {
  const compilerFor = ({ project, config }: ts.server.PluginCreateInfo): CompilerStart => {
    // A project that opens after the configuration came gets it here, and not through the callback.
    if ((config as { web?: unknown } | undefined)?.web === true) configured = true;
    const semantic =
      project.projectService.serverMode === modules.typescript.LanguageServiceMode.Semantic;
    return semantic ? compiler : compilerWhenAlone;
  };
  return {
    ...createPlugin(modules, {
      readFrom: 'serverHost',
      compiler: compilerFor,
      unchecked,
      ambientLibUri: WEB_AMBIENT_LIB_PATH,
    }),
    onConfigurationChanged: () => {
      configured = true;
    },
  };
}
