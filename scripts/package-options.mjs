// What `scripts/package-extension.mjs` decides before it packs: the version of the package and how
// `npx` is started. It is apart from the script, which packs when it is imported, so that a test
// can read both.

/** The one option of the script: stamp the version, for a package that is installed locally. */
export const LOCAL = '--local';

/** True for `--local`, false for no argument. Throws for anything else. */
export function readLocal(args) {
  const unknown = args.filter((arg) => arg !== LOCAL);
  if (unknown.length > 0) {
    throw new Error(`unknown argument ${unknown.join(' ')}: the script takes ${LOCAL} only`);
  }
  return args.includes(LOCAL);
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

/** The arguments of `execFileSync` that pack `cwd` into `../<file>` with the pinned `vsce`.
 *
 *  `npx` is `npx.cmd` on Windows, which only a shell starts. A shell reads the arguments again, so
 *  the output is a path relative to `cwd`: an absolute one can hold a space. */
export function packCommand(vsce, file, cwd, platform) {
  return [
    'npx',
    ['-y', vsce, 'package', '--out', `../${file}`],
    { cwd, stdio: 'inherit', shell: platform === 'win32' },
  ];
}
