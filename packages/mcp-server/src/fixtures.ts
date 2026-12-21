// === The shaders the server's tests read from disk ===
//
// Test-only. Each one exists because an assertion needs it, and each was run through the pinned
// compiler before any assertion was written against it, so a failing test means the server
// broke rather than the fixture being wrong about the language. Line numbers matter here: the
// assertions quote them, one-based, the way the tools print them.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/** A fragment shader with nothing wrong with it. `tint` is declared on line 7 and called on
 *  line 13. */
export const CLEAN = `"use typeshade"

class Color {
  color: location<0, vec4>
}

export function tint(x: f32): f32 {
  return x * 0.5
}

@fragment
export function fs(): Color {
  return { color: vec4(tint(1.), 0., 0., 1.) }
}
`;

/** Two real errors, on lines 5 and 6: a call to a function that does not exist (`UNKNOWN_FN`,
 *  TS8004, which TypeScript also finds as TS2304; the service keeps the compiler's report of the
 *  one mistake) and a vector of the wrong size (`TYPE_MISMATCH`, TS8003). The read of `a` on
 *  line 7 adds nothing: a refused declaration is the one diagnostic for its name. */
export const BROKEN = `"use typeshade"

@fragment
export function fs(): f32 {
  const a = nope(1.)
  let v: vec2 = vec3(1.)
  return a
}
`;

/** A compute kernel with a uniform struct and a storage array, for binding slots and for a run
 *  with bindings. `camera` is on line 8, `pixels` on line 9, the entry on lines 11 to 15. */
export const KERNEL = `"use typeshade"

class Camera {
  scale: f32
  offset: vec3
}

declare const camera: uniform<Camera>
declare const pixels: storage<array<f32>, "read_write">

@compute([64, 1, 1])
export function paint(gid: builtin<"global_invocation_id">) {
  const i = gid.x
  pixels[i] = pixels[i] * camera.scale + camera.offset.x
}
`;

/** A compute kernel that logs, for the lines a run prints: `console.log` on line 5 at every
 *  invocation, and `console.warn` on line 7 only past `gid.x` 1. */
export const LOGGING = `"use typeshade"
@compute([4])
export function main(gid: builtin<"global_invocation_id">): void {
  const x = f32(gid.x) * 1.5
  console.log("i =", gid.x, x)
  if (gid.x > 1) {
    console.warn("big", vec2(x, 2.))
  }
}
`;

/** A kernel that shows an array of structs and a matrix with `console.table` (compiler proposal
 *  0019): lines 10 and 11. */
export const TABLE = `"use typeshade"
class P {
  pos: vec2
  speed: f32
}
@compute([1])
export function main(): void {
  const ps: array<P, 2> = [{ pos: vec2(1., 2.), speed: 3. }, { pos: vec2(4., 5.), speed: 6. }]
  const m = mat2x2(1., 2., 3., 4.)
  console.table(ps)
  console.table(m)
}
`;

/** A fragment shader that reads a uniform struct and its own position, for a run of an entry
 *  point: at position (100.5, 50.5) with `gain` 2 it returns `vec4(2, 1, 0, 2)`. Line 16 is the
 *  statement after `u` is computed, where a breakpoint sees `u` and not yet `v`. */
export const GRADIENT = `"use typeshade"

class Tint {
  gain: f32
}

class Out {
  color: location<0, vec4>
}

declare const tint: uniform<Tint>

@fragment
export function fs(pos: builtin<"position">): Out {
  const u = pos.x / 100.5
  const v = pos.y / 101.
  return { color: vec4(u, v, 0., 1.) * tint.gain }
}
`;

/** A declaration TypeScript types as `number` and the compiler as `f32`, for the hover that only
 *  the compiler can answer. `x` is declared on line 4 and read on line 5. */
export const FLOAT = `"use typeshade"

export function half(): f32 {
  let x = 1.
  return x * 0.5
}
`;

