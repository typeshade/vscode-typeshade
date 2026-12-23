// === Keeping the TypeShade program's documents in step with tsserver's ===
//
// The plugin never reads a file itself (`docs/design.md` §1.1). Every text comes from
// tsserver's own script snapshots, and every decision to re-send one comes from comparing
// tsserver's own script version with what was last sent. That is what makes the two programs
// agree about what the user typed without the plugin watching the filesystem.
//
// Three transitions are handled here, and each exists because of something in the service's
// session (`vendor/typeshade/src/language-service/session/`):
//
//   a file loses its directive   closed, or the TypeShade program holds it forever: the file is
//                                still in the project, so pruning cannot reach it
//   a file leaves the project    closed on the next project version change, which is the only
//                                moment the file set can shrink
//   an imported shader changes   re-opened as a real document. The service's host caches a file
//                                pulled in through `readDocument` and never re-reads it, so an
//                                edit to an imported shader would otherwise be invisible to the
//                                importer's diagnostics

import type ts from 'typescript';
import type { TypeshadeLanguageService } from './compiler.js';

/** What `DocumentSync` needs from tsserver: script texts, their versions, the project's file
 *  set, and a version that changes whenever that set might have. Narrowed to what is used, so
 *  a test can supply it without standing up a server. */
export interface SyncHost {
  getScriptVersion(fileName: string): string;
  getScriptSnapshot(
    fileName: string,
  ): Pick<ts.IScriptSnapshot, 'getText' | 'getLength'> | undefined;
  getScriptFileNames(): string[];
  readFile?(fileName: string): string | undefined;
  getProjectVersion?(): string;
}

/**
 * Mirrors tsserver's documents into a `TypeshadeLanguageService`.
 *
 * It takes the rule for "is this text a shader" from its owner: the plugin has the server's
 * TypeScript to parse with, and the MCP server, which feeds this class from the disk, has none and
 * asks the compiler.
 *
 * One instance per project, owned by the decoration. Every entry point is cheap when nothing
 * changed: the common case is one string comparison per request.
 */
export class DocumentSync {
  /** Script version last sent to the TypeShade service, per open document. */
  private readonly open = new Map<string, string>();
  /** Files served to the service through `readDocument` and not yet opened as documents. */
  private readonly served = new Set<string>();
  /** The project version at the last prune. */
  private projectVersion = '';
  /** Monotonic document version handed to the service. Its own revision counter is what
   *  actually decides staleness, so this only has to never go backwards. */
  private nextVersion = 1;

  constructor(
    private readonly hasDirective: (fileName: string, text: string) => boolean,
    private readonly host: SyncHost,
    private readonly shade: TypeshadeLanguageService,
  ) {}

  /**
   * Brings `fileName` into the TypeShade program, or takes it back out.
   *
   * @param fileName - the file the request is about.
   * @param isTypeshade - whether it carries the directive right now.
   * @returns true when the TypeShade service holds the file and may be asked about it.
   */
  sync(fileName: string, isTypeshade: boolean): boolean {
    this.pruneIfProjectChanged();
    if (!isTypeshade) {
      // The directive was edited out. Close it now: nothing else can, because the file is still
      // a member of the project and so survives every prune. `served` is cleared too, so that a
      // file which later gets its directive back can be served again rather than being
      // remembered as something the service already holds.
      //
      // One window stays open here, and it is narrow enough to document rather than close: while
      // this file has no directive, an importer that asks gets its import unresolved, and the
      // importer's answer only refreshes once something names THIS file again. In practice the
      // user is typing in this file when they restore the directive, so the next request names
      // it; nothing but a file watcher would close the case where they are not.
      this.served.delete(fileName);
      if (this.open.delete(fileName)) this.shade.closeDocument(fileName);
      return false;
    }
    this.refreshOthers(fileName);
    return this.send(fileName);
  }

  /**
   * Reads a file the TypeShade program asked for because an open shader imports it.
   *
   * Only a file that carries the directive is served (`docs/design.md` §1.7): a plain
   * TypeScript module is written for the standard library, and the TypeShade program has none,
   * so pulling it in would report errors inside a file nobody asked to be a shader. A package's
   * `package.json` is served too: the compiler reads it to find a package an import names (its
   * change 0024). It is read through the host's own reader, as TypeScript reads one for module
   * resolution, so no script of the project is made for it, and it never becomes a document of
   * the TypeShade program.
   *
   * @param uri - the resolved file the import points at, or a `package.json` the rule looks for.
   * @returns the file's text, or undefined to leave the import unresolved.
   */
  readDocument = (uri: string): string | undefined => {
    if (uri === 'package.json' || uri.endsWith('/package.json')) return this.host.readFile?.(uri);
    if (this.open.has(uri)) return this.textOf(uri);
    const text = this.textOf(uri);
    if (text === undefined) return undefined;
    if (!this.hasDirective(uri, text)) return undefined;
    // Remembered so the next request promotes it to a real document, whose version the service
    // tracks; the copy the host keeps for a `readDocument` file never refreshes.
    this.served.add(uri);
    return text;
  };

  /** Every document the TypeShade service currently holds, for a test to assert against. */
  openFileNames(): readonly string[] {
    return [...this.open.keys()];
  }

  /** Sends `fileName`'s current text when its version moved, and reports whether the service
   *  holds it at all. */
  private send(fileName: string): boolean {
    const version = this.host.getScriptVersion(fileName);
    if (this.open.get(fileName) === version) return true;
    const text = this.textOf(fileName);
    if (text === undefined) {
      if (this.open.delete(fileName)) this.shade.closeDocument(fileName);
      return false;
    }
    const documentVersion = this.nextVersion++;
    if (this.open.has(fileName)) this.shade.updateDocument(fileName, text, documentVersion);
    else this.shade.openDocument(fileName, text, documentVersion);
    this.open.set(fileName, version);
    this.served.delete(fileName);
    return true;
  }

  /** Re-sends every other document whose text moved, and promotes anything served through
   *  `readDocument` into a real document.
   *
   *  Walking the OPEN set, not just the served one, is the fix for a leak the first version had:
   *  `send` removes a file from `served` once it becomes a document, so a loop over `served`
   *  alone touched an imported shader exactly once and never again. Editing `lib.shade.ts` then
   *  left `main.shade.ts`'s diagnostics stale until something asked about `lib` itself, which is
   *  precisely what §1.1's third rule exists to prevent. The cost of the wider walk is one map
   *  lookup and one string comparison per open document per request. */
  private refreshOthers(except: string): void {
    for (const uri of [...this.open.keys()]) {
      if (uri !== except) this.send(uri);
    }
    for (const uri of [...this.served]) this.send(uri);
  }

  /** Drops documents the project no longer holds. Only runs when the project version moved,
   *  because that is the only moment the file set can have shrunk. */
  private pruneIfProjectChanged(): void {
    const version = this.host.getProjectVersion?.();
    if (version === undefined || version === this.projectVersion) return;
    this.projectVersion = version;
    const inProject = new Set(this.host.getScriptFileNames());
    for (const fileName of [...this.open.keys()]) {
      if (!inProject.has(fileName)) {
        this.open.delete(fileName);
        this.served.delete(fileName);
        this.shade.closeDocument(fileName);
      }
    }
  }

  /** A file's current text, from the snapshot tsserver holds, or from the host's own reader for
   *  a file it has no snapshot for. */
  private textOf(fileName: string): string | undefined {
    const snapshot = this.host.getScriptSnapshot(fileName);
    if (snapshot !== undefined) return snapshot.getText(0, snapshot.getLength());
    return this.host.readFile?.(fileName);
  }
}
