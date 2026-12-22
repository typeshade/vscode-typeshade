export const LOCAL: '--local';
export function readLocal(args: readonly string[]): boolean;
export function localVersion(version: string, now: Date): string;
export function packCommand(
  vsce: string,
  file: string,
  cwd: string,
  platform: NodeJS.Platform,
): [string, string[], { cwd: string; stdio: 'inherit'; shell: boolean }];
