// The ambient library as an editor opens it (compiler change 0201, "Go to definition"): the file
// the build writes beside the plugin, in a real `tsserver.js`, and the two hovers of a swizzle
// whose text changed with that file's declarations.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AMBIENT_LIB,
  Harness,
  removeFixture,
  startServer,
  writeFixture,
} from './tsserver-harness.js';

/** Runs `body` against a server with the plugin, over `files`. */
async function withServer(
  files: Readonly<Record<string, string>>,
  body: (server: Harness, dir: string) => Promise<void>,
): Promise<void> {
  const dir = writeFixture(files);
  const server = startServer({ dir });
  try {
    await body(server, dir);
  } finally {
    server.stop();
    removeFixture(dir);
  }
}

/** Opens `file`, which may lie outside the fixture, and expects no diagnostic of any kind and no
 *  TypeShade service. Returns the config file of the project tsserver put it in. */
async function opensClean(server: Harness, file: string): Promise<string> {
  server.open(file, readFileSync(file, 'utf8'));
  expect(await server.diagnostics(file)).toEqual({
    semantic: [],
    syntactic: [],
    suggestion: [],
  });
  const info = await server.request<{ configFileName?: string }>('projectInfo', {
    file,
    needFileNameList: false,
  });
  expect(server.log()).toContain('[typeshade] plugin loaded');
  expect(server.log()).not.toContain('[typeshade] TypeShade service created');
  return info?.configFileName ?? '';
}

describe('the ambient library file, opened in a real tsserver (compiler change 0201)', () => {
  it('shows no diagnostic beside its tsconfig.json, and builds no TypeShade service', async () => {
    await withServer({}, async (server) => {
      expect(await opensClean(server, AMBIENT_LIB)).toBe(
        join(dirname(AMBIENT_LIB), 'tsconfig.json'),
      );
    });
  });

  it('shows no diagnostic alone, in an inferred project with the default library', async () => {
    const text = readFileSync(AMBIENT_LIB, 'utf8');
    await withServer({ 'lib.typeshade.d.ts': text }, async (server, dir) => {
      const file = join(dir, 'lib.typeshade.d.ts');
      expect(await opensClean(server, file)).toMatch(/inferred/i);
    });
  });
});

const SWIZZLES = `"use typeshade"
class Look { tint!: vec4 }
declare const u: uniform<Look>
export function f(v: vec3): f32 {
  const a = v.xy
  const b = u.tint.rgb
  return a.x + b.x
}
`;

describe('the hover of a swizzle, through the plugin (compiler change 0201)', () => {
  it('names the vector, for a value and for a uniform', async () => {
    await withServer({ 'swizzles.shade.ts': SWIZZLES }, async (server) => {
      server.open('swizzles.shade.ts');
      expect((await server.diagnostics('swizzles.shade.ts')).semantic).toEqual([]);
      const hover = async (needle: string) => {
        const before = SWIZZLES.slice(0, SWIZZLES.indexOf(needle) + needle.length - 1).split('\n');
        const info = await server.request<{ displayString?: string }>('quickinfo', {
          file: server.file('swizzles.shade.ts'),
          ...Harness.at(before.length - 1, before[before.length - 1].length),
        });
        return info?.displayString;
      };
      expect(await hover('v.xy')).toBe('(property) vec3.xy: vec2');
      expect(await hover('u.tint.rgb')).toBe('(property) vec4.rgb: vec3');
    });
  });
});
