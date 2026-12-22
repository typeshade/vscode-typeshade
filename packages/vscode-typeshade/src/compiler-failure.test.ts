import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildCanvas } from './canvas.js';
import { PreviewModel } from './model.js';

// The compiler starts a program outside the extension, and a system can refuse to run it. The model is
// read while the extension activates, so a throw there costs every command and the status bar.
vi.mock('./compiler.js', async (original) => {
  const blocked = (): never => {
    throw new Error('spawnSync tsc.exe UNKNOWN');
  };
  const service = new Proxy(
    {},
    { get: (_, name) => (/Document$/.test(String(name)) ? () => {} : blocked) },
  );
  return {
    ...(await original<object>()),
    compile: blocked,
    compileTsSource: blocked,
    createTypeshadeLanguageService: () => service,
  };
});

const URI = 'file:///p/a.shade.ts';
const SOURCE = '"use typeshade"\n';

describe('the extension when the compiler does not run', () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  afterEach(() => logged.mockClear());

  it('answers with nothing, and logs why', () => {
    const model = new PreviewModel();
    model.setDocument(URI, SOURCE, 1);
    expect(model.entries(URI)).toEqual([]);
    expect(model.module(URI)).toBeUndefined();
    expect(model.output(URI, 'wgsl')).toBeUndefined();
    expect(model.output(URI, 'reflection')).toMatchObject({ text: '' });
    expect(logged.mock.calls.flat().join()).toContain('spawnSync tsc.exe UNKNOWN');
  });
  it('says so in the Canvas tab', () => {
    const message = buildCanvas({
      main: { uri: URI, text: SOURCE },
      passes: [],
      readDocument: () => undefined,
    });
    expect(JSON.stringify(message)).toContain('a.shade.ts cannot be compiled: spawnSync tsc.exe');
  });
});
