// === The build: esbuild, not tsc ===
//
// The two desktop artifacts are CommonJS bundles, because tsserver `require`s a plugin and the VS Code
// extension host loads the extension's `main` the same way. The MCP server is an ES module that an MCP
// client runs under node. All three carry the compiler: it is a pinned submodule rather than an
// installed dependency until it publishes (`docs/design.md` §2). `tsc` does the type-checking and
// emits nothing. The web artifacts are described where they are built: the web plugin, an ES module
// for a browser worker, and the extension's web entry, a small CommonJS stub for the web extension
// host.
//
// The compiler asks TypeScript 7.1, which is JavaScript that starts a program of its own. The bundles
// differ in how they get the two:
//
//   plugin      The JavaScript is INLINED, since a package that tsserver or VS Code loads resolves
//               nothing but what the `.vsix` ships. The program is a package beside it
//   extension   (`nativeTypescript` below). A node that came from tsserver is still read with
//               `modules.typescript`, the classic instance tsserver hands the plugin
//               (`packages/tsserver-plugin/src/directive.ts`).
//   web plugin  The JavaScript is INLINED, and the program is a wasm build that the plugin loads.
//   MCP server  Both are EXTERNAL: the server is an npm package, so npm installs `typescript` and
//               its native program beside it. The MCP SDK and zod are external too: the SDK's own
//               build carries ajv, ajv-formats and three of ajv's dependencies, and a bundle of that
//               would republish their code without their license notices. Installed by npm, each
//               package keeps its own, and the bundle holds only the compiler and this repository,
//               both under the LICENSE the publish copies in (`docs/agents.md` §3.6). It is an ES
//               module because TypeScript 7.1 is one, which `require` takes only from Node 20.19.

import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { crc32, gzipSync } from 'node:zlib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The compiler's published specifiers, resolved to the pinned submodule. The same five
 *  mappings are in `tsconfig.base.json` `paths` for type-checking and in `vitest.config.mts`
 *  for the tests; all three go away together on the day `typeshade` is on npm. */
const alias = {
  typeshade: join(root, 'vendor/typeshade/src/index.ts'),
  'typeshade/language-service': join(root, 'vendor/typeshade/src/language-service/index.ts'),
  'typeshade/debug': join(root, 'vendor/typeshade/src/debug.ts'),
  'typeshade/runtime': join(root, 'vendor/typeshade/src/runtime.ts'),
  'typeshade/wasm': join(root, 'vendor/typeshade/src/wasm.ts'),
};

/** The release of TypeScript the compiler is written against, installed as `typescript-7` beside
 *  the classic `typescript` the plugin, its tests and eslint use (`docs/design.md` §2). A bundle
 *  that carries the compiler carries its JavaScript; the compiler itself is a native program that
 *  the JavaScript starts. */
const { version: typescript7 } = JSON.parse(
  readFileSync(join(root, 'node_modules/typescript-7/package.json'), 'utf8'),
);

/** `typescript/sync`, `typescript/ast` and the other subpaths the compiler imports, in a bundle that
 *  inlines them. */
const inlineTypescript = { typescript: 'typescript-7' };

/** Corrects where the inlined TypeScript looks for its native program.
 *
 *  `lib/getExePath.js` finds the package `@typescript/typescript-<platform>-<arch>` from its own
 *  file, which it takes for `typescript/lib/`. Inlined, its file is the bundle, and the lookup reads
 *  the package.json of whatever package the bundle is in. This gives it the `lib/` directory of the
 *  installed TypeScript of the same version: `typescript` in the packaged extension, and
 *  `typescript-7` in this repository. Everything else in the file stays TypeScript's own, the check
 *  of who owns the program included.
 *
 *  It also reports a program that the system refuses to start. TypeScript goes on with a child that
 *  has no process: node then raises an `error` event that nothing handles, a write fails with an
 *  EPIPE that hides the reason, and on Windows the client waits five seconds for a pipe. */
