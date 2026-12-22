// === Starting the compiler in a browser worker ===
//
// The compiler is TypeScript 7.1, and a browser runs its wasm build: 54 MB, 13.5 MB with gzip. The
// package carries it with gzip, because the CDN that serves an installed extension was seen to send
// a `.wasm` uncompressed (`docs/design.md` §7), and this module unpacks it.
//
// One worker has one compiler, however many projects tsserver opens in it.

import { initCompiler } from './compiler-wasm.js';
import type { CompilerStart, Log } from './decorate.js';

/** How often a compiler that stopped is started again before the plugin gives up. */
const RESTARTS = 3;

const GZIP = [0x1f, 0x8b];

/** The wasm build at `url` as a response the compiler takes. A server that saw `.gz` and named the
 *  encoding has already made the browser unpack it, so the first bytes decide, not the name. */
async function wasmBuild(url: URL): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`the server answered ${response.status} for ${url.href}`);
  const bytes = await response.arrayBuffer();
  const head = new Uint8Array(bytes, 0, Math.min(GZIP.length, bytes.byteLength));
  const packed = GZIP.every((byte, at) => head[at] === byte);
  const stream = new Response(bytes).body;
  if (stream === null) throw new Error(`${url.href} is empty`);
  return new Response(packed ? stream.pipeThrough(new DecompressionStream('gzip')) : stream, {
    headers: { 'content-type': 'application/wasm' },
  });
}

/**
 * The compiler of this worker, which `start` loads from `url` once.
 *
 * @param url - the wasm build, with gzip.
 * @returns the start that every decorated project shares.
 */
export function wasmCompiler(url: URL): CompilerStart {
  let state: ReturnType<CompilerStart['state']> = 'idle';
  let starts = 0;
  const waiting = new Set<() => void>();

  const run = async (log: Log): Promise<void> => {
    try {
      // After a stop the compiler keeps the compiled module, and takes it when it is given nothing.
      if (starts++ === 0) await initCompiler(await wasmBuild(url));
      else await initCompiler();
      state = 'ready';
      log('[typeshade] the compiler started');
    } catch (error) {
      state = 'failed';
      const message = error instanceof Error ? error.message : String(error);
      log(`[typeshade] the compiler did not start, leaving shaders to TypeScript: ${message}`);
    }
    const settled = [...waiting];
    waiting.clear();
    for (const each of settled) each();
  };

  return {
    state: () => state,
    start(settled, log) {
      if (state === 'ready' || state === 'failed') return;
      waiting.add(settled);
      if (state === 'starting') return;
      state = 'starting';
      void run(log);
    },
    stopped() {
      if (state === 'ready') state = starts > RESTARTS ? 'failed' : 'idle';
    },
  };
}

/** The start for a server that must not load a compiler: it stays without one. */
export const NO_COMPILER: CompilerStart = {
  state: () => 'absent',
  start: () => undefined,
  stopped: () => undefined,
};
