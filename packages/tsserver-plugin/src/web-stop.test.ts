import { afterEach, describe, expect, it, vi } from 'vitest';
import typescript from 'typescript';
import { createPlugin } from './plugin.js';
import { BROKEN } from './fixtures.js';
import { testCreateInfo, testProject } from './testing.js';
import { wasmCompiler } from './web-compiler.js';

// A compiler that starts, and stops for good at every question: what a page out of memory does.
vi.mock('./compiler-wasm.js', () => ({ initCompiler: () => Promise.resolve() }));
vi.mock('./compiler.js', async (original) => {
  const stopped = "The compiler stopped. Call 'await initCompiler()' again before compile().";
  const service = new Proxy(
    {},
    {
      get: (_, name) =>
        name === 'getDiagnostics' ? () => [{ code: 'TS8081', message: stopped }] : () => undefined,
    },
  );
  return { ...(await original<object>()), createTypeshadeLanguageService: () => service };
});

afterEach(() => vi.unstubAllGlobals());

describe('a wasm compiler that stops', () => {
  it('is started again at once, three times, and then reported on the shader', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('wasm')));
    const file = '/p/a.shade.ts';
    const { info } = testCreateInfo(testProject({ [file]: BROKEN }));
    const refresh = vi.fn();
    Object.assign(info.project, { refreshDiagnostics: refresh });
    const compiler = wasmCompiler(new URL('https://example.com/tsc.wasm.gz'));
    const service = createPlugin(
      { typescript },
      { compiler: () => compiler, unchecked: (reason) => `did not run: ${reason}` },
    ).create(info);

    expect(service.getSemanticDiagnostics(file)).toEqual([]);
    for (let refreshes = 1; refreshes <= 4; refreshes++) {
      await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(refreshes));
      // The editor asks again, and the compiler stops again.
      expect(service.getSemanticDiagnostics(file)).toEqual([]);
    }
    // The last stop asked the editor once more, for the error.
    expect(refresh).toHaveBeenCalledTimes(5);
    expect(service.getSemanticDiagnostics(file)).toMatchObject([
      { code: 8081, messageText: 'did not run: it stopped 4 times.' },
    ]);
  });
});
