// === The ambient library, as a file VS Code for the Web can open ===
//
// Compiler change 0201, "Go to definition", item 9, candidate (b) of
// `docs/measurements/web-f12/`: the web TypeScript server reads the file through this provider,
// and F12 on a builtin opens it. The package holds the file once, beside the web plugin
// (`scripts/package-extension.mjs`), so no bundle carries its text. The manifest's
// `onFileSystem:typeshade-ambient` makes VS Code activate the extension before the first read.

import * as vscode from 'vscode';
import { AMBIENT_LIB } from '../../tsserver-plugin/src/ambient-paths.js';

const FILES: readonly string[] = [AMBIENT_LIB, 'tsconfig.json'];

/**
 * A read-only file system of the two files.
 *
 * @param extension - the extension's own uri, under which the package holds them.
 * @returns the provider.
 */
export function ambientFiles(extension: vscode.Uri): vscode.FileSystemProvider {
  const directory = vscode.Uri.joinPath(extension, 'node_modules/@typeshade/tsserver-plugin');
  const texts = new Map<string, Uint8Array>();
  const read = async (uri: vscode.Uri): Promise<Uint8Array> => {
    const name = uri.path.slice(1);
    if (!FILES.includes(name)) throw vscode.FileSystemError.FileNotFound(uri);
    let text = texts.get(name);
    if (text === undefined) {
      text = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(directory, name));
      texts.set(name, text);
    }
    return text;
  };
  const refuse = (): never => {
    throw vscode.FileSystemError.NoPermissions('the TypeShade ambient library is read-only');
  };
  const entry = (type: vscode.FileType, size: number): vscode.FileStat => ({
    type,
    size,
    ctime: 0,
    mtime: 0,
  });
  return {
    onDidChangeFile: new vscode.EventEmitter<vscode.FileChangeEvent[]>().event,
    watch: () => new vscode.Disposable(() => undefined),
    stat: async (uri) =>
      uri.path === '/'
        ? entry(vscode.FileType.Directory, 0)
        : entry(vscode.FileType.File, (await read(uri)).byteLength),
    readDirectory: (uri) => {
      if (uri.path !== '/') throw vscode.FileSystemError.FileNotFound(uri);
      return FILES.map((name): [string, vscode.FileType] => [name, vscode.FileType.File]);
    },
    readFile: read,
    createDirectory: refuse,
    writeFile: refuse,
    delete: refuse,
    rename: refuse,
  };
}
