// Generates $WORK/ext for one variant: node make-ext.mjs <variant> [tsconfig]
//   variants (where the stub plugin's definition points, and who serves the file):
//     a-root   plugin path /lib.typeshade.d.ts            (maps to the TS extension's own dist folder), plugin answers readFile/fileExists
//     a-mem    plugin path /typeshade-ambient/ts-nul-authority/lib.typeshade.d.ts, plugin answers, NO file system provider
//     a-untitled  plugin path /untitled/ts-nul-authority/lib.typeshade.d.ts (the one scheme that opens with no provider), plugin answers
//     a-ws     plugin path /vscode-test-web/mount/.typeshade/lib.typeshade.d.ts (the workspace scheme), plugin answers, no provider
//     b        same path as a-mem, the extension registers a read-only provider for `typeshade-ambient`, plugin overrides nothing
//     b-mem    as b, and the plugin also answers readFile/fileExists
//     ws-control  control: the file is a real file of the mounted workspace (no stub serving at all)
//   second argument `tsconfig`: the serving side also serves a tsconfig.json beside the file (amendment 8).
import { mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const variant = process.argv[2] ?? 'a-mem';
const withTsconfig = process.argv[3] === 'tsconfig';
const root = join(process.env.WORK ?? here, 'ext');
rmSync(root, { recursive: true, force: true });
const put = (rel, text) => {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text);
};

const PLUGIN = 'typeshade-web-f12-plugin';
const SCHEME = 'typeshade-ambient';
const PATHS = {
  'a-root': '/lib.typeshade.d.ts',
  'a-mem': `/${SCHEME}/ts-nul-authority/lib.typeshade.d.ts`,
  'a-untitled': '/untitled/ts-nul-authority/lib.typeshade.d.ts',
  'a-ws': '/vscode-test-web/mount/.typeshade/lib.typeshade.d.ts',
  b: `/${SCHEME}/ts-nul-authority/lib.typeshade.d.ts`,
  'b-mem': `/${SCHEME}/ts-nul-authority/lib.typeshade.d.ts`,
  'ws-control': '/vscode-test-web/mount/lib.typeshade.d.ts',
};
if (!(variant in PATHS)) throw new Error('variant: ' + Object.keys(PATHS).join(' | '));
const AMBIENT_PATH = PATHS[variant];
const PLUGIN_ANSWERS = variant !== 'b' && variant !== 'ws-control'; // does the plugin answer readFile / fileExists from memory
const PROVIDER = variant === 'b' || variant === 'b-mem';

// The stand-in declaration file: the no-default-lib line first, as AMBIENT_LIB_FILE_TEXT has it,
// TSDoc on each declaration, and two names that the default library declares too (NaN, Infinity),
// which give TS2451 where the default library is loaded next to the file.
const LIB_TEXT = `/// <reference no-default-lib="true"/>

/**
 * Stand-in for lib.typeshade.d.ts. Not the compiler's text.
 */

/**
 * Returns the absolute value of \`x\`.
 *
 * @param x - the value.
 * @returns the absolute value.
 */
declare function foo(x: number): number;

/**
 * Returns \`x\` rounded up. The F12 target of the measurement.
 *
 * @param x - the value.
 * @returns the rounded value.
 */
declare function bar(x: number): number;

/**
 * Returns the sum of \`x\` and \`y\`.
 *
 * @param x - the first value.
 * @param y - the second value.
 * @returns the sum.
 */
declare function baz(x: number, y: number): number;

/** Not a number. The default library declares it too. */
declare const NaN: number;

/** Positive infinity. The default library declares it too. */
declare const Infinity: number;

/** Sentinel: an error of its own (TS2304), which proves that the TypeScript server checks this file. */
declare const Sentinel: NoSuchType;
`;
const lines = LIB_TEXT.split('\n');
const targetLine0 = lines.findIndex((l) => l.startsWith('declare function bar')); // 0-based
const targetStart = LIB_TEXT.indexOf('declare function bar') + 'declare function '.length;
const TSCONFIG_TEXT = JSON.stringify({
  compilerOptions: { noLib: true, types: [] },
  files: ['lib.typeshade.d.ts'],
});
// The mounted workspace is generated too, so that the control variant can hold the real file.
const folder = join(process.env.WORK ?? here, 'folder');
rmSync(folder, { recursive: true, force: true });
const putFolder = (rel, text) => {
  const p = join(folder, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text);
};
putFolder('a.ts', 'bar(1);\n');
putFolder(
  '.vscode/settings.json',
  JSON.stringify({ 'typescript.tsserver.log': 'verbose' }, null, 2),
);
if (variant === 'ws-control') {
  putFolder('lib.typeshade.d.ts', LIB_TEXT);
  if (withTsconfig) putFolder('tsconfig.json', TSCONFIG_TEXT);
}
const EXPECT = {
  variant,
  withTsconfig,
  scheme: SCHEME,
  ambientPath: AMBIENT_PATH,
  targetLine0,
  targetLine1: targetLine0 + 1,
  libLength: LIB_TEXT.length,
};