const nativeTypescript = {
  name: 'native-typescript',
  setup(b) {
    /** The text of TypeScript's file at `path` with its one `from` replaced by `to`. */
    const patched = (path, from, to) => {
      const source = readFileSync(path, 'utf8');
      if (source.split(from).length !== 2) {
        throw new Error(`${path}: expected one ${from}; read what TypeScript changed`);
      }
      return source.replace(from, to);
    };
    b.onLoad({ filter: /[\\/]typescript-7[\\/]dist[\\/]api[\\/]syncChannel\.js$/ }, ({ path }) => ({
      contents:
        patched(
          path,
          'const { spawn } = process.getBuiltinModule("node:child_process");',
          'const spawn = startedBy(process.getBuiltinModule("node:child_process"));',
        ) +
        `
function startedBy({ spawn, spawnSync }) {
  return (exe, args, options) => {
    const child = spawn(exe, args, options);
    if (child.pid !== undefined) return child;
    child.on('error', () => {});
    const { error } = spawnSync(exe, ['--version'], { windowsHide: true });
    throw new Error('the system did not start it (' + (error?.code ?? 'no reason given') + ')');
  };
}
`,
    }));
    b.onLoad({ filter: /[\\/]typescript-7[\\/]lib[\\/]getExePath\.js$/ }, ({ path }) => {
      return {
        contents:
          patched(
            path,
            'url.fileURLToPath(import.meta.url)',
            'installedTypescript({ fs, module, path })',
          ) +
          `
function installedTypescript({ fs, module, path }) {
  const require = module.createRequire(import.meta.url);
  for (const name of ['typescript', 'typescript-7']) {
    let manifest;
    try {
      manifest = require.resolve(name + '/package.json');
    } catch {
      continue;
    }
    if (JSON.parse(fs.readFileSync(manifest, 'utf8')).version === ${JSON.stringify(typescript7)}) {
      return path.join(path.dirname(manifest), 'lib', 'getExePath.js');
    }
  }
  throw new Error('TypeScript ${typescript7} is not installed beside ' + import.meta.url);
}
`,
      };
    });
  },
};

/** What every bundle shares: it is bundled, and the compiler's specifiers resolve to the
 *  submodule. */
const shared = {
  bundle: true,
  alias,
  logLevel: 'warning',
};

/** What the desktop bundles, and the electron suite, add to `shared`.
 *
 *  `import.meta.url` needs a definition because the compiler is ESM source going into a
 *  CommonJS bundle, and one module reads it: `core/diagnostics/loc.ts` derives the path prefix
 *  it uses to tell its own stack frames from an author's. That module already falls back to a
 *  literal when `import.meta` is absent, so the bundle would work without this; defining it
 *  keeps the derivation correct instead of silently taking the fallback, and it turns off an
 *  esbuild warning on every build that would otherwise train the eye to ignore warnings. */
const nodeOnly = {
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  define: { 'import.meta.url': '__typeshadeModuleUrl' },
  banner: {
    js: "const __typeshadeModuleUrl = require('node:url').pathToFileURL(__filename).href;",
  },
};

/** The node bundles' options, which is what `bundle()` builds from unless it is given others. */
const common = {
  ...shared,
  ...nodeOnly,
  alias: { ...alias, ...inlineTypescript },
  plugins: [nativeTypescript],
};

/**
 * Builds one package.
 *
 * @param {{ entry: string, outfile: string, external: string[], footer?: string,
 *   define?: Record<string, string>, base?: import('esbuild').BuildOptions }} options - the entry
 *   point, where the bundle goes, what stays external, any trailing source, any build-time
 *   constants, and the options every bundle of this kind shares (`common`, the node bundles',
 *   unless another set is given).
 * @returns {Promise<{ outfile: string, bytes: number }>} what was written.
 */
async function bundle({ entry, outfile, external, footer, define, base = common }) {
  const result = await build({
    ...base,
    entryPoints: [join(root, entry)],
    outfile: join(root, outfile),
    external,
    ...(footer === undefined ? {} : { footer: { js: footer } }),
    define: { ...base.define, ...define },
    metafile: true,
  });
  const output = result.metafile.outputs[Object.keys(result.metafile.outputs)[0]];
  return { outfile, bytes: output.bytes };
}

const built = [];

