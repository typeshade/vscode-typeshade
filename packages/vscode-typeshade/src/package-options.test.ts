import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  TARGETS,
  hostTarget,
  localVersion,
  nativePackage,
  packCommand,
  readOptions,
  requirePackable,
  vsixName,
} from '../../../scripts/package-options.mjs';

const HOST = { platform: 'linux', arch: 'x64', alpine: false } as const;

describe('the version of a local package', () => {
  it('is the UTC time in the patch, in the form that VS Code orders', () => {
    const first = localVersion('0.3.0', new Date('2026-12-22T04:41:00Z'));
    const later = localVersion('0.3.7', new Date('2026-12-22T04:41:01Z'));
    expect(first).toBe('0.3.20261222044100');
    expect(Number(later.split('.')[2])).toBeGreaterThan(Number(first.split('.')[2]));
    expect(Number.isSafeInteger(Number(first.split('.')[2]))).toBe(true);
  });
});

describe('the options of the script', () => {
  it('packs for the machine it runs on when no target is named', () => {
    expect(readOptions([], HOST)).toEqual({ local: false, targets: ['linux-x64'] });
    expect(readOptions(['--local'], HOST)).toEqual({ local: true, targets: ['linux-x64'] });
  });

  it('takes one target, several, or all of them', () => {
    expect(readOptions(['--target', 'web'], HOST).targets).toEqual(['web']);
    expect(
      readOptions(['--target', 'web', '--local', '--target', 'darwin-x64'], HOST).targets,
    ).toEqual(['web', 'darwin-x64']);
    expect(readOptions(['--target', 'all'], HOST).targets).toEqual(TARGETS);
  });

  it('refuses a target or an argument it does not know', () => {
    expect(() => readOptions(['--target', 'linux-ia32'], HOST)).toThrow(
      'unknown target linux-ia32',
    );
    expect(() => readOptions(['--target'], HOST)).toThrow('unknown target undefined');
    expect(() => readOptions(['--locl'], HOST)).toThrow('unknown argument --locl');
  });
});

describe("the machine's own target", () => {
  it('is the name VS Code gives it, where that differs from what Node says', () => {
    expect(hostTarget({ platform: 'win32', arch: 'arm64', alpine: false })).toBe('win32-arm64');
    expect(hostTarget({ platform: 'linux', arch: 'arm', alpine: false })).toBe('linux-armhf');
    expect(hostTarget({ platform: 'linux', arch: 'x64', alpine: true })).toBe('alpine-x64');
  });

  it('is an error where VS Code has none', () => {
    expect(() => hostTarget({ platform: 'freebsd', arch: 'x64', alpine: false })).toThrow(
      'no package for freebsd-x64',
    );
  });
});

describe("TypeScript's native program for a target", () => {
  const lock = JSON.parse(
    readFileSync(fileURLToPath(new URL('../../../package-lock.json', import.meta.url)), 'utf8'),
  ) as { packages: Record<string, { version: string; integrity?: string }> };

  it('is in package-lock.json for every desktop target, at the version of typescript-7', () => {
    const { version } = lock.packages['node_modules/typescript-7'];
    for (const target of TARGETS.filter((each) => each !== 'web')) {
      const native = lock.packages[`node_modules/${nativePackage(target)}`];
      expect(native?.version, target).toBe(version);
      expect(native.integrity, target).toMatch(/^sha512-/);
    }
    // `@typeshade/mcp` asks the same one, and so does the wasm build of the web package.
    expect(lock.packages['node_modules/@typescript/typescript-wasip1-wasm'].version).toBe(version);
    expect(lock.packages['packages/mcp-server/node_modules/typescript'].version).toBe(version);
  });

  it("takes npm's name for it", () => {
    expect(nativePackage('alpine-arm64')).toBe('@typescript/typescript-linux-arm64');
    expect(nativePackage('linux-armhf')).toBe('@typescript/typescript-linux-arm');
    expect(nativePackage('win32-x64')).toBe('@typescript/typescript-win32-x64');
  });

  it('is not packed on Windows for a system with an executable bit', () => {
    expect(() => requirePackable('darwin-arm64', 'win32')).toThrow('packed on Linux or macOS');
    for (const target of ['win32-x64', 'web']) requirePackable(target, 'win32');
    for (const target of TARGETS) requirePackable(target, 'linux');
  });
});

describe('the command that packs', () => {
  const file = vsixName('a', 'win32-x64', '0.3.0');
  const at = (platform: NodeJS.Platform) =>
    packCommand('@vscode/vsce@4.0.0', 'win32-x64', file, '/my work/out/stage/win32-x64', platform);

  it('starts npx through a shell on Windows only', () => {
    expect(at('win32')[2].shell).toBe(true);
    expect(at('linux')[2].shell).toBe(false);
    expect(at('darwin')[2].shell).toBe(false);
  });

  it('names the target, and hands the shell no argument with a space, wherever the checkout is', () => {
    expect(at('win32')[1]).toEqual([
      '-y',
      '@vscode/vsce@4.0.0',
      'package',
      '--target',
      'win32-x64',
      '--out',
      '../../a-win32-x64-0.3.0.vsix',
    ]);
  });
});