put(
  'package.json',
  JSON.stringify(
    {
      name: 'web-f12',
      displayName: 'TypeShade web F12 measurement',
      publisher: 'typeshade',
      version: '0.0.1',
      engines: { vscode: '^1.90.0' },
      browser: './extension.js',
      activationEvents: ['onStartupFinished', 'onLanguage:typescript'],
      contributes: {
        typescriptServerPlugins: [{ name: PLUGIN, enableForWorkspaceTypeScriptVersions: true }],
      },
    },
    null,
    2,
  ),
);

// The extension host side. Candidate (b) registers a read-only provider; (a) registers nothing.
put(
  'extension.js',
  `
const vscode = require('vscode');
const LIB_TEXT = ${JSON.stringify(LIB_TEXT)};
const TSCONFIG_TEXT = ${JSON.stringify(TSCONFIG_TEXT)};
const WITH_TSCONFIG = ${JSON.stringify(withTsconfig)};
const PROVIDER = ${JSON.stringify(PROVIDER)};
const SCHEME = ${JSON.stringify(SCHEME)};
const enc = new TextEncoder();
const files = { '/lib.typeshade.d.ts': LIB_TEXT };
if (WITH_TSCONFIG) files['/tsconfig.json'] = TSCONFIG_TEXT;
exports.activate = function activate(context) {
  console.log('[f12-ext] activated; provider=' + PROVIDER);
  if (!PROVIDER) return;
  const emitter = new vscode.EventEmitter();
  const fs = {
    onDidChangeFile: emitter.event,
    watch: () => new vscode.Disposable(() => {}),
    stat(uri) {
      console.log('[f12-ext] stat ' + uri.toString());
      if (uri.path === '/') return { type: vscode.FileType.Directory, ctime: 0, mtime: 0, size: 0, permissions: vscode.FilePermission.Readonly };
      if (!(uri.path in files)) throw vscode.FileSystemError.FileNotFound(uri);
      return { type: vscode.FileType.File, ctime: 0, mtime: 0, size: enc.encode(files[uri.path]).length, permissions: vscode.FilePermission.Readonly };
    },
    readDirectory(uri) {
      console.log('[f12-ext] readDirectory ' + uri.toString());
      return Object.keys(files).map((p) => [p.slice(1), vscode.FileType.File]);
    },
    createDirectory() { throw vscode.FileSystemError.NoPermissions(); },
    readFile(uri) {
      console.log('[f12-ext] readFile ' + uri.toString());
      if (!(uri.path in files)) throw vscode.FileSystemError.FileNotFound(uri);
      return enc.encode(files[uri.path]);
    },
    writeFile() { throw vscode.FileSystemError.NoPermissions(); },
    delete() { throw vscode.FileSystemError.NoPermissions(); },
    rename() { throw vscode.FileSystemError.NoPermissions(); },
  };
  context.subscriptions.push(
    vscode.workspace.registerFileSystemProvider(SCHEME, fs, { isCaseSensitive: true, isReadonly: true }),
  );
};
exports.deactivate = function deactivate() {};
`,
);

