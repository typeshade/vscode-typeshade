export const LOCAL: '--local';
export const TARGETS: readonly string[];
export function nativePackage(target: string): string;
export function requirePackable(target: string, platform: NodeJS.Platform): void;
export interface Host {
  readonly platform: NodeJS.Platform;
  readonly arch: string;
  readonly alpine: boolean;
}
export function hostTarget(host: Host): string;
export function readOptions(
  args: readonly string[],
  host: Host,
): { local: boolean; targets: string[] };
export function localVersion(version: string, now: Date): string;
export function vsixName(name: string, target: string, version: string): string;
export function packCommand(
  vsce: string,
  target: string,
  file: string,
  cwd: string,
  platform: NodeJS.Platform,
): [string, string[], { cwd: string; stdio: 'inherit'; shell: boolean }];
