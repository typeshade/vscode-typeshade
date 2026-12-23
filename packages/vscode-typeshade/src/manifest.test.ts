// The manifest is the one part of an extension nothing else can check: a command with a typo in
// its id registers fine and never appears, and a missing `enableForWorkspaceTypeScriptVersions`
// makes the plugin silently do nothing in every repository that pins its own TypeScript. These
// assertions are `docs/design.md` §4's two tables, written out.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

interface Manifest {
  activationEvents: string[];
  engines: Record<string, string>;
  main: string;
  browser?: string;
  type?: string;
  capabilities?: unknown;
  extensionKind?: unknown;
  contributes: {
    typescriptServerPlugins: { name: string; enableForWorkspaceTypeScriptVersions?: boolean }[];
    commands: { command: string; title: string }[];
    menus: { commandPalette: { command: string; when: string }[] };
    configuration: { properties: Record<string, { type: string; default: unknown }> };
  };
}

const HERE = dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(readFileSync(join(HERE, '..', 'package.json'), 'utf8')) as Manifest;

describe('the extension manifest', () => {
  it('contributes the plugin, for the workspace TypeScript too', () => {
    // Without the second flag the plugin loads only under VS Code's bundled TypeScript, and a
    // repository that pins its own (which every repository with a `.shade.ts` file in it does)
    // would get nothing, with no error anywhere.
    expect(manifest.contributes.typescriptServerPlugins).toEqual([
      { name: '@typeshade/tsserver-plugin', enableForWorkspaceTypeScriptVersions: true },
    ]);
  });

  it('activates on TypeScript, its own uri and its ambient file system, and on nothing else', () => {
    // No `workspaceContains:**/*.shade.ts`: it would fire the extension in projects that have
    // shaders but no open shader, for no benefit. Commands activate implicitly from 1.74; the
    // uri handler the site's Open in VS Code reaches does not (docs/playground-bridge.md §2.2).
    expect(manifest.activationEvents).toEqual([
      'onLanguage:typescript',
      'onUri',
      'onFileSystem:typeshade-ambient',
    ]);
    expect(manifest.engines.vscode).toBe('^1.94.0');
  });

  it("declares §4's eight commands, with §4's titles", () => {
    expect(manifest.contributes.commands).toEqual([
      { command: 'typeshade.showWgsl', title: 'TypeShade: Show WGSL' },
      { command: 'typeshade.showGlsl', title: 'TypeShade: Show GLSL' },
      { command: 'typeshade.showReflection', title: 'TypeShade: Show Reflection' },
      { command: 'typeshade.showCanvas', title: 'TypeShade: Show Canvas' },
      { command: 'typeshade.runEntry', title: 'TypeShade: Run Entry on CPU' },
      { command: 'typeshade.copyOutput', title: 'TypeShade: Copy Output' },
      { command: 'typeshade.openInPlayground', title: 'TypeShade: Open in Playground' },
      { command: 'typeshade.openPlaygroundLink', title: 'TypeShade: Open Playground Link' },
    ]);
  });

  it('hides every command but one in the palette unless the file is a shader', () => {
    // §4: "Every command is enabled only when the active editor's file carries the directive."
    // A command missing from this list is one that shows up in every TypeScript project.
    const gated = new Map(
      manifest.contributes.menus.commandPalette.map((entry) => [entry.command, entry.when]),
    );
    // The one exception opens a link into a new folder, so it is for a window with no shader in
    // it yet, and it has no entry: a command without one is in the palette everywhere.
    for (const { command } of manifest.contributes.commands) {
      if (command === 'typeshade.openPlaygroundLink') expect(gated.has(command)).toBe(false);
      else expect(gated.get(command)).toBe('typeshade.isShader');
    }
  });

  it("declares §4's five settings, with §4's defaults", () => {
    const properties = manifest.contributes.configuration.properties;
    expect(
      Object.fromEntries(
        Object.entries(properties).map(([name, schema]) => [name, schema.default]),
      ),
    ).toEqual({
      'typeshade.preview.autoUpdate': true,
      'typeshade.preview.debounceMs': 300,
      'typeshade.diagnostics.replace': true,
      'typeshade.debug.precision': 'f32',
      'typeshade.trace.server': 'off',
    });
    expect(properties['typeshade.preview.debounceMs'].type).toBe('number');
    expect(properties['typeshade.diagnostics.replace'].type).toBe('boolean');
  });

  it('points at the bundle the build writes, not at a source file', () => {
    expect(manifest.main).toBe('./dist/extension.js');
  });

  it('declares the web entry beside `main`, and leaves the rest of the desktop contract alone', () => {
    // `browser` is what makes vsce tag the extension `workspace,web` and the web host load it. The
    // desktop host reads `main` and ignores `browser`, which the electron suite on the packaged
    // stage shows; these are the other fields a web declaration could have disturbed.
    expect(manifest.browser).toBe('./dist/web/extension.js');
    expect(manifest.main).toBe('./dist/extension.js');
    expect(manifest.engines.vscode).toBe('^1.94.0');
    // The web extension host refuses an ES module, and `type: module` would make node read
    // `dist/extension.js` as one; the `.mjs` extension is the same refusal spelled another way.
    expect(manifest.type).not.toBe('module');
    expect(manifest.browser).not.toMatch(/\.mjs$/);
    // No declaration on purpose: `extensionKind` is inferred by vsce from `main` and `browser`, and
    // `capabilities` (virtual and untrusted workspaces) has not been measured on the web.
    expect(manifest.extensionKind).toBeUndefined();
    expect(manifest.capabilities).toBeUndefined();
  });

  it('names a web entry point that has a source, and a bundle the build writes for it', () => {
    const entry = manifest.browser?.replace(/^\.\/dist\//, '').replace(/\.js$/, '');
    expect(entry).toBe('web/extension');
    expect(existsSync(join(HERE, 'extension.web.ts'))).toBe(true);
    expect(
      existsSync(join(HERE, '..', manifest.browser ?? '')),
      'dist/web/extension.js is missing; run npm run build',
    ).toBe(true);
  });
});

describe('the notice every package carries', () => {
  it('holds each third-party section of the pinned compiler, which the bundles contain', () => {
    const root = join(HERE, '../../..');
    const compiler = readFileSync(join(root, 'vendor/typeshade/NOTICE'), 'utf8');
    const thirdParty = compiler.slice(compiler.indexOf('-'.repeat(80)));
    expect(thirdParty).toContain('World Wide Web Consortium');
    expect(readFileSync(join(root, 'NOTICE'), 'utf8')).toContain(thirdParty);
  });
});