// The stub plugin (runs in the web tsserver worker). It returns one fixed definition location
// for any definition request in a .ts file, and, when asked, answers readFile / fileExists
// for the ambient path (and the tsconfig.json beside it) from memory.
const body = `
const LIB_TEXT = ${JSON.stringify(LIB_TEXT)};
const TSCONFIG_TEXT = ${JSON.stringify(TSCONFIG_TEXT)};
const WITH_TSCONFIG = ${JSON.stringify(withTsconfig)};
const AMBIENT_PATH = ${JSON.stringify(AMBIENT_PATH)};
const TSCONFIG_PATH = AMBIENT_PATH.replace(/lib\\.typeshade\\.d\\.ts$/, 'tsconfig.json');
const ANSWERS = ${JSON.stringify(PLUGIN_ANSWERS)};
const TARGET_START = ${targetStart};
function init(modules) {
  const ts = modules.typescript;
  return {
    create(info) {
      const logger = info.project.projectService.logger;
      const log = (m) => { logger.info('[f12-plugin] ' + m); try { console.log('[f12-plugin] ' + m); } catch (e) {} };
      log('create() ran; ts ' + ts.version + '; answers=' + ANSWERS + '; ambient ' + AMBIENT_PATH + '; tsconfig ' + WITH_TSCONFIG);
      const host = info.serverHost;
      if (ANSWERS) {
        const memory = { [AMBIENT_PATH]: LIB_TEXT };
        if (WITH_TSCONFIG) memory[TSCONFIG_PATH] = TSCONFIG_TEXT;
        const readFile = host.readFile.bind(host);
        const fileExists = host.fileExists.bind(host);
        host.readFile = (p, enc) => {
          if (p in memory) { log('serverHost.readFile ' + p + ' -> memory'); return memory[p]; }
          return readFile(p, enc);
        };
        host.fileExists = (p) => {
          if (p in memory) { log('serverHost.fileExists ' + p + ' -> true (memory)'); return true; }
          return fileExists(p);
        };
      }
      const ls = info.languageService;
      const proxy = Object.create(null);
      for (const k of Object.keys(ls)) { proxy[k] = (...a) => ls[k].apply(ls, a); }
      const def = () => ({
        fileName: AMBIENT_PATH,
        textSpan: { start: TARGET_START, length: 3 },
        kind: ts.ScriptElementKind.functionElement,
        name: 'bar',
        containerKind: ts.ScriptElementKind.unknown,
        containerName: '',
      });
      proxy.getDefinitionAtPosition = (fileName, position) => {
        if (!fileName.endsWith('a.ts')) return ls.getDefinitionAtPosition(fileName, position);
        log('getDefinitionAtPosition ' + fileName + ' ' + position + ' -> ' + AMBIENT_PATH);
        return [def()];
      };
      proxy.getDefinitionAndBoundSpan = (fileName, position) => {
        if (!fileName.endsWith('a.ts')) return ls.getDefinitionAndBoundSpan(fileName, position);
        log('getDefinitionAndBoundSpan ' + fileName + ' ' + position + ' -> ' + AMBIENT_PATH);
        return { definitions: [def()], textSpan: { start: 0, length: 3 } };
      };
      return proxy;
    },
  };
}
export default init;
`;
const dir = `node_modules/${PLUGIN}`;
put(`${dir}/plugin.mjs`, body);
put(
  `${dir}/package.json`,
  JSON.stringify(
    {
      name: PLUGIN,
      version: '0.0.1',
      main: './plugin.mjs',
      browser: './plugin.mjs',
      type: 'module',
    },
    null,
    2,
  ),
);

put(
  'test/index.js',
  `const EXPECT = ${JSON.stringify(EXPECT)};\n` +
    readFileSync(join(here, 'tests/index.js'), 'utf8'),
);
console.log('ext generated', JSON.stringify(EXPECT));
