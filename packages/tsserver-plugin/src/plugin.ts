// === The plugin factory both entry points share ===
//
// `index.ts` is the desktop entry, which tsserver `require`s, and `web.ts` is the entry the web
// tsserver worker imports. Both call `createPlugin`. It lives in a module of its own because the
// desktop entry reads the file system for the path of the ambient library, and the web bundle
// must carry no Node module.

import type ts from 'typescript';
import { decorate, type ReadFrom } from './decorate.js';

/** What differs between the entries that share this factory. */
export interface PluginOptions {
  /** Where `readFile` comes from (`decorate.ts`). Desktop keeps the default; `web.ts` asks for
   *  `serverHost`. */
  readonly readFrom?: ReadFrom;
  /** The file that holds the ambient library (`decorate.ts`). Desktop names the one the build
   *  writes beside the bundle; the web entry has no file and names none. */
  readonly ambientLibUri?: string;
}

/**
 * The plugin, for whichever entry point calls it.
 *
 * @param modules - the modules tsserver shares with its plugins. `modules.typescript` is the
 *   server's own `typescript`, and it is the only one the plugin may use: a second instance
 *   would build nodes with a different `ts`, and every `ts.is*` check would then answer about
 *   the wrong syntax kinds.
 * @param options - what the entry point changes about the plugin: the reader and the ambient
 *   library's file.
 * @returns the plugin object tsserver uses, whose `create` returns the service for a project.
 */
export function createPlugin(
  modules: { readonly typescript: typeof ts },
  options: PluginOptions = {},
): ts.server.PluginModule {
  return {
    create(info: ts.server.PluginCreateInfo): ts.LanguageService {
      const logger = info.project.projectService.logger;
      const log = (message: string): void => {
        logger.info(message);
      };
      log(`[typeshade] plugin loaded (typescript ${modules.typescript.version})`);
      try {
        return decorate(info, modules.typescript, log, options);
      } catch (error) {
        // A plugin that throws here takes the project's TypeScript with it. Falling back to the
        // undecorated service costs TypeShade support and keeps everything else working, which
        // is the right way round; the message names the plugin so the log is searchable.
        const message = error instanceof Error ? error.message : String(error);
        log(`[typeshade] decoration failed, passing through: ${message}`);
        return info.languageService;
      }
    },
  };
}
