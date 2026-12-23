import { describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { WEB_AMBIENT_LIB_PATH } from './ambient-paths.js';
import {
  BROKEN,
  CLEAN,
  DOCUMENTED,
  LIB,
  MAIN,
  PACKAGE_JSON,
  PACKAGE_SHADER,
  SYNTAX,
  USES_PACKAGE,
} from './fixtures.js';
import { DRIVER } from './web-driver.js';

const WEB_BUNDLE = fileURLToPath(new URL('../dist/index.web.js', import.meta.url));
const DESKTOP_BUNDLE = fileURLToPath(new URL('../dist/index.js', import.meta.url));
const AMBIENT_LIB = fileURLToPath(new URL('../dist/lib.typeshade.d.ts', import.meta.url));
const WASM = fileURLToPath(new URL('../dist/tsc.wasm.gz', import.meta.url));
/** Any file inside this repository resolves the workspace's own `typescript`, which is the
 *  stand-in for the instance a real host hands the plugin. */
const TS_FROM = fileURLToPath(import.meta.url);

/** The bytes of a bundle whose size a browser worker pays for on every start. The measured size
 *  is about 2.6 MiB; this is the ceiling, not the target. */
const SIZE_LIMIT = 4 * 1024 * 1024;

interface Case {
  readonly name: string;
  readonly files: Readonly<Record<string, string>>;
  readonly serverOnly?: Readonly<Record<string, string>>;
  readonly diagnosticsOf: readonly string[];
  readonly probes?: readonly { file: string; find: string; delta: number }[];
}

interface Diagnostic {
  code: number;
  source?: string;
  text: string;
}

interface CaseResult {
  name: string;
  createThrew?: string;
  decorationFailed?: boolean;
  /** What the plugin answered before the compiler ran, and after. */
  early: Record<string, Diagnostic[] | { threw: string }>;
  diagnostics: Record<string, Diagnostic[] | { threw: string }>;
  hover: ({ display: string; documentation: string } | null | { threw: string })[];
  definition: unknown[];
}

interface DriverOutput {
  globalsLeft: string[];
  /** How often the bundle fetched the compiler's wasm build. */
  fetched: number;
  results: CaseResult[];
}

/** Runs `cases` against one bundle in a child node process and returns what it printed.
 *  The web bundle is copied to a `.mjs` first: node reads a `.js` with no `type` as CommonJS. */
async function drive(options: {
  kind: 'web' | 'desktop';
  mode: 'semantic' | 'partial';
  stripGlobals: boolean;
  nodeLikeShim?: boolean;
  /** Send the plugin the extension's configuration, as a server that is the only one gets it. */
  alone?: boolean;
  /** Another desktop bundle than the built one. */
  bundle?: string;
  /** How many downloads of the wasm build fail first. */
  failures?: number;
  /** The wasm build the bundle's `fetch` gets; `null` is a server that has none. */
  wasm?: string | null;
  cases: readonly Case[];
}): Promise<DriverOutput> {
  const dir = mkdtempSync(join(tmpdir(), 'typeshade-web-'));
  try {
    // The desktop bundle stays where it is: it finds the native compiler from its own place.
    const bundle =
      options.kind === 'web' ? join(dir, 'plugin.mjs') : (options.bundle ?? DESKTOP_BUNDLE);
    if (options.kind === 'web') cpSync(WEB_BUNDLE, bundle);
    const config = join(dir, 'config.json');
    const wasm = options.wasm === null ? undefined : (options.wasm ?? WASM);
    writeFileSync(config, JSON.stringify({ ...options, wasm, bundle, tsFrom: TS_FROM }));
    const driver = join(dir, 'driver.mjs');
    writeFileSync(driver, DRIVER);
    let stdout: string;
    try {
      // Awaited and not synchronous: a worker that blocks for a minute loses vitest's own calls.
      ({ stdout } = await promisify(execFile)(process.execPath, [driver, config], {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      }));
    } catch (error) {
      // The child's own stderr is what says which global or module it reached for.
      const stderr = (error as { stderr?: string }).stderr ?? '';
      throw new Error(`the ${options.kind} bundle failed in the child process:\n${stderr}`, {
        cause: error,
      });
    }
    return JSON.parse(stdout.trim().split('\n').at(-1) ?? '') as DriverOutput;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function codesOf(
  result: CaseResult,
  file: string,
  when: 'early' | 'diagnostics' = 'diagnostics',
): number[] {
  const found = result[when][file];
  if (found === undefined || !Array.isArray(found)) {
    throw new Error(`no diagnostics for ${file}: ${JSON.stringify(found)}`);
  }
  return found.map((d) => d.code);
}

/** A result without its log lines and without what came before the compiler ran, which the desktop
 *  never waits for: the comparison is about what an editor shows in the end. */
function settled(result: CaseResult & { logs?: string[] }): Omit<CaseResult, 'logs' | 'early'> {
  const { logs, early, ...rest } = result;
  void logs;
  void early;
  return rest;
}

const PLAIN_TS = `const n: number = 'not a number'\nexport { n }\n`;

describe('the web bundle, as a file', () => {
  it('exists, is an ES module with a default export, and stays under the size ceiling', () => {
    // `npm run build` must have run: `npm run check` does it first.
    expect(existsSync(WEB_BUNDLE), `${WEB_BUNDLE} is missing; run npm run build`).toBe(true);
    const text = readFileSync(WEB_BUNDLE, 'utf8');
    // Minified, so the export is `export{X as default}`; unminified it would be `export default`.
    expect(text).toMatch(/export\s*\{[^}]*\bas default\b[^}]*\}|export default/);
    // The string "module.exports" appears inside TypeScript's own emitter text, so what is
    // ruled out is the assignment a CommonJS footer would add.
    expect(text).not.toMatch(/(^|[;\n])\s*module\.exports\s*=/);
    expect(statSync(WEB_BUNDLE).size).toBeLessThan(SIZE_LIMIT);
  });

  it('requires nothing from node', () => {
    const text = readFileSync(WEB_BUNDLE, 'utf8');
    expect(text).not.toMatch(/require\(["']node:/);
    expect(text).not.toMatch(/from\s*["']node:/);
    expect(text).not.toMatch(/import\(["']node:/);
  });

  it('leaves the desktop bundle a CommonJS module whose export is the factory', () => {
    // The two bundles come from one source; the desktop one must not have picked up any of the
    // web one's shape.
    const text = readFileSync(DESKTOP_BUNDLE, 'utf8');
    expect(text).toMatch(/module\.exports = module\.exports\.init\s*$/);
    expect(text).not.toMatch(/export\s*\{[^}]*\bas default\b/);
  });
});

describe('the web bundle, loaded with none of node around it', () => {
  const cases: Case[] = [
    {
      name: 'broken shader',
      files: { '/p/a.shade.ts': BROKEN, '/p/b.ts': PLAIN_TS },
      diagnosticsOf: ['/p/a.shade.ts', '/p/b.ts'],
    },
    {
      name: 'hover on a documented function',
      files: { '/p/a.shade.ts': DOCUMENTED },
      diagnosticsOf: ['/p/a.shade.ts'],
      probes: [{ file: '/p/a.shade.ts', find: 'tint(1.)', delta: 1 }],
    },
  ];

  it('loads, creates the plugin over a real language service, and answers, in a normal server', async () => {
    const output = await drive({ kind: 'web', mode: 'semantic', stripGlobals: true, cases });
    // The child really had none of them, so the pass below means something.
    expect(output.globalsLeft).toEqual([]);
    const [broken, documented] = output.results;
    expect(broken.createThrew).toBeUndefined();
    expect(broken.decorationFailed).toBe(false);
    expect(codesOf(broken, '/p/a.shade.ts')).toEqual([8004]);
    const shader = broken.diagnostics['/p/a.shade.ts'] as Diagnostic[];
    expect(shader[0].source).toBe('typeshade');
    // A file without the directive goes to TypeScript untouched: the assignment error is its.
    expect(codesOf(broken, '/p/b.ts')).toContain(2322);
    expect(documented.hover[0]).toMatchObject({ display: 'function tint(x: f32): f32' });
  });

  it('still loads where a shim leaves a process with nextTick and a require that fails', async () => {
    // This is what holds the build's \`process.browser\` definition in place. With every global
    // deleted the bundled TypeScript never takes its node path whatever the build says, so the
    // test above cannot notice the definition going missing; a \`process.nextTick\` and a
    // \`require\` are exactly the pair that makes TypeScript call itself node-like, and only
    // \`process.browser\` being true keeps it from reading \`os.platform()\` out of nothing.
    const output = await drive({
      kind: 'web',
      mode: 'semantic',
      stripGlobals: true,
      nodeLikeShim: true,
      cases,
    });
    const [broken] = output.results;
    expect(broken.createThrew).toBeUndefined();
    expect(codesOf(broken, '/p/a.shade.ts')).toEqual([8004]);
  });

  it('answers in a syntax server that is the only one (partial semantic, no resolution, no types)', async () => {
    const output = await drive({
      kind: 'web',
      mode: 'partial',
      stripGlobals: true,
      alone: true,
      cases,
    });
    expect(output.globalsLeft).toEqual([]);
    const [broken, documented] = output.results;
    expect(broken.createThrew).toBeUndefined();
    expect(broken.decorationFailed).toBe(false);
    expect(codesOf(broken, '/p/a.shade.ts')).toEqual([8004]);
    expect(documented.hover[0]).toMatchObject({ display: 'function tint(x: f32): f32' });
  });
});

describe('the web bundle while its compiler starts', () => {
  const shaders: Case[] = [
    {
      name: 'a shader and a plain file',
      files: { '/p/a.shade.ts': BROKEN, '/p/b.ts': PLAIN_TS },
      diagnosticsOf: ['/p/a.shade.ts', '/p/b.ts'],
    },
    {
      name: 'a second project',
      files: { '/p/a.shade.ts': BROKEN },
      diagnosticsOf: ['/p/a.shade.ts'],
    },
  ];
  const plain: Case[] = [
    {
      name: 'a project with no shader',
      files: { '/p/b.ts': PLAIN_TS },
      diagnosticsOf: ['/p/b.ts'],
      probes: [{ file: '/p/b.ts', find: 'n: number', delta: 0 }],
    },
  ];
  const semantic = { kind: 'web', mode: 'semantic', stripGlobals: true } as const;

  it('says nothing about a shader, not TS8081, and answers a plain file at once', async () => {
    const output = await drive({ ...semantic, cases: shaders });
    const [first, second] = output.results;
    expect(codesOf(first, '/p/a.shade.ts', 'early')).toEqual([]);
    expect(codesOf(first, '/p/b.ts', 'early')).toContain(2322);
    expect(codesOf(first, '/p/a.shade.ts')).toEqual([8004]);
    // One worker has one compiler, so the second project finds it running.
    expect(codesOf(second, '/p/a.shade.ts', 'early')).toEqual([8004]);
    expect(output.fetched).toBe(1);
  });

  it('downloads nothing for a project with no shader', async () => {
    const output = await drive({ ...semantic, cases: plain });
    expect(output.fetched).toBe(0);
    expect(codesOf(output.results[0], '/p/b.ts')).toContain(2322);
  });

  it('downloads nothing in a syntax server beside a semantic one', async () => {
    const output = await drive({ ...semantic, mode: 'partial', cases: shaders });
    expect(output.fetched).toBe(0);
    expect(codesOf(output.results[0], '/p/a.shade.ts')).toEqual([]);
  });

  it('reports one TS8081 on a shader when the compiler does not start, and nothing elsewhere', async () => {
    const output = await drive({ ...semantic, wasm: null, cases: shaders });
    const [first] = output.results;
    expect(codesOf(first, '/p/a.shade.ts', 'early')).toEqual([]);
    const [found, ...more] = first.diagnostics['/p/a.shade.ts'] as Diagnostic[];
    expect(more).toEqual([]);
    expect(found).toMatchObject({ code: 8081, source: 'typeshade' });
    expect(found.text).toContain('nothing checked this file');
    expect(found.text).toMatch(/tsc\.wasm\.gz, which failed: the server answered 404/);
    expect(codesOf(first, '/p/b.ts')).toEqual([2322]);
    expect(output.fetched).toBe(3);
  });

  it('tries a failed download again', async () => {
    const output = await drive({ ...semantic, failures: 1, cases: shaders });
    expect(codesOf(output.results[0], '/p/a.shade.ts')).toEqual([8004]);
    expect(output.fetched).toBe(2);
  });

  it('takes a wasm build that the server has already unpacked', async () => {
    const wasm = createRequire(import.meta.url).resolve(
      '@typescript/typescript-wasip1-wasm/lib/tsc.wasm',
    );
    const output = await drive({ ...semantic, wasm, cases: shaders });
    expect(codesOf(output.results[0], '/p/a.shade.ts')).toEqual([8004]);
  });
});

describe('a builtin of the web bundle (compiler change 0201)', () => {
  const SHADER = `"use typeshade"\nexport function f(): vec4 {\n  return vec4(1.)\n}\n`;
  const definitionWith = async (serverOnly: Record<string, string>) => {
    const output = await drive({
      kind: 'web',
      mode: 'semantic',
      stripGlobals: true,
      cases: [
        {
          name: 'go to definition on vec4',
          files: { '/p/a.shade.ts': SHADER },
          serverOnly,
          diagnosticsOf: ['/p/a.shade.ts'],
          probes: [{ file: '/p/a.shade.ts', find: 'vec4(1.)', delta: 1 }],
        },
      ],
    });
    const [result] = output.results as (CaseResult & {
      definition: ({ definitions: { fileName: string; textSpan: { start: number } }[] } | null)[];
    })[];
    return result.definition[0]?.definitions ?? [];
  };

  it('lands on its declaration in the file the extension serves, the file the build wrote', async () => {
    // The web bundle composes the text itself, so this also holds the two builds to one text.
    const text = readFileSync(AMBIENT_LIB, 'utf8');
    const [found, ...more] = await definitionWith({ [WEB_AMBIENT_LIB_PATH]: text });
    expect(more).toEqual([]);
    expect(found.fileName).toBe(WEB_AMBIENT_LIB_PATH);
    const line = text.lastIndexOf('\n', found.textSpan.start) + 1;
    expect(text.slice(line, found.textSpan.start)).toBe('declare function ');
  });

  it('has no location where the file cannot be read, as on a page that is not isolated', async () => {
    expect(await definitionWith({})).toEqual([]);
  });
});

describe('the web bundle against the desktop bundle', () => {
  // The same six-plus programs go through both bundles, and every diagnostic, hover and
  // definition must come back identical. What this rules out is the minifier having changed a
  // message, a position, or the stack-frame check `core/diagnostics/loc.ts` makes to tell the
  // compiler's frames from an author's.
  const cases: Case[] = [
    {
      name: 'clean shader',
      files: { '/p/a.shade.ts': CLEAN },
      diagnosticsOf: ['/p/a.shade.ts'],
      probes: [
        { file: '/p/a.shade.ts', find: 'tint(1.', delta: 1 },
        { file: '/p/a.shade.ts', find: 'Color {', delta: 1 },
      ],
    },
    {
      name: 'unknown function (8004)',
      files: { '/p/a.shade.ts': BROKEN },
      diagnosticsOf: ['/p/a.shade.ts'],
      probes: [{ file: '/p/a.shade.ts', find: 'nope', delta: 1 }],
    },
    {
      name: 'syntax error',
      files: { '/p/a.shade.ts': SYNTAX },
      diagnosticsOf: ['/p/a.shade.ts'],
    },
    {
      name: 'a relative import',
      files: { '/p/main.shade.ts': MAIN, '/p/lib.shade.ts': LIB },
      diagnosticsOf: ['/p/main.shade.ts', '/p/lib.shade.ts'],
      probes: [
        { file: '/p/main.shade.ts', find: 'double(2.)', delta: 1 },
        { file: '/p/main.shade.ts', find: "'./lib.shade.js'", delta: 3 },
      ],
    },
    {
      name: 'an import that resolves to nothing',
      files: { '/p/main.shade.ts': MAIN },
      diagnosticsOf: ['/p/main.shade.ts'],
      probes: [{ file: '/p/main.shade.ts', find: 'double(2.)', delta: 1 }],
    },
    {
      name: 'an import of a package',
      files: {
        '/p/main.shade.ts': USES_PACKAGE,
        '/p/node_modules/shade-lib/package.json': PACKAGE_JSON,
        '/p/node_modules/shade-lib/src/index.shade.ts': PACKAGE_SHADER,
      },
      diagnosticsOf: ['/p/main.shade.ts'],
      probes: [{ file: '/p/main.shade.ts', find: 'triple(2.)', delta: 1 }],
    },
    {
      name: 'a documented function',
      files: { '/p/a.shade.ts': DOCUMENTED },
      diagnosticsOf: ['/p/a.shade.ts'],
      probes: [{ file: '/p/a.shade.ts', find: 'tint(1.)', delta: 1 }],
    },
    {
      name: 'a plain TypeScript file beside a shader',
      files: { '/p/a.shade.ts': CLEAN, '/p/b.ts': PLAIN_TS },
      diagnosticsOf: ['/p/a.shade.ts', '/p/b.ts'],
    },
  ];

  it('agree on diagnostics, hover and definition for every program', async () => {
    expect(cases.length).toBeGreaterThanOrEqual(6);
    const web = await drive({ kind: 'web', mode: 'semantic', stripGlobals: true, cases });
    const desktop = await drive({ kind: 'desktop', mode: 'semantic', stripGlobals: false, cases });
    expect(web.globalsLeft).toEqual([]);
    for (const [index, result] of web.results.entries()) {
      const twin = desktop.results[index];
      expect(result.name).toBe(twin.name);
      expect(result.createThrew, result.name).toBeUndefined();
      const webRest = settled(result);
      const desktopRest = settled(twin);
      expect(webRest, result.name).toEqual(desktopRest);
    }
    // Not vacuous: the programs were actually answered, with the diagnostics they should have.
    const byName = new Map(web.results.map((r) => [r.name, r]));
    expect(codesOf(byName.get('clean shader')!, '/p/a.shade.ts')).toEqual([]);
    expect(codesOf(byName.get('unknown function (8004)')!, '/p/a.shade.ts')).toEqual([8004]);
    expect(codesOf(byName.get('syntax error')!, '/p/a.shade.ts').length).toBeGreaterThan(0);
    expect(codesOf(byName.get('a relative import')!, '/p/main.shade.ts')).toEqual([]);
    expect(codesOf(byName.get('an import that resolves to nothing')!, '/p/main.shade.ts')).toEqual([
      8072,
    ]);
    expect(codesOf(byName.get('an import of a package')!, '/p/main.shade.ts')).toEqual([]);
    expect(byName.get('a documented function')!.hover[0]).toMatchObject({
      display: 'function tint(x: f32): f32',
    });
  });
});

describe('the web bundle reads through serverHost', () => {
  // `package.json` is served ONLY by `serverHost.readFile` here: the language service host does
  // not have it, neither as a snapshot nor through its own `readFile`.
  const importer: Case = {
    name: 'a package whose manifest only the server can read',
    files: {
      '/p/main.shade.ts': USES_PACKAGE,
      '/p/node_modules/shade-lib/src/index.shade.ts': PACKAGE_SHADER,
    },
    serverOnly: { '/p/node_modules/shade-lib/package.json': PACKAGE_JSON },
    diagnosticsOf: ['/p/main.shade.ts'],
    probes: [{ file: '/p/main.shade.ts', find: 'triple(2.)', delta: 1 }],
  };

  it('resolves an import whose package.json only the server host can read', async () => {
    const web = await drive({
      kind: 'web',
      mode: 'semantic',
      stripGlobals: true,
      cases: [importer],
    });
    const [result] = web.results;
    expect(codesOf(result, '/p/main.shade.ts')).toEqual([]);
    // The hover on the imported name comes from the imported file, which proves the import was
    // resolved rather than merely not reported.
    expect(result.hover[0]).toMatchObject({
      display: expect.stringContaining('triple(x: f32): f32'),
    });
    expect(result.definition[0]).toMatchObject({
      definitions: [{ fileName: '/p/node_modules/shade-lib/src/index.shade.ts', name: 'triple' }],
    });
  });

  it('leaves the same import unresolved through the desktop bundle, which asks the language service host', async () => {
    // The control: the desktop entry does not read through `serverHost`, so the manifest is not
    // found. If both resolved, the test above would not be about `serverHost`.
    const desktop = await drive({
      kind: 'desktop',
      mode: 'semantic',
      stripGlobals: false,
      cases: [importer],
    });
    expect(codesOf(desktop.results[0], '/p/main.shade.ts')).not.toEqual([]);
  });
});

describe('the desktop bundle when the system does not run the native program', () => {
  it('reports one TS8081 on a shader that names the program, and nothing elsewhere', async () => {
    // A package as the extension has it, whose program is not executable.
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'typeshade-blocked-')));
    try {
      const native = `@typescript/typescript-${process.platform}-${process.arch}`;
      const modules = join(dir, 'node_modules');
      const installed = fileURLToPath(new URL('../../../node_modules', import.meta.url));
      const program = join(modules, native, 'lib/tsc');
      mkdirSync(join(modules, native, 'lib'), { recursive: true });
      mkdirSync(join(modules, 'typescript'), { recursive: true });
      cpSync(
        join(installed, 'typescript-7/package.json'),
        join(modules, 'typescript/package.json'),
      );
      cpSync(join(installed, native, 'package.json'), join(modules, native, 'package.json'));
      writeFileSync(program, 'not a program', { mode: 0o644 });
      const bundle = join(dir, 'index.js');
      cpSync(DESKTOP_BUNDLE, bundle);

      const output = await drive({
        kind: 'desktop',
        mode: 'semantic',
        stripGlobals: false,
        bundle,
        cases: [
          {
            name: 'a shader and a plain file',
            files: { '/p/a.shade.ts': BROKEN, '/p/b.ts': PLAIN_TS },
            diagnosticsOf: ['/p/a.shade.ts', '/p/b.ts'],
          },
        ],
      });
      const [result] = output.results;
      const [found, ...more] = result.diagnostics['/p/a.shade.ts'] as Diagnostic[];
      expect(more).toEqual([]);
      expect(found).toMatchObject({ code: 8081, source: 'typeshade' });
      expect(found.text).toContain(
        `It needs the program ${program}, which failed: the system did not start it (EACCES).`,
      );
      expect(found.text).toContain('TypeScript: Restart TS Server');
      expect(codesOf(result, '/p/b.ts')).toEqual([2322]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
