// === @typeshade/tsserver-plugin: the plugin entry point tsserver loads ===
//
// tsserver `require`s this module and calls the module object itself, once per project that
// names the plugin, then uses the `LanguageService` it returns in place of the project's own.
// `scripts/build.mjs` is what makes the bundle's `module.exports` this function: esbuild emits
// ESM exports as a namespace object, and a namespace object is not callable, so the build adds
// the one line that assigns the factory. `index.test.ts` and the tsserver test both check the
// shape, because the failure mode is a plugin that loads without an error and never runs.

import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type ts from 'typescript';
import { createPlugin } from './plugin.js';

/** The ambient library the build writes beside this bundle, `lib.typeshade.d.ts` (the
 *  compiler's changes 0143 and 0201, `scripts/build.mjs`). The service reports a definition in
 *  the ambient library at this path, and tsserver opens it as an ordinary file. */
const AMBIENT_LIB = 'lib.typeshade.d.ts';

const NATIVE_PACKAGE = `@typescript/typescript-${process.platform}-${process.arch}`;

/** The path of the native program the compiler starts, or undefined when it is not installed. */
function nativeProgram(): string | undefined {
  try {
    const typescript = createRequire(import.meta.url).resolve('typescript/package.json');
    const manifest = createRequire(typescript).resolve(`${NATIVE_PACKAGE}/package.json`);
    return join(dirname(manifest), 'lib', process.platform === 'win32' ? 'tsc.exe' : 'tsc');
  } catch {
    return undefined;
  }
}

/** What a shader reports when that program does not run. */
function unchecked(reason: string): string {
  const says = 'The TypeShade compiler did not run, so nothing checked this file.';
  const restart = 'then run "TypeScript: Restart TS Server".';
  // The compiler asks node for its modules this way, and starts nothing where node cannot answer.
  if (typeof process.getBuiltinModule !== 'function') {
    return `${says} It needs Node.js 20.16, 22.3 or later, and the TypeScript server runs on ${process.version}.`;
  }
  const program = nativeProgram();
  if (program === undefined) {
    return (
      `${says} It needs the program of ${NATIVE_PACKAGE}, which is not installed. Install the ` +
      `TypeShade extension again, ${restart}`
    );
  }
  return (
    `${says} It needs the program ${program}, which failed: ${reason} Allow that program on this ` +
    `computer, or install the TypeShade extension again, ${restart}`
  );
}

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
    unchecked,
    ambientLibUri: modules.typescript.server.toNormalizedPath(path),
  });
}
