// === Answers while the compiler is not there ===
//
// The compiler runs TypeScript 7.1 outside this bundle: a child process on the desktop, a wasm
// build on the web (`docs/design.md` §2). Each can be missing for a moment, and tsserver is
// synchronous, so a request in that moment needs an answer that says nothing instead of one that is
// wrong.
//
//   the child process fails     the service starts a new one and asks again, once. When that one is
//                               lost too, or the system refuses to start it, the service throws, and
//                               a throw out of a diagnostics request ends the check of every file
//                               behind it, plain TypeScript included.
//                               A shader that nothing checked must not look right, so its
//                               diagnostics are then one TS8081 that names the program.
//   the wasm build starts       the service answers with nothing, and with TS8081, which tells the
//                               author of a web page to call `initCompiler()`. In an editor that
//                               is the plugin's to do.

import type {
  TypeshadeDiagnostic,
  TypeshadeLanguageService,
  TypeshadePosition,
} from './compiler.js';

const NOWHERE: TypeshadePosition = { line: 0, character: 0 };

/** Whether a diagnostic is a TS8081 that says there is no compiler. The other forms of TS8081 say
 *  what happened to the compiler on this source, and those are shown as they are. */
function saysAbsent({ code, message }: TypeshadeDiagnostic): boolean {
  return (
    code === 'TS8081' &&
    (message.includes('initCompiler()') || message.startsWith('This host has no native'))
  );
}

/** What went wrong first: the compiler wraps the system's error in its own. */
export function reasonOf(error: unknown): string {
  let at = error;
  while (at instanceof Error && at.cause !== undefined) at = at.cause;
  return at instanceof Error ? at.message : String(at);
}

/** `text` with a full stop, to stand before another sentence. */
export function sentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/**
 * The one diagnostic of a shader that nothing checked.
 *
 * @param uri - the shader.
 * @param message - what did not run, and what the author can do.
 * @returns a TS8081 at the start of the file, as the compiler reports it in a host without one.
 */
export function uncheckedDiagnostic(uri: string, message: string): TypeshadeDiagnostic {
  return {
    uri,
    range: { start: NOWHERE, end: NOWHERE },
    span: { start: 0, length: 0 },
    severity: 'error',
    message,
    code: 'TS8081',
    source: 'typeshade',
  };
}

/** What {@link withoutCompiler} tells its caller. */
export interface CompilerLoss {
  /** The compiler has not started, or it stopped for good, and this side can start it: the web. The
   *  diagnostics then leave the TS8081 out. */
  absent?(): void;
  /** The sentence for a shader that was not checked because the program did not run, from the
   *  reason. */
  unchecked(reason: string): string;
  /** Asks for the diagnostics again, after a program that failed had time to recover. */
  again?(): void;
  /** The compiler threw during `request`, whose answer is empty. */
  lost(request: string, error: unknown): void;
}

/** Why nothing checked a shader. */
export interface Failure {
  /** The reason, as a sentence. */
  readonly reason: string;
  /** Whether the program did not run or was lost. Otherwise it runs, and the compiler threw on this
   *  source. */
  readonly program: boolean;
}

/** What TypeScript's client says when its program does not start or does not answer. The first two
 *  are this build's own words (`scripts/build.mjs`). */
const NO_PROGRAM =
  /^(the system did not start it|TypeScript \S+ is not installed|Unable to resolve @typescript|Executable not found|Refusing to load|SyncRpcChannel|Child process exited)/;

function isOfProgram(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const { syscall } = error as { syscall?: unknown };
  return (
    // The compiler's own class is not exported; its name is what it documents.
    error.name === 'TypeScriptProcessLost' ||
    (typeof syscall === 'string' && syscall.startsWith('spawn')) ||
    NO_PROGRAM.test(error.message)
  );
}

/** The sentence for a shader the compiler threw on, while its program runs. It names no file: the
 *  compiler reads the shaders of a project together, and one that it cannot read fails them all. */
function thrownOn(reason: string): string {
  return /maximum call stack/i.test(reason)
    ? 'A shader of this project nests too deeply for the TypeShade compiler, so nothing checked ' +
        'this file. Shorten the nesting in that shader.'
    : 'The TypeShade compiler failed on a shader of this project, so nothing checked this file: ' +
        `${reason} This is a mistake in the compiler. Report it at ` +
        'https://github.com/typeshade/typeshade/issues.';
}

/** How long a program that failed is left alone, since a failure can take seconds: on Windows
 *  TypeScript polls its pipe for five. The time doubles while it goes on failing. */
const FIRST_PAUSE_MS = 5_000;
const LAST_PAUSE_MS = 300_000;

/** Asks the compiler, and turns a failure into a value. One process has one compiler, so all that ask
 *  it share {@link compilerGuard}: a wait that one of them met is not met again by the others. */