built.push(
  await bundle({
    entry: 'packages/tsserver-plugin/src/index.ts',
    outfile: 'packages/tsserver-plugin/dist/index.js',
    external: [],
    // tsserver calls the module object itself. esbuild emits ESM exports as a namespace object,
    // and a namespace object is not callable, so this is the line that makes the package's
    // export the factory. `index.test.ts` pins the source shape and `build.test.ts` the built
    // one, because a plugin with the wrong export loads without an error and never runs.
    footer: '\nmodule.exports = module.exports.init\n',
  }),
);

// The ambient library as a file beside the desktop plugin, `lib.typeshade.d.ts` (the compiler's
// changes 0143 and 0201). The plugin names this file to the language service as `ambientLibUri`,
// and go-to-definition on `mix` or `f32` then opens it at the declaration. The text is
// `AMBIENT_LIB_FILE_TEXT` from the same compiler sources the bundle above carries, and the plugin
// refuses a file that holds another text. The `tsconfig.json` beside it makes the server check the
// opened file with no default library. A bundle of the barrel alone is enough to read the string:
// `typescript` stays external, because the string needs none of it. The web extension serves both
// files to its plugin (`packages/vscode-typeshade/src/extension.web.ts`).
const ambient = await build({
  ...common,
  stdin: {
    contents: "export { AMBIENT_LIB_FILE_TEXT } from 'typeshade/language-service';",
    resolveDir: root,
    loader: 'ts',
  },
  external: ['typescript'],
  write: false,
});
const ambientModule = { exports: {} };
new Function('module', 'exports', 'require', '__filename', ambient.outputFiles[0].text)(
  ambientModule,
  ambientModule.exports,
  createRequire(import.meta.url),
  fileURLToPath(import.meta.url),
);
const AMBIENT_LIB = 'packages/tsserver-plugin/dist/lib.typeshade.d.ts';
const ambientText = ambientModule.exports.AMBIENT_LIB_FILE_TEXT;
writeFileSync(join(root, AMBIENT_LIB), ambientText);
writeFileSync(
  join(root, 'packages/tsserver-plugin/dist/tsconfig.json'),
  '{"compilerOptions": {"noLib": true, "types": []}, "files": ["lib.typeshade.d.ts"]}\n',
);
built.push({ outfile: AMBIENT_LIB, bytes: Buffer.byteLength(ambientText) });

// The plugin for VS Code for the Web (`docs/playground-bridge.md` §4): a second bundle of the
// same plugin, and the only one that is an ES module. The web extension host imports the file
// the plugin package's `browser` field names and calls its default export inside the tsserver
// web worker, where there is no `require`, no `process` and no `Buffer`. It is not `common`'s:
// the platform, the format, the target, the `import.meta.url` definition and the banner are all
// the node bundles', and none of them applies.
//
//   `.js`        not `.mjs`: the CDN serving an installed extension was measured to send `.js` as
//                `application/javascript`, and a browser does not read a package's `type`.
//   `typescript` inlined, for the desktop plugin's reason: the compiler reads `ts.SyntaxKind`
//                when it loads, so it needs a copy of its own, and the host's instance stays the
//                one every tsserver node is read with.
//   `process.browser`  is `true`. The bundled TypeScript decides it is running under node when
//                `process.nextTick` exists, `process.browser` is falsy and `require` exists, and
//                then calls `os.platform()` through a `require` that esbuild stubbed for the
//                browser. The definition makes it take the browser path whatever the worker
//                provides. `build-web.test.ts` loads the bundle with `process` deleted.
//   `minify`     is the difference between 11.7 MB and about 4.6 MB for a worker to fetch on every
//                start. There is no `keepNames`: function names in a log stack are not worth
//                the bytes, and the one reader of stack frames (`loc.ts`) runs only while
//                tracing is on.
built.push(
  await bundle({
    entry: 'packages/tsserver-plugin/src/web.ts',
    outfile: 'packages/tsserver-plugin/dist/index.web.js',
    external: [],
    define: { 'process.browser': 'true' },
    base: {
      ...shared,
      alias: { ...alias, ...inlineTypescript },
      platform: 'browser',
      format: 'esm',
      target: 'es2022',
      minify: true,
    },
  }),
);

