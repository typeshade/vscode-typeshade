// === @typeshade/tsserver-plugin: the plugin entry point tsserver loads ===
//
// tsserver `require`s this module and calls the module object itself, once per project that
// names the plugin, then uses the `LanguageService` it returns in place of the project's own.
// `scripts/build.mjs` is what makes the bundle's `module.exports` this function: esbuild emits
// ESM exports as a namespace object, and a namespace object is not callable, so the build adds
// the one line that assigns the factory. `index.test.ts` and the tsserver test both check the
// shape, because the failure mode is a plugin that loads without an error and never runs.

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type ts from 'typescript';
import { createPlugin } from './plugin.js';

/** The ambient library the build writes beside this bundle, `lib.typeshade.d.ts` (the
 *  compiler's change 0143, `scripts/build.mjs`). The service reports a definition in the
 *  ambient library at this path, and tsserver opens it as an ordinary file. */
const AMBIENT_LIB = 'lib.typeshade.d.ts';

/**
 * The plugin factory tsserver calls on desktop.
 *
 * @param modules - the modules tsserver shares with its plugins (see `createPlugin`).
 * @returns the plugin object tsserver uses, which names the ambient library's file. The path is
 *   in tsserver's own form, with forward slashes, because tsserver opens it by that name.
 */
export function init(modules: { readonly typescript: typeof ts }): ts.server.PluginModule {
  const path = join(dirname(fileURLToPath(import.meta.url)), AMBIENT_LIB);
  return createPlugin(modules, {
    ambientLibUri: modules.typescript.server.toNormalizedPath(path),
  });
}
