import { describe, expect, it, vi } from 'vitest';
import { createTypeshadeLanguageService, type TypeshadeLanguageService } from './compiler.js';
import { CompilerGuard, withoutCompiler } from './compiler-loss.js';
import { BROKEN } from './fixtures.js';

const FILE = '/p/a.shade.ts';
const AT = { line: 0, character: 0 };

/** An error as the compiler throws it when the process it asks is gone. */
function processLost(): Error {
  const error = new Error('The TypeScript process was lost.');
  error.name = 'TypeScriptProcessLost';
  return error;
}

/** A service whose every method throws `error`. */
function throwing(error: Error): TypeshadeLanguageService {
  return new Proxy({} as TypeshadeLanguageService, {
    get: () => () => {
      throw error;
    },
  });
}

describe('a request the compiler is lost during', () => {
  it('gets an empty answer from every question, and is reported by name', () => {
    const lost = vi.fn();
    const shade = withoutCompiler(throwing(processLost()), { lost });
    expect(shade.getDiagnostics(FILE)).toEqual([]);
    expect(shade.getCompletions(FILE, AT)).toEqual([]);
    expect(shade.getHover(FILE, AT)).toBeUndefined();
    expect(shade.getDefinition(FILE, AT)).toEqual([]);
    expect(shade.getReferences(FILE, AT)).toEqual([]);
    expect(shade.getDocumentSymbols(FILE)).toEqual([]);
    expect(shade.getSignatureHelp(FILE, AT)).toBeUndefined();
    expect(shade.prepareRename(FILE, AT)).toBeUndefined();
    expect(shade.rename(FILE, AT, 'b')).toEqual({});
    expect(shade.getSemanticTokens(FILE)).toEqual([]);
    expect(shade.getCompiledOutput(FILE, 'wgsl')).toBeUndefined();
    expect(shade.positionAt(FILE, 3)).toEqual(AT);
    expect(shade.offsetAt(FILE, AT)).toBe(0);
    expect(lost).toHaveBeenCalledTimes(13);
    expect(lost.mock.calls[0]).toEqual(['diagnostics', expect.any(Error)]);
  });

  it('gets one from any other failure too, such as a program the system does not start', () => {
    const lost = vi.fn();
    const blocked = new Error('spawnSync tsc.exe UNKNOWN');
    const shade = withoutCompiler(throwing(blocked), { lost });
    expect(shade.getDiagnostics(FILE)).toEqual([]);
    expect(lost).toHaveBeenCalledWith('diagnostics', blocked);
  });

  it('is not asked again for a while when the failure itself took seconds', () => {
    vi.useFakeTimers();
    try {
      const wait = vi.fn(() => {
        vi.advanceTimersByTime(5_000);
        throw new Error('timed out connecting to named pipe');
      });
      const lost = vi.fn();
      const guard = new CompilerGuard();
      const shade = withoutCompiler(
        { ...throwing(processLost()), getHover: wait },
        { lost },
        guard,
      );
      shade.getHover(FILE, AT);
      expect(shade.getHover(FILE, AT)).toBeUndefined();
      // Nor by another project, or the extension's own compile, in the same process.
      const compile = vi.fn(() => 'text');
      expect(guard.ask(undefined, compile, vi.fn())).toBeUndefined();
      expect(compile).not.toHaveBeenCalled();
      expect(wait).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(30_000);
      shade.getHover(FILE, AT);
      expect(wait).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('TS8081', () => {
  const inner = createTypeshadeLanguageService({});
  inner.openDocument(FILE, BROKEN, 1);
  const [found] = inner.getDiagnostics(FILE);
  const saying = (message: string): TypeshadeLanguageService => ({
    ...inner,
    getDiagnostics: () => [{ ...found, code: 'TS8081', message }, found],
  });
  const ASKS = "calls 'await initCompiler()' from 'typeshade/wasm' once before compile().";

  it('is kept from the author where the plugin starts the compiler, and reported', () => {
    const absent = vi.fn();
    const shade = withoutCompiler(saying(ASKS), { absent, lost: vi.fn() });
    expect(shade.getDiagnostics(FILE)).toEqual([found]);
    expect(absent).toHaveBeenCalledOnce();
  });

  it('is shown when it is about the shader', () => {
    const absent = vi.fn();
    const shade = withoutCompiler(saying('The source nests too deeply.'), {
      absent,
      lost: vi.fn(),
    });
    expect(shade.getDiagnostics(FILE)).toHaveLength(2);
    expect(absent).not.toHaveBeenCalled();
  });

  it('becomes the sentence of this side where nothing can start the compiler: the desktop', () => {
    const unchecked = (reason: string): string => `did not run: ${reason}`;
    for (const message of [ASKS, 'This host has no native TypeScript binary, and no wasm.']) {
      const shade = withoutCompiler(saying(message), { unchecked, lost: vi.fn() });
      expect(shade.getDiagnostics(FILE)).toMatchObject([
        { code: 'TS8081', source: 'typeshade', message: `did not run: ${message}` },
      ]);
    }
  });
});

describe('the diagnostics of a shader that nothing checked', () => {
  it('are one error with the reason of the system, and the other answers stay empty', () => {
    const cause = new Error('spawnSync tsc.exe EACCES');
    const shade = withoutCompiler(throwing(new Error('The process was lost.', { cause })), {
      unchecked: (reason) => `did not run: ${reason}`,
      lost: vi.fn(),
    });
    expect(shade.getDiagnostics(FILE)).toMatchObject([
      { code: 'TS8081', severity: 'error', message: 'did not run: spawnSync tsc.exe EACCES.' },
    ]);
    expect(shade.getHover(FILE, AT)).toBeUndefined();
  });
});
