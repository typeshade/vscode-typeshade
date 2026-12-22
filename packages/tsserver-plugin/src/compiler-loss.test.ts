import { describe, expect, it, vi } from 'vitest';
import { createTypeshadeLanguageService, type TypeshadeLanguageService } from './compiler.js';
import { withoutCompiler } from './compiler-loss.js';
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

  it('still throws any other error, which is a mistake and not a loss', () => {
    const shade = withoutCompiler(throwing(new TypeError('x is undefined')), { lost: vi.fn() });
    expect(() => shade.getHover(FILE, AT)).toThrow(TypeError);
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

  it('is shown on the desktop, where nothing can start the compiler', () => {
    const shade = withoutCompiler(saying(ASKS), { lost: vi.fn() });
    expect(shade.getDiagnostics(FILE)).toHaveLength(2);
  });
});
