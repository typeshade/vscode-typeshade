// === The extension's .vsix files: staged in clean directories, then packed by vsce ===
//
// `docs/design.md` §7. Run after `npm run build`: `node scripts/package-extension.mjs`. There is one
// package for each platform VS Code names. Without an option the script packs the one of the machine
// it runs on; `--target linux-arm64`, repeated, names others, and `--target all` packs all ten.
//
// A package lands at `out/vscode-typeshade-<target>-<version>.vsix`, and the directory it was packed
// from stays at `out/stage/<target>`, which is exactly what the `.vsix` unpacks to. The electron and
// the web suites run against such a directory (`TYPESHADE_EXTENSION_PATH`).
//
// Why a staging directory. vsce packs the directory the manifest sits in, and
// `packages/vscode-typeshade/` holds the sources, the tests and a manifest with workspace
// dependencies. A stage holds only what ships. In every package:
//
//   package.json          the extension's manifest, without its scripts and dev dependencies,
//                         and with the plugin as its one dependency
//   dist/web/extension.js
//                         the extension's entry in VS Code for the Web, which the manifest's
//                         `browser` field names: a stub over `vscode` (`docs/playground-bridge.md`
//                         §4). The desktop packages carry it too, for the tag that `browser` gives
//                         them: the Marketplace keeps the tags of an extension, not of a package,
//                         and VS Code offers the web package only while the extension has the tag
//                         `__web_extension`.
//   README.md, CHANGELOG.md
//                         the extension's own, from packages/vscode-typeshade/
//   LICENSE, NOTICE       the repository's, which the extension's directory does not have
//                         (Apache 2.0, section 4d, asks a redistribution to carry the NOTICE)
//   node_modules/@typeshade/tsserver-plugin/
//                         the plugin, as a REAL directory with a minimal package.json: VS Code
//                         hands the extension's directory to tsserver as a probe location, and
//                         tsserver resolves the plugin from its node_modules. In the workspace that
//                         path is a symlink npm created; a symlink is not what a .vsix can carry.
//
// In a desktop package only:
//
//   dist/extension.js     the extension's bundle, which the manifest's `main` names
//   dist/webview/canvas.js
//                         the Canvas tab's webview script, which the panel loads by its own uri;
//                         the webview's `localResourceRoots` is this one directory
//   plugin index.js       the CommonJS bundle the desktop tsserver requires, named by `main`
//   plugin lib.typeshade.d.ts
//                         the ambient library beside `index.js`, where a definition of an ambient
//                         name opens (the compiler's change 0143)
//
// In the web package only:
//
//   plugin index.web.js   the ES module the web tsserver worker imports, named by `browser`; the web
//                         host reads only `browser`. The extension's manifest has no `main` here.
//
// vsce reads the plugin as a production dependency through `npm list`, which is what makes it
// pack that one directory of node_modules and nothing else.
//
// `--local` stamps the version with the time (`scripts/package-options.mjs`), for a package that is
// built from a checkout and installed over an earlier one while VS Code is open. A release never
// takes it: `publish-extension.yml` holds the version to the tag.

import { spawn } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localVersion, packCommand, readOptions, vsixName } from './package-options.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = join(root, 'packages/vscode-typeshade');
const pluginPkg = join(root, 'packages/tsserver-plugin');
/** Pinned, so the tool that packs a release is the one this script was checked with. */
const VSCE = '@vscode/vsce@4.0.0';

const { local, targets } = readOptions(process.argv.slice(2), {
  platform: process.platform,
  arch: process.arch,
  alpine: existsSync('/etc/alpine-release'),
});
const manifest = readJson(join(pkg, 'package.json'));
const plugin = readJson(join(pluginPkg, 'package.json'));
const version = local ? localVersion(manifest.version, new Date()) : manifest.version;

/** The manifest fields that name an entry point, and so differ between the packages. */
const ENTRIES = {
  desktop: { extension: ['main', 'browser'], plugin: { main: './index.js' } },
  web: { extension: ['browser'], plugin: { browser: './index.web.js' } },
};

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function writeJson(path, value) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

/** Copies `from` to `to`, and makes the directory of `to`. */
function copy(from, to) {
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
}

/** Throws unless the `field` of `dir`'s package.json is a `./` path to a non-empty file.
 *
 *  The entry points are checked here because nothing downstream checks them all: vsce verifies that
 *  the extension's `browser` file exists and never opens the plugin's package.json, and a `browser`
 *  that names a missing file fails in a browser worker, not at build time. */
function requireEntry(dir, field) {
  const file = readJson(join(dir, 'package.json'))[field];
  if (typeof file !== 'string' || !file.startsWith('./')) {
    throw new Error(
      `${join(dir, 'package.json')}: "${field}" is ${JSON.stringify(file)}, not a ./ path`,
    );
  }
  const path = join(dir, file);
  if (!existsSync(path) || !statSync(path).isFile() || statSync(path).size === 0) {
    throw new Error(
      `${join(dir, 'package.json')}: "${field}" names ${file}, which the stage lacks`,
    );
  }
}

/** Writes what the package of `target` ships to `out/stage/<target>`, and returns the directory. */
function stage(target) {
  const dir = join(root, 'out/stage', target);
  const pluginDir = join(dir, 'node_modules', plugin.name);
  rmSync(dir, { recursive: true, force: true });

  copy(join(pkg, 'dist/web/extension.js'), join(dir, 'dist/web/extension.js'));
  if (target === 'web') {
    copy(join(pluginPkg, 'dist/index.web.js'), join(pluginDir, 'index.web.js'));
  } else {
    copy(join(pkg, 'dist/extension.js'), join(dir, 'dist/extension.js'));
    copy(join(pkg, 'dist/webview/canvas.js'), join(dir, 'dist/webview/canvas.js'));
    copy(join(pluginPkg, 'dist/index.js'), join(pluginDir, 'index.js'));
    copy(join(pluginPkg, 'dist/lib.typeshade.d.ts'), join(pluginDir, 'lib.typeshade.d.ts'));
  }
  for (const file of ['README.md', 'CHANGELOG.md']) copy(join(pkg, file), join(dir, file));
  for (const file of ['LICENSE', 'NOTICE']) copy(join(root, file), join(dir, file));

  const entries = ENTRIES[target === 'web' ? 'web' : 'desktop'];
  writeJson(join(pluginDir, 'package.json'), {
    name: plugin.name,
    version: plugin.version,
    license: plugin.license,
    ...entries.plugin,
  });
  const shipped = { ...manifest, version };
  for (const key of ['scripts', 'devDependencies', 'private']) delete shipped[key];
  if (!entries.extension.includes('main')) delete shipped.main;
  shipped.dependencies = { [plugin.name]: plugin.version };
  writeJson(join(dir, 'package.json'), shipped);

  for (const field of entries.extension) requireEntry(dir, field);
  for (const field of Object.keys(entries.plugin)) requireEntry(pluginDir, field);
  return dir;
}

/** Packs the stage of `target` with vsce. */
async function pack(target) {
  const file = vsixName(manifest.name, target, version);
  const [command, args, options] = packCommand(VSCE, target, file, stage(target), process.platform);
  await new Promise((done, failed) => {
    spawn(command, args, options)
      .on('error', failed)
      .on('close', (code) =>
        code === 0 ? done() : failed(new Error(`vsce exited with ${code} for ${target}`)),
      );
  });
  console.log(`packaged ${join(root, 'out', file)}`);
}

// The first package alone, because it is the run in which npx installs vsce.
await pack(targets[0]);
await Promise.all(targets.slice(1).map(pack));
