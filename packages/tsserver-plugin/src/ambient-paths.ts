// The names of the ambient library file. No import: both web bundles take them.

/** The file that holds the ambient library, `AMBIENT_LIB_FILE_TEXT` (compiler change 0201). */
export const AMBIENT_LIB = 'lib.typeshade.d.ts';

/** The scheme of the web extension's read-only file system, which holds that file and its
 *  `tsconfig.json` (`packages/vscode-typeshade/src/ambient-files.ts`). */
export const AMBIENT_SCHEME = 'typeshade-ambient';

/** The path VS Code for the Web's TypeScript extension maps to `typeshade-ambient:/lib.typeshade.d.ts`,
 *  as `/<scheme>/<authority>/<path>` (`docs/measurements/web-f12/`). */
export const WEB_AMBIENT_LIB_PATH = `/${AMBIENT_SCHEME}/ts-nul-authority/${AMBIENT_LIB}`;
