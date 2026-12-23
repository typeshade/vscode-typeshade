// What `scripts/package-extension.mjs` decides before it packs: the platforms, the version, the
// names of the packages and how `npx` is started. It is apart from the script, which packs when it
// is imported, so that a test can read all of it.

/** Stamp the version, for a package that is installed locally. */
export const LOCAL = '--local';

/** Every platform the extension is published for, by the names VS Code gives them. `web` is VS Code
 *  for the Web. */
export const TARGETS = [
  'win32-x64',
  'win32-arm64',
  'linux-x64',
  'linux-arm64',
  'linux-armhf',
  'darwin-x64',
  'darwin-arm64',
  'alpine-x64',
  'alpine-arm64',
  'web',
];

/** The npm package that holds TypeScript's native program for a desktop target. VS Code calls the
 *  32-bit ARM Linux `armhf` and npm calls it `arm`. The Linux program is static, so Alpine takes the
 *  same one. */
export function nativePackage(target) {
  const [os, arch] = target.split('-');
  return `@typescript/typescript-${os === 'alpine' ? 'linux' : os}-${arch === 'armhf' ? 'arm' : arch}`;
}

/** Throws when `platform` cannot pack `target` correctly. Windows keeps no executable bit, and VS Code
 *  on Linux and macOS unpacks the program with the bits the package has. */
export function requirePackable(target, platform) {
  if (platform === 'win32' && target !== 'web' && !target.startsWith('win32-')) {
    throw new Error(`${target} is packed on Linux or macOS: a file on Windows is not executable`);
  }
}

/** The target of the machine the script runs on. Throws when VS Code has none for it. */
export function hostTarget({ platform, arch, alpine }) {
  const os = platform === 'linux' && alpine ? 'alpine' : platform;
  const target = `${os}-${os === 'linux' && arch === 'arm' ? 'armhf' : arch}`;
  if (!TARGETS.includes(target)) {
    throw new Error(`no package for ${target}: name one with --target (${TARGETS.join(', ')})`);
  }
  return target;
}

/** Reads `--local` and `--target <name>`, which may be repeated; `--target all` is every target.
 *  With no target the machine's own is packed. Throws for anything else. */
export function readOptions(args, host) {
  let local = false;
  const targets = new Set();
  for (let at = 0; at < args.length; at++) {
    if (args[at] === LOCAL) {
      local = true;
    } else if (args[at] === '--target') {
      const target = args[++at];
      if (target === 'all') TARGETS.forEach((each) => targets.add(each));
      else if (TARGETS.includes(target)) targets.add(target);
      else throw new Error(`unknown target ${target}: one of ${TARGETS.join(', ')}, or all`);
    } else {
      throw new Error(
        `unknown argument ${args[at]}: the script takes ${LOCAL} and --target <name>`,
      );
    }
  }
  return { local, targets: targets.size > 0 ? [...targets] : [hostTarget(host)] };
}

/** `version` with its patch replaced by the UTC time, `0.3.0` to `0.3.20261222044100`.
 *
 *  VS Code keeps each version of an extension in a directory of its own, so a new version installs
 *  while a window holds the old one open. It is a plain `major.minor.patch`, since vsce and VS Code
 *  order those, and a later stamp is a later version. */
export function localVersion(version, now) {
  const [major, minor] = version.split('.');
  const stamp = now.toISOString().replace(/\D/g, '').slice(0, 14);
  return `${major}.${minor}.${stamp}`;
}

/** The file name of one package, `vscode-typeshade-linux-x64-0.3.0.vsix`, as vsce itself names it. */
export function vsixName(name, target, version) {
  return `${name}-${target}-${version}.vsix`;
}

/** The arguments of `spawn` that pack `cwd`, a stage two directories below `out/`, into `out/` with
 *  the pinned `vsce`.
 *
 *  `npx` is `npx.cmd` on Windows, which only a shell starts. A shell reads the arguments again, so
 *  the output is a path relative to `cwd`: an absolute one can hold a space. */
export function packCommand(vsce, target, file, cwd, platform) {
  return [
    'npx',
    ['-y', vsce, 'package', '--target', target, '--out', `../../${file}`],
    { cwd, stdio: 'inherit', shell: platform === 'win32' },
  ];
}
