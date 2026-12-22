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
  /** The sentence for a shader that was not checked, from the reason. Without this member its
   *  diagnostics are empty. */
  unchecked?(reason: string): string;
  /** The compiler threw during `request`, whose answer is empty. */
  lost(request: string, error: unknown): void;
}

/** A failure that took this long waited for a program that does not start: on Windows TypeScript
 *  polls its pipe for five seconds. */
const SLOW_MS = 1_000;
/** How long the program is then left alone, so that not every request waits as long. */
const PAUSE_MS = 30_000;

/** Asks the compiler, and turns a failure into a value. One process has one compiler, so all that ask
 *  it share {@link compilerGuard}: a wait that one of them met is not met again by the others. */
export class CompilerGuard {
  private pausedUntil = 0;
  /** Why the last question failed, as a sentence. */
  reason = '';

  /**
   * Asks one question.
   *
   * @param absent - the answer when the compiler fails, or failed slowly a moment ago.
   * @param use - the question.
   * @param failed - is told of a failure, and not of a question that was left out.
   * @returns the compiler's answer or `absent`.
   */
  ask<T>(absent: T, use: () => T, failed: (error: unknown) => void): T {
    const began = Date.now();
    if (began < this.pausedUntil) return absent;
    try {
      return use();
    } catch (error) {
      const now = Date.now();
      if (now - began > SLOW_MS) this.pausedUntil = now + PAUSE_MS;
      this.reason = sentence(reasonOf(error));
      failed(error);
      return absent;
    }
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
  const unchecked = (uri: string, why: string): TypeshadeDiagnostic[] =>
    loss.unchecked === undefined ? [] : [uncheckedDiagnostic(uri, loss.unchecked(why))];
  const diagnosticsOf = (uri: string): readonly TypeshadeDiagnostic[] => {
    const found = ask('diagnostics', undefined, () => shade.getDiagnostics(uri));
    if (found === undefined) return unchecked(uri, guard.reason);
    const absent = found.find(saysAbsent);
    if (absent === undefined) return found;
    if (loss.absent === undefined) {
      loss.lost('diagnostics', absent.message);
      return unchecked(uri, absent.message);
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