// The compiler for the web: TypeScript's wasm build with gzip, beside the web plugin, which unpacks
// it (`packages/tsserver-plugin/src/web-compiler.ts`). Packing 54 MB takes some seconds, so a build
// keeps the file it finds when that holds the same bytes: gzip ends with the checksum and the length
// of what it packed.
const WASM = 'packages/tsserver-plugin/dist/tsc.wasm.gz';
const wasm = readFileSync(
  join(root, 'node_modules/@typescript/typescript-wasip1-wasm/lib/tsc.wasm'),
);
const trailer = Buffer.alloc(8);
trailer.writeUInt32LE(crc32(wasm), 0);
trailer.writeUInt32LE(wasm.length, 4);
if (!existsSync(join(root, WASM)) || !readFileSync(join(root, WASM)).subarray(-8).equals(trailer)) {
  writeFileSync(join(root, WASM), gzipSync(wasm, { level: 9 }));
}
built.push({ outfile: WASM, bytes: statSync(join(root, WASM)).size });

built.push(
  await bundle({
    entry: 'packages/vscode-typeshade/src/extension.ts',
    outfile: 'packages/vscode-typeshade/dist/extension.js',
    external: ['vscode'],
  }),
);

// The extension's entry in VS Code for the Web (`docs/playground-bridge.md` §4), which the
// manifest's `browser` field names. It is a stub over `vscode` and carries neither the compiler
// nor TypeScript, so it is a few kilobytes; `web-build.test.ts` holds it to that.
//
//   `cjs`      not `esm`: the web extension host runs the file as
//              `new Function('module', 'exports', 'require', text)` and refuses an ES module, so
//              the format is the desktop bundle's even though the platform is not.
//   `browser`  so a Node built-in that slipped into the entry's imports is an esbuild error here
//              (`eslint.config.mjs` catches it earlier, in the editor), not a `require` that
//              fails in a worker.
//   unminified because the file is tiny, and a stack in the web host's log is worth reading.
built.push(
  await bundle({
    entry: 'packages/vscode-typeshade/src/extension.web.ts',
    outfile: 'packages/vscode-typeshade/dist/web/extension.js',
    external: ['vscode'],
    base: { ...shared, platform: 'browser', format: 'cjs', target: 'es2022' },
  }),
);

// The web suite (`packages/vscode-typeshade/test-web/suite.ts`), which `@vscode/test-web` runs in
// the web extension host. Built like the web entry, for a browser, as CommonJS with `vscode`
// external, and with two more aliases: the plugin cases it shares with the electron suite import
// `node:assert/strict` and `node:timers/promises`, and the browser has neither, so each resolves to
// a small stand-in (`test-web/shims/`). A third Node import would be an esbuild error here rather
// than a `require` that fails in the host. Not in the `.vsix`: `scripts/test-web.mjs` copies it
// beside the packaged extension for the run.
built.push(
  await bundle({
    entry: 'packages/vscode-typeshade/test-web/suite.ts',
    outfile: 'packages/vscode-typeshade/dist/test-web/suite.js',
    external: ['vscode'],
    base: {
      ...shared,
      alias: {
        ...alias,
        'node:assert/strict': join(root, 'packages/vscode-typeshade/test-web/shims/assert.ts'),
        'node:timers/promises': join(root, 'packages/vscode-typeshade/test-web/shims/timers.ts'),
      },
      platform: 'browser',
      format: 'cjs',
      target: 'es2022',
    },
  }),
);

/** The compiler the bundles carry, as `version (commit)`, for the MCP server to report: an agent
 *  told which commit it is talking to can tell a language change from its own mistake. The
 *  commit is read from the submodule's checkout, and a build outside git says so rather than
 *  failing. */
function compilerVersion() {
  const vendor = join(root, 'vendor/typeshade');
  const { version } = JSON.parse(readFileSync(join(vendor, 'package.json'), 'utf8'));
  let commit = 'unknown commit';
  try {
    commit = execFileSync('git', ['-C', vendor, 'rev-parse', '--short', 'HEAD'], {
      encoding: 'utf8',
    }).trim();
  } catch {
    // Not a git checkout (an unpacked source archive): the version alone is still true.
  }
  return `${version} (${commit})`;
}

const mcpPackage = JSON.parse(readFileSync(join(root, 'packages/mcp-server/package.json'), 'utf8'));