export class CompilerGuard {
  private pausedUntil = 0;
  private pause = FIRST_PAUSE_MS;
  private readonly waiting = new Set<() => void>();
  /** Why the last question failed. */
  failure: Failure = { reason: '', program: false };

  /**
   * Asks one question.
   *
   * @param absent - the answer when the compiler fails, or its program failed a moment ago.
   * @param use - the question.
   * @param failed - is told of a failure, and not of a question that was left out.
   * @returns the compiler's answer or `absent`.
   */
  ask<T>(absent: T, use: () => T, failed: (error: unknown) => void): T {
    if (performance.now() < this.pausedUntil) return absent;
    try {
      const answer = use();
      this.pause = FIRST_PAUSE_MS;
      return answer;
    } catch (error) {
      this.failure = { reason: sentence(reasonOf(error)), program: isOfProgram(error) };
      if (this.failure.program) this.startPause();
      failed(error);
      return absent;
    }
  }

  /** Calls `again` when the pause that runs now is over, so that an editor can ask once more and an
   *  error does not outlive its cause. */
  afterPause(again: () => void): void {
    if (performance.now() < this.pausedUntil) this.waiting.add(again);
  }

  private startPause(): void {
    this.pausedUntil = performance.now() + this.pause;
    const timer: unknown = setTimeout(() => {
      this.pausedUntil = 0;
      const waiting = [...this.waiting];
      this.waiting.clear();
      for (const again of waiting) again();
    }, this.pause);
    // In node a timer keeps the process alive, and a server that ends must not wait for this one.
    (timer as { unref?(): void }).unref?.();
    this.pause = Math.min(this.pause * 2, LAST_PAUSE_MS);
  }
}

/** The guard of this process. */
export const compilerGuard = new CompilerGuard();

/**
 * Wraps a TypeShade service so that a request the compiler cannot answer gets an empty answer.
 *
 * @param shade - the service to wrap.
 * @param loss - is told each time that happens.
 * @param guard - what asks the compiler; a test has its own.
 * @returns the same service, which does not throw.
 */
export function withoutCompiler(
  shade: TypeshadeLanguageService,
  loss: CompilerLoss,
  guard: CompilerGuard = compilerGuard,
): TypeshadeLanguageService {
  const ask = <T>(request: string, absent: T, use: () => T): T =>
    guard.ask(absent, use, (error) => loss.lost(request, error));
  const unchecked = (uri: string, { reason, program }: Failure): TypeshadeDiagnostic[] => {
    if (loss.again !== undefined) guard.afterPause(loss.again);
    return [uncheckedDiagnostic(uri, program ? loss.unchecked(reason) : thrownOn(reason))];
  };
  const diagnosticsOf = (uri: string): readonly TypeshadeDiagnostic[] => {
    const found = ask('diagnostics', undefined, () => shade.getDiagnostics(uri));
    if (found === undefined) return unchecked(uri, guard.failure);
    const absent = found.find(saysAbsent);
    if (absent === undefined) return found;
    if (loss.absent === undefined) {
      loss.lost('diagnostics', absent.message);
      return unchecked(uri, { reason: absent.message, program: true });
    }
    loss.absent();
    return found.filter((d) => !saysAbsent(d));
  };
  return {
    openDocument: (uri, text, version) => shade.openDocument(uri, text, version),
    updateDocument: (uri, text, version) => shade.updateDocument(uri, text, version),
    closeDocument: (uri) => shade.closeDocument(uri),
    getDiagnostics: diagnosticsOf,
    getCompletions: (uri, position) =>
      ask('completions', [], () => shade.getCompletions(uri, position)),
    getHover: (uri, position) => ask('hover', undefined, () => shade.getHover(uri, position)),
    getDefinition: (uri, position) =>
      ask('definition', [], () => shade.getDefinition(uri, position)),
    getReferences: (uri, position, options) =>
      ask('references', [], () => shade.getReferences(uri, position, options)),
    getDocumentSymbols: (uri) => ask('symbols', [], () => shade.getDocumentSymbols(uri)),
    getSignatureHelp: (uri, position) =>
      ask('signature help', undefined, () => shade.getSignatureHelp(uri, position)),
    prepareRename: (uri, position) =>
      ask('rename', undefined, () => shade.prepareRename(uri, position)),
    rename: (uri, position, newName) =>
      ask('rename', {}, () => shade.rename(uri, position, newName)),
    getSemanticTokens: (uri, range) => ask('tokens', [], () => shade.getSemanticTokens(uri, range)),
    getCompiledOutput: (uri, target) =>
      ask('output', undefined, () => shade.getCompiledOutput(uri, target)),
    positionAt: (uri, offset) => ask('position', NOWHERE, () => shade.positionAt(uri, offset)),
    offsetAt: (uri, position) => ask('offset', 0, () => shade.offsetAt(uri, position)),
  };
}
