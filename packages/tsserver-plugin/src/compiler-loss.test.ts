import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTypeshadeLanguageService, type TypeshadeLanguageService } from './compiler.js';
import { CompilerGuard, withoutCompiler, type CompilerLoss } from './compiler-loss.js';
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

/** The wrapper with a guard of its own, so that no test meets the pause of another. */
function wrapped(
  shade: TypeshadeLanguageService,
  loss: Partial<CompilerLoss>,
  guard = new CompilerGuard(),
): TypeshadeLanguageService {
  const whole = { lost: vi.fn(), unchecked: (reason: string) => `did not run: ${reason}`, ...loss };
  return withoutCompiler(shade, whole, guard);
}

describe('a request the compiler is lost during', () => {
  it('gets an empty answer from every question, and is reported by name', () => {
    const questions: [string, (shade: TypeshadeLanguageService) => unknown, unknown][] = [
      ['completions', (s) => s.getCompletions(FILE, AT), []],
      ['hover', (s) => s.getHover(FILE, AT), undefined],
      ['definition', (s) => s.getDefinition(FILE, AT), []],
      ['references', (s) => s.getReferences(FILE, AT), []],
      ['symbols', (s) => s.getDocumentSymbols(FILE), []],
      ['signature help', (s) => s.getSignatureHelp(FILE, AT), undefined],
      ['rename', (s) => s.prepareRename(FILE, AT), undefined],
      ['rename', (s) => s.rename(FILE, AT, 'b'), {}],
      ['tokens', (s) => s.getSemanticTokens(FILE), []],
      ['output', (s) => s.getCompiledOutput(FILE, 'wgsl'), undefined],
      ['position', (s) => s.positionAt(FILE, 3), AT],
      ['offset', (s) => s.offsetAt(FILE, AT), 0],
    ];
    for (const [name, ask, absent] of questions) {
      const lost = vi.fn();
      expect(ask(wrapped(throwing(processLost()), { lost })), name).toEqual(absent);
      expect(lost).toHaveBeenCalledWith(name, expect.any(Error));
    }
  });
});

describe('a program that failed', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('is left alone for a time that doubles, by everything in the process', () => {
    const guard = new CompilerGuard();
    const getDiagnostics = vi.fn(() => {
      throw new Error('SyncRpcChannel: timed out connecting to named pipe');
    });
    const shade = wrapped({ ...throwing(processLost()), getDiagnostics }, {}, guard);
    expect(shade.getDiagnostics(FILE)).toHaveLength(1);
    // Nor by another project, or the extension's own compile.
    const compile = vi.fn(() => 'text');
    expect(guard.ask(undefined, compile, vi.fn())).toBeUndefined();
    expect(shade.getDiagnostics(FILE)).toHaveLength(1);
    expect(getDiagnostics).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5_000);
    expect(shade.getDiagnostics(FILE)).toHaveLength(1);
    vi.advanceTimersByTime(5_000);
    expect(shade.getDiagnostics(FILE)).toHaveLength(1);
    expect(getDiagnostics).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(5_000);
    expect(guard.ask(undefined, compile, vi.fn())).toBe('text');
  });

  it('has the editor ask again after that time, so that the error goes when the program is back', () => {
    const again = vi.fn();
    let blocked = true;
    const getDiagnostics = (): [] => {
      if (blocked) throw new Error('the system did not start it (EACCES)');
      return [];
    };
    const shade = wrapped({ ...throwing(processLost()), getDiagnostics }, { again });
    expect(shade.getDiagnostics(FILE)).toMatchObject([
      { message: 'did not run: the system did not start it (EACCES).' },
    ]);
    expect(shade.getDiagnostics(FILE)).toHaveLength(1);
    blocked = false;
    expect(again).not.toHaveBeenCalled();
    vi.advanceTimersByTime(5_000);
    expect(again).toHaveBeenCalledOnce();
    expect(shade.getDiagnostics(FILE)).toEqual([]);
    vi.advanceTimersByTime(600_000);
    expect(again).toHaveBeenCalledOnce();
  });
});

describe('a source the compiler throws on', () => {
  it('is reported as that, does not blame the program, and stops no other question', () => {
    const guard = new CompilerGuard();
    const messageFor = (error: Error): string =>
      wrapped(throwing(error), {}, guard).getDiagnostics(FILE)[0].message;
    expect(messageFor(new RangeError('Maximum call stack size exceeded'))).toBe(
      'A shader of this project nests too deeply for the TypeShade compiler, so nothing checked this file. Shorten the nesting in that shader.',
    );
    expect(messageFor(new TypeError('x is undefined'))).toMatch(
      /^The TypeShade compiler failed on a shader of this project, .*: x is undefined\. /,
    );
    expect(guard.ask(undefined, () => 'text', vi.fn())).toBe('text');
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
    const shade = wrapped(saying(ASKS), { absent, lost: vi.fn() });
    expect(shade.getDiagnostics(FILE)).toEqual([found]);
    expect(absent).toHaveBeenCalledOnce();
  });

  it('is shown when it is about the shader', () => {
    const absent = vi.fn();
    const shade = wrapped(saying('The source nests too deeply.'), {
      absent,
      lost: vi.fn(),
    });
    expect(shade.getDiagnostics(FILE)).toHaveLength(2);
    expect(absent).not.toHaveBeenCalled();
  });

  it('becomes the sentence of this side where nothing can start the compiler: the desktop', () => {
    const unchecked = (reason: string): string => `did not run: ${reason}`;
    for (const message of [ASKS, 'This host has no native TypeScript binary, and no wasm.']) {
      const shade = wrapped(saying(message), { unchecked, lost: vi.fn() });
      expect(shade.getDiagnostics(FILE)).toMatchObject([
        { code: 'TS8081', source: 'typeshade', message: `did not run: ${message}` },
      ]);
    }
  });
});