/** A function that writes the object its caller passes, with no mark on either side (the
 *  compiler's change 0142): `swap` takes a `Pair` on line 8 and exchanges its fields. `add`
 *  gives its value back, and `demo` assigns it to `s`, which has no value before (change 0043).
 *  `demo` returns 2 + 3 = 5. */
export const REFERENCES = `"use typeshade"

class Pair {
  a: f32
  b: f32
}

function swap(p: Pair): void {
  const t = p.a
  p.a = p.b
  p.b = t
}

function add(a: f32, b: f32): f32 {
  return a + b
}

export function demo(): f32 {
  let p = new Pair()
  p.a = 1.
  p.b = 2.
  swap(p)
  let s: f32
  s = add(p.a, p.b)
  return p.a + s
}
`;

/** The imported half of a pair. `double` is declared on line 3. */
export const LIB = `"use typeshade"

export function double(x: f32): f32 {
  return x * 2.
}
`;

/** The importing half: `same` calls `double` on line 6. The two files are one program (compiler
 *  Rule 3.9), so the file is clean until the export it names goes away. Line 4 is blank here and
 *  a statement in `LIB`, which is what a breakpoint on it tells apart. */
export const MAIN = `"use typeshade"

import { double } from './lib.shade.js'

export function same(x: f32): f32 {
  return double(x) * 0.5
}
`;

/** A uniform that is not a struct. The GLSL emitter refused it until the compiler's change 0127
 *  gave it a std140 block of its own, so every emitter now compiles it. */
export const BARE_UNIFORM = `"use typeshade"

class Color {
  color: location<0, vec4>
}

declare const tint: uniform<vec4>

@fragment
export function fs(): Color {
  return { color: tint }
}
`;

/** A one-dimensional texture: the front end accepts it, and the GLSL emitter refuses it, since
 *  GLSL ES 3.00 has no 1d sampler. Only `compile()` meets that. */
export const TEXTURE_1D = `"use typeshade"

class Color {
  color: location<0, vec4>
}

declare const ramp: texture_1d<f32>

@fragment
export function fs(): Color {
  return { color: textureLoad(ramp, 0, 0) }
}
`;

/** A derivative, which has no value on the CPU without a stand-in. */
export const DERIVATIVE = `"use typeshade"

class Color {
  color: location<0, vec4>
}

@fragment
export function fs(pos: builtin<"position">): Color {
  const w = fwidth(pos.x)
  return { color: vec4(w, 0., 0., 1.) }
}
`;

/** A loop of 256 trips per level, three levels deep: about 17 million statements, which is past
 *  any budget a test sets. */
export const RUNAWAY = `"use typeshade"

export function heavy(seed: f32): f32 {
  let acc: f32 = seed
  for (let i = 0; i < 256; i++) {
    for (let j = 0; j < 256; j++) {
      for (let k = 0; k < 256; k++) {
        acc = acc + 1.
      }
    }
  }
  return acc
}

declare const out: storage<array<f32>, "read_write">

@compute([1])
export function spin(gid: builtin<"global_invocation_id">) {
  out[gid.x] = heavy(0.)
}
`;

/** A plain TypeScript module, which the server must leave alone. */
export const PLAIN = `export const answer = 42;
`;

/** A directory of files on disk, removed by `cleanup`. */
export interface TestProject {
  readonly root: string;
  /** Writes (or rewrites) a file, creating its directory. */
  write(file: string, text: string): string;
  cleanup(): void;
}

/**
 * Creates a temporary project.
 *
 * @param files - relative path to text.
 * @returns the project.
 */
export function testProject(files: Readonly<Record<string, string>>): TestProject {
  const root = mkdtempSync(join(tmpdir(), 'typeshade-mcp-'));
  const write = (file: string, text: string): string => {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    return path;
  };
  for (const [file, text] of Object.entries(files)) write(file, text);
  return { root, write, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}
