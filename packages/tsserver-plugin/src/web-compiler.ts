// === Starting the compiler in a browser worker ===
//
// The compiler is TypeScript 7.1, and a browser runs its wasm build: 54 MB, 13.5 MB with gzip. The
// package carries it with gzip, because the CDN that serves an installed extension was seen to send
// a `.wasm` uncompressed (`docs/design.md` §7), and this module unpacks it.
//
// One worker has one compiler, however many projects tsserver opens in it.

import { reasonOf, sentence } from './compiler-loss.js';
import { initCompiler } from './compiler-wasm.js';
import type { CompilerStart, Log } from './decorate.js';

/** How often a compiler that stopped is started again before the plugin gives up. */
const RESTARTS = 3;

const GZIP = [0x1f, 0x8b];

/** How long to wait before each new try of a download that failed. */
const RETRY_MS = [1_000, 5_000];

/** The bytes at `url`. A network that fails for a moment does not cost the window its compiler. */
async function download(url: URL): Promise<ArrayBuffer> {
  for (let tries = 0; ; tries++) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`the server answered ${response.status} for ${url.href}`);
      return await response.arrayBuffer();
    } catch (error) {
      if (tries === RETRY_MS.length) throw error;
      await new Promise((done) => setTimeout(done, RETRY_MS[tries]));
    }
  }
}

/** The wasm build at `url` as a response the compiler takes. A server that saw `.gz` and named the
 *  encoding has already made the browser unpack it, so the first bytes decide, not the name. */
async function wasmBuild(url: URL): Promise<Response> {
  const bytes = await download(url);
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
  let failure = '';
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
      // The compiler's own words when they have the remedy, and else the browser's reason.
      const said = String(error);
      failure = sentence(said.includes('wasm-unsafe-eval') ? said : reasonOf(error));
      log(`[typeshade] the compiler did not start: ${failure}`);
    }
    const settled = [...waiting];
    waiting.clear();
    for (const each of settled) each();
  };

  return {
    state: () => state,
    failure: () => failure,
    start(settled, log) {
      if (state === 'ready' || state === 'failed') return;
      waiting.add(settled);
      if (state === 'starting') return;
      state = 'starting';
      void run(log);
    },
    stopped() {
      if (state !== 'ready') return;
      state = starts > RESTARTS ? 'failed' : 'idle';
      failure = `it stopped ${starts} times.`;
    },
  };
}
