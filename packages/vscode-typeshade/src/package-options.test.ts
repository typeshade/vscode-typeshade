import { describe, expect, it } from 'vitest';
import { localVersion, packCommand, readLocal } from '../../../scripts/package-options.mjs';

describe('the version of a local package', () => {
  it('is the UTC time in the patch, in the form that VS Code orders', () => {
    const first = localVersion('0.3.0', new Date('2026-12-22T04:41:00Z'));
    const later = localVersion('0.3.7', new Date('2026-12-22T04:41:01Z'));
    expect(first).toBe('0.3.20261222044100');
    expect(Number(later.split('.')[2])).toBeGreaterThan(Number(first.split('.')[2]));
    expect(Number.isSafeInteger(Number(first.split('.')[2]))).toBe(true);
  });

  it('is asked for with --local, and any other argument is refused', () => {
    expect(readLocal([])).toBe(false);
    expect(readLocal(['--local'])).toBe(true);
    expect(() => readLocal(['--locl'])).toThrow('unknown argument --locl');
  });
});

describe('the command that packs', () => {
  const at = (platform: NodeJS.Platform) =>
    packCommand('@vscode/vsce@4.0.0', 'a-0.3.0.vsix', '/my work/out/extension', platform);

  it('starts npx through a shell on Windows only', () => {
    expect(at('win32')[2].shell).toBe(true);
    expect(at('linux')[2].shell).toBe(false);
    expect(at('darwin')[2].shell).toBe(false);
  });

  it('hands the shell no argument with a space, wherever the checkout is', () => {
    expect(at('win32')[1]).toEqual([
      '-y',
      '@vscode/vsce@4.0.0',
      'package',
      '--out',
      '../a-0.3.0.vsix',
    ]);
  });
});
