// extensionTestsPath: a web-extension-host test module (plain CommonJS). make-ext.mjs prepends
// `const EXPECT = {...}` (variant, path, expected line of `declare function bar`).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const vscode = require('vscode');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('[f12-test]', ...a);
const short = (u) => (u ? u.toString() : String(u));

exports.run = async function run() {
  log('EXPECT', JSON.stringify(EXPECT));
  const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
  if (!folder) throw new Error('no workspace folder mounted');
  const uri = vscode.Uri.joinPath(folder.uri, 'a.ts');
  const doc = await vscode.workspace.openTextDocument(uri);
  const editor = await vscode.window.showTextDocument(doc);
  editor.selection = new vscode.Selection(0, 1, 0, 1); // inside `bar`
  const result = { variant: EXPECT.variant, tsconfig: EXPECT.withTsconfig };

  // 1. The definition provider (what F12 asks): poll until the TS server answers.
  let locs = [];
  const t0 = Date.now();
  while (Date.now() - t0 < 60000) {
    locs =
      (await vscode.commands.executeCommand(
        'vscode.executeDefinitionProvider',
        uri,
        new vscode.Position(0, 1),
      )) || [];
    if (locs.length) break;
    await sleep(1000);
  }
  result.definitionAfterMs = Date.now() - t0;
  result.locations = locs.map((l) => {
    const u = l.uri || l.targetUri;
    const r = l.range || l.targetSelectionRange || l.targetRange;
    if (!r) return { uri: short(u), raw: JSON.stringify(l) };
    return {
      uri: short(u),
      line1: r.start.line + 1,
      col1: r.start.character + 1,
      endCol1: r.end.character + 1,
    };
  });
  log('definition locations', JSON.stringify(result.locations));
  if (!locs.length) {
    log('RESULT', JSON.stringify({ ...result, outcome: 'NO_DEFINITION_FROM_SERVER' }));
    throw new Error('no definition');
  }
  const target = locs[0].uri || locs[0].targetUri;

  result.writableFileSystem = (() => {
    try {
      return vscode.workspace.fs.isWritableFileSystem(target.scheme);
    } catch (e) {
      return 'threw ' + e;
    }
  })();
  log('isWritableFileSystem(' + target.scheme + ')', String(result.writableFileSystem));

  // 2. Can the workbench open that URI at all (openTextDocument)?
  try {
    const d = await vscode.workspace.openTextDocument(target);
    result.openTextDocument = {
      ok: true,
      languageId: d.languageId,
      length: d.getText().length,
      expectLength: EXPECT.libLength,
    };
  } catch (e) {
    result.openTextDocument = { ok: false, error: String(e && e.message ? e.message : e) };
  }
  log('openTextDocument', JSON.stringify(result.openTextDocument));

  // 3. The real F12 command, from a.ts.
  await vscode.window.showTextDocument(doc);
  editor.selection = new vscode.Selection(0, 1, 0, 1);
  await vscode.commands.executeCommand('editor.action.revealDefinition');
  let active;
  const t1 = Date.now();
  while (Date.now() - t1 < 15000) {
    active = vscode.window.activeTextEditor;
    if (active && active.document.uri.toString() !== uri.toString()) break;
    await sleep(500);
  }
  active = vscode.window.activeTextEditor;
  const landed = active && active.document.uri.toString() !== uri.toString();
  result.f12 = {
    landed: !!landed,
    activeUri: short(active && active.document.uri),
    line1: active ? active.selection.active.line + 1 : null,
    lineText: active ? active.document.lineAt(active.selection.active.line).text : null,
    expectedLine1: EXPECT.targetLine1,
    docLength: active ? active.document.getText().length : null,
    isReadonly: undefined,
  };
  log('F12', JSON.stringify(result.f12));

  // 3b. Does the TypeScript extension serve the opened file (a hover on `bar` in it)?
  if (landed) {
    let hoverText = '';
    for (let i = 0; i < 10 && !hoverText; i++) {
      const hovers = await vscode.commands.executeCommand(
        'vscode.executeHoverProvider',
        active.document.uri,
        new vscode.Position(EXPECT.targetLine0, 20),
      );
      hoverText = (hovers || [])
        .map((h) => h.contents.map((c) => (typeof c === 'string' ? c : c.value)).join('\n'))
        .join('\n---\n');
      if (!hoverText) await sleep(1000);
    }
    result.hoverInOpenedFile = hoverText;
    log('hover in the opened file', JSON.stringify(hoverText));
  }

  // 4. Diagnostics of the opened file (the default-lib duplicates), polled for 25 s after open.
  const diagUri = landed ? active.document.uri : target;
  const seen = new Map();
  const t2 = Date.now();
  while (Date.now() - t2 < 25000) {
    for (const d of vscode.languages.getDiagnostics(diagUri)) {
      const k = d.source + '|' + d.code + '|' + d.range.start.line + '|' + d.message;
      if (!seen.has(k))
        seen.set(k, {
          at: Date.now() - t2,
          source: d.source,
          code: d.code,
          line1: d.range.start.line + 1,
          message: d.message,
        });
    }
    await sleep(1000);
  }
  result.diagnostics = [...seen.values()];
  result.diagnosticsFinal = vscode.languages.getDiagnostics(diagUri).length;
  log('diagnostics', JSON.stringify(result.diagnostics));
  log(
    'diagnostics of a.ts',
    JSON.stringify(vscode.languages.getDiagnostics(uri).map((d) => d.message)),
  );

  const ok = result.f12.landed && result.f12.line1 === EXPECT.targetLine1;
  log(
    'RESULT',
    JSON.stringify({
      ...result,
      outcome: ok
        ? 'F12_LANDED_AT_RIGHT_LINE'
        : result.f12.landed
          ? 'F12_LANDED_WRONG_LINE'
          : 'F12_DID_NOT_LAND',
    }),
  );
};
