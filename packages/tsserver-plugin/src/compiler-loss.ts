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
//   the wasm build starts       the service answers with nothing, and with TS8081, which tells the
//                               author of a web page to call `initCompiler()`. In an editor that
//                               is the plugin's to do.

import type {
  TypeshadeDiagnostic,
  TypeshadeLanguageService,
  TypeshadePosition,
} from './compiler.js';

const NOWHERE: TypeshadePosition = { line: 0, character: 0 };

/** Whether a diagnostic is the TS8081 that names the call this plugin makes itself. The other forms
 *  of TS8081 say what happened to the compiler on this source, and those are shown. */
function asksForStart({ code, message }: TypeshadeDiagnostic): boolean {
  return code === 'TS8081' && message.includes('initCompiler()');
}

/** What {@link withoutCompiler} tells its caller. */
export interface CompilerLoss {
  /** The compiler has not started, or it stopped for good. Without this member, which the desktop
   *  does not have because nothing there can start it, the author sees the TS8081. */
  absent?(): void;
  /** The compiler threw during `request`, whose answer is empty. */
  lost(request: string, error: unknown): void;
}

/** A failure that took this long waited for a program that does not start: on Windows TypeScript
 *  polls its pipe for five seconds. */
const SLOW_MS = 1_000;
/** How long the program is then left alone, so that not every request waits as long. */
const PAUSE_MS = 30_000;

/**
 * Wraps a TypeShade service so that a request the compiler cannot answer gets an empty answer.
 *
 * @param shade - the service to wrap.
 * @param loss - is told each time that happens.
 * @returns the same service, which does not throw.
 */
export function withoutCompiler(
  shade: TypeshadeLanguageService,
  loss: CompilerLoss,
): TypeshadeLanguageService {
  let pausedUntil = 0;
  const ask = <T>(request: string, absent: T, use: () => T): T => {
    const began = Date.now();
    if (began < pausedUntil) return absent;
    try {
      return use();
    } catch (error) {
      const now = Date.now();
      if (now - began > SLOW_MS) pausedUntil = now + PAUSE_MS;
      loss.lost(request, error);
      return absent;
    }
  };
  const shown = (diagnostics: readonly TypeshadeDiagnostic[]): readonly TypeshadeDiagnostic[] => {
    if (loss.absent === undefined || !diagnostics.some(asksForStart)) return diagnostics;
    loss.absent();
    return diagnostics.filter((d) => !asksForStart(d));
  };
  return {
    openDocument: (uri, text, version) => shade.openDocument(uri, text, version),
    updateDocument: (uri, text, version) => shade.updateDocument(uri, text, version),
    closeDocument: (uri) => shade.closeDocument(uri),
    getDiagnostics: (uri) => ask('diagnostics', [], () => shown(shade.getDiagnostics(uri))),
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