built.push(
  await bundle({
    entry: 'packages/mcp-server/src/index.ts',
    outfile: 'packages/mcp-server/dist/index.js',
    external: ['typescript', '@modelcontextprotocol/server', 'zod'],
    base: { ...shared, platform: 'node', format: 'esm', target: 'node20' },
    define: {
      __TYPESHADE_MCP_VERSION__: JSON.stringify(mcpPackage.version),
      __TYPESHADE_COMPILER__: JSON.stringify(compilerVersion()),
    },
  }),
);

// The Canvas tab's webview script (`docs/playground-bridge.md` §3): the only bundle that runs in a
// browser context rather than in node, so it is not `common`'s. An IIFE, because a webview loads
// it with a plain `<script>` tag and a module script would need a second content security policy
// entry. It carries `typeshade/runtime` (the program runtime, compiler change 0025) and nothing
// of the compiler: the extension host compiles and posts the manifests, and `webview.test.ts`
// holds the bundle to that, since a webview that quietly grew the whole compiler would still work.
//
// `createDevice()` loads its CPU and WebGL2 tiers by a dynamic import, and an IIFE has no chunks, so
// esbuild writes both into the one file. The Canvas asks for WebGPU alone (`prefer: ['webgpu']`),
// so neither import ever runs. Each becomes a module that says so.
const UNUSED_TIERS = new Map([
  ['../../rhi/cpu.js', "export const cpuDevice = () => { throw new Error('no CPU tier'); };"],
  [
    '../gl.js',
    "export const GlRuntimeImpl = class { constructor() { throw new Error('no WebGL2 tier'); } };",
  ],
]);
const leftOut = new Set();
const withoutUnusedTiers = {
  name: 'without-unused-tiers',
  setup(b) {
    b.onResolve({ filter: /\/(cpu|gl)\.js$/ }, ({ path, kind, importer }) => {
      if (kind !== 'dynamic-import' || !UNUSED_TIERS.has(path)) return undefined;
      if (!importer.replaceAll('\\', '/').endsWith('/runtime/device/runtimes.ts')) return undefined;
      leftOut.add(path);
      return { path, namespace: 'unused-tier' };
    });
    b.onLoad({ filter: /.*/, namespace: 'unused-tier' }, ({ path }) => ({
      contents: UNUSED_TIERS.get(path),
    }));
  },
};
const webview = await build({
  ...shared,
  plugins: [withoutUnusedTiers],
  entryPoints: [join(root, 'packages/vscode-typeshade/src/webview/canvas.ts')],
  outfile: join(root, 'packages/vscode-typeshade/dist/webview/canvas.js'),
  platform: 'browser',
  format: 'iife',
  target: 'es2022',
  metafile: true,
});
if (leftOut.size !== UNUSED_TIERS.size) {
  // The compiler moved a tier's import: the Canvas would carry it again, with no other sign.
  throw new Error(
    `canvas.js: ${[...UNUSED_TIERS.keys()].filter((path) => !leftOut.has(path)).join(', ')} was not left out; read vendor/typeshade/src/runtime/device/runtimes.ts`,
  );
}
built.push({
  outfile: 'packages/vscode-typeshade/dist/webview/canvas.js',
  bytes: webview.metafile.outputs[Object.keys(webview.metafile.outputs)[0]].bytes,
});

// The electron suite and its launcher, built the same way for the same reason: the extension
// host loads the suite with `require`, and the launcher runs under plain node. Neither belongs in
// the `.vsix` (§7's `.vscodeignore` keeps `dist/test-electron/` out), and both are built here
// rather than in their own script so there is one place that knows how a bundle is made.
built.push(
  await bundle({
    entry: 'packages/vscode-typeshade/test-electron/suite.ts',
    outfile: 'packages/vscode-typeshade/dist/test-electron/suite.js',
    external: ['vscode'],
  }),
);

built.push(
  await bundle({
    entry: 'packages/vscode-typeshade/test-electron/main.ts',
    outfile: 'packages/vscode-typeshade/dist/test-electron/main.js',
    external: ['@vscode/test-electron'],
  }),
);

for (const { outfile, bytes } of built) {
  console.log(`${outfile.padEnd(48)} ${(bytes / 1024).toFixed(0)} KB`);
}
