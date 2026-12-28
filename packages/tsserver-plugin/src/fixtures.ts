// === The fixture project the tsserver test drives ===
//
// Test-only. `docs/design.md` §6 names what this has to contain, and every file here exists
// because one assertion needs it rather than for completeness: a clean shader, a shader with a
// real TypeShade error, a syntax error, an importing pair, a plain TypeScript file, a host file
// that imports a shader, a shader whose function writes the object its caller passes, one that
// reads a local before it is assigned, one that calls an ambient function and one a subgroup
// function, and a shader long enough to cross the 500-line threshold at which tsserver switches
// to `getRegionSemanticDiagnostics`.
//
// The shaders are written in the language the compiler's own examples use, and each was run
// through `createTypeshadeLanguageService` before any assertion was written against it, so a
// failing test means the plugin broke rather than the fixture being wrong about the language.

/** A shader with nothing wrong with it. `tint` is called once and declared once, which is what
 *  the references assertion counts. */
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

/** The same shader with its directive removed, for the transition that only `closeDocument` can
 *  handle: the file stays in the project, so no prune reaches it. */
export const CLEAN_WITHOUT_DIRECTIVE = CLEAN.replace('"use typeshade"\n', '');

/** A shader that calls `mix`, a name the ambient library declares, for go-to-definition on an
 *  ambient name (the compiler's change 0143). */
export const AMBIENT = `"use typeshade"

export function blend(a: vec3, b: vec3): vec3 {
  return mix(a, b, 0.5)
}
`;

/** A compute shader that calls `subgroupAdd`, one of the subgroup functions the ambient library
 *  declares (the compiler's change 0117). The call alone turns the capability on, so the file
 *  needs no `"enable subgroups"` directive. */
export const SUBGROUP = `"use typeshade"

declare const xs: storage<array<f32>, "read_write">

@compute([64])
export function total(gid: builtin<"global_invocation_id">) {
  xs[gid.x] = subgroupAdd(xs[gid.x])
}
`;

/** A shader with `f64` module constants (the compiler's change 0123): a constant folded from
 *  `Math.PI` and one from `sqrt`, one of the ten builtins an `f64` constant may call. */
export const F64 = `"use typeshade"

const TAU: f64 = 2 * Math.PI
const ROOT: f64 = sqrt(f64(2))

export function phase(x: f64): f64 {
  return x / TAU + ROOT
}
`;

/** A shader with a real TypeShade error: a call to a function that does not exist, which the
 *  front end reports as `UNKNOWN_FN` (TS8004). */
export const BROKEN = `"use typeshade"

@fragment
export function fs(): f32 {
  return nope(1.)
}
`;

/** A shader with a parse error, for the assertion that one broken paren is underlined once. */
export const SYNTAX = `"use typeshade"

@fragment
export function fs(): f32 {
  return vec4(1., 0.
}
`;

/** The imported half of the pair. */
export const LIB = `"use typeshade"

export function double(x: f32): f32 {
  return x * 2.
}
`;

/** The importing half. The specifier is `./lib.shade.js`, not `./lib.js`: the service resolves
 *  a relative import by rewriting a trailing `.js` to `.ts`, so `./lib.js` would look for
 *  `lib.ts` and find nothing. */
export const MAIN = `"use typeshade"

import { double } from './lib.shade.js'

@fragment
export function fs(): f32 {
  return double(2.)
}
`;

/** `shade-lib`'s `package.json`, as npm installs it: its shader module under the `typeshade`
 *  condition of `exports`, beside the JavaScript it publishes for hosts (the compiler's change
 *  0024, surface §68). */
export const PACKAGE_JSON = JSON.stringify(
  {
    name: 'shade-lib',
    version: '1.0.0',
    exports: { '.': { typeshade: './src/index.shade.ts', default: './dist/index.js' } },
  },
  null,
  2,
);

/** The shader module `shade-lib` publishes. */
export const PACKAGE_SHADER = `"use typeshade"

export function triple(x: f32): f32 {
  return x * 3.
}
`;

/** A shader that imports `triple` from `shade-lib` by the package's name. */
export const USES_PACKAGE = `"use typeshade"

import { triple } from 'shade-lib'

@fragment
export function fs(): f32 {
  return triple(2.)
}
`;

/** A shader whose struct field carries a `builtin<...>`, for the one completion no TypeScript
 *  program could produce. The cursor goes inside that string, and a STRUCT FIELD is the right
 *  place for it rather than an entry point's parameter: the service filters the ids to the
 *  enclosing function's stage, so a parameter would offer the vertex pair or the fragment four
 *  but never both, and the assertion wants the whole vocabulary. */
export const BUILTIN = `"use typeshade"

class Clip {
  pos: builtin<"position">
}

@vertex
export function vs(): Clip {
  return { pos: vec4(0., 0., 0., 1.) }
}
`;

/** A shader whose exported function carries a doc comment, for the hover split. The service
 *  renders a documented symbol as a fenced signature followed by prose, which is the only shape
 *  that exercises both halves of `splitHover`: an undocumented one is fence-only and a builtin
 *  id is prose-only. */
export const DOCUMENTED = `"use typeshade"

/** Halves a value, which is the whole of what it does. */
export function tint(x: f32): f32 {
  return x * 0.5
}

@fragment
export function fs(): f32 {
  return tint(1.)
}
`;

/** A shader whose function writes the object its caller passes, with no mark on either side
 *  (the compiler's change 0142), whose value is given back instead (`s = add(...)`), and which
 *  hands an unannotated `-1` to a constructor whose parameter declares `i32` (changes 0036 and
 *  0037). The compiler and its language service accept it with no diagnostic. */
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

class Hit {
  objectIndex: i32
  constructor(objectIndex: i32) {
    this.objectIndex = objectIndex
  }
}

@fragment
export function fs(): f32 {
  let p = new Pair()
  p.a = 1.
  swap(p)
  let s: f32
  s = add(p.a, p.b)
  let objectIndex = -1
  const hit = new Hit(objectIndex)
  return p.b + s + f32(hit.objectIndex)
}
`;

/** A shader that reads a local before it is assigned: the compiler's `TS8075`, which the editor
 *  shows in the place of TypeScript's TS2454 (the compiler's change 0043). */
/** A host function marked `@pure` (compiler change 0218, surface §79): a promise that the
 *  compiler may share and drop its calls. It is a `declare function` with no body. */
export const PURE = `"use typeshade"

@pure declare function project(p: vec2, h: f32): vec4;

@fragment
export function fs(uv: location<0, vec2>): vec4 {
  return project(uv, 1.)
}
`;

/** The mark in the one wrong place a body makes: `TS8028`. */
export const PURE_ON_BODY = `"use typeshade"

@pure
export function twice(x: f32): f32 {
  return x * 2.
}
`;

export const UNASSIGNED = `"use typeshade"

@fragment
export function fs(): f32 {
  let s: f32
  return s
}
`;

/** A shader with an import it does not use, so `organizeImports` and `getPasteEdits` have
 *  something to do. On `broken.shade.ts` they answer empty from both servers, which made the
 *  assertion about them true without the plugin. */
export const UNUSED_IMPORT = `"use typeshade"

import { double } from './lib.shade.js'

@fragment
export function fs(): f32 {
  return 1.
}
`;

/** A plain TypeScript file, for the pass-through equality assertion. Nothing about it is
 *  TypeShade, and the plugin must leave every answer about it byte for byte as it was. */
export const HOST = `export interface Frame {
  readonly width: number
  readonly height: number
}

export function area(frame: Frame): number {
  return frame.width * frame.height
}

export const first: Frame = { width: 1, height: 1 }
`;

/** A host file that imports a shader, which is the §1.6 case: the host side stays plain
 *  TypeScript and the plugin does not touch it. */
export const HOST_IMPORTS_SHADER = `import { fs } from './clean.shade.js'

export const entry = fs
`;

/**
 * A shader of at least `lines` lines, which is what puts it past tsserver's 500-line region
 * diagnostics threshold.
 *
 * @param lines - the least number of lines wanted.
 * @returns the shader's text.
 */
export function longShader(lines: number): string {
  const parts = ['"use typeshade"', ''];
  for (let i = 0; parts.length < lines; i++) {
    parts.push(`export function h${i}(x: f32): f32 {`, `  return x * ${i + 1}.`, '}', '');
  }
  parts.push('@fragment', 'export function fs(): f32 {', '  return h0(1.)', '}');
  return parts.join('\n');
}

/** The tsconfig the fixture project uses: ordinary settings, with no mention of TypeShade. The
 *  plugin arrives through the server's own `--globalPlugins`, which is how VS Code passes it. */
export const TSCONFIG = JSON.stringify(
  {
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      lib: ['ES2022', 'DOM'],
      strict: true,
      noEmit: true,
    },
    include: ['*.ts'],
  },
  null,
  2,
);

/** Every name whose colour the TextMate grammar decides by syntax: an attribute with and without
 *  arguments, and a resource at its declaration and at its uses. */
export const COLOURS = `"use typeshade"

class Camera {
  pos: vec4
}

class Ray {
  reach: f32 = 1.
  point(t: f32): f32 {
    return this.reach * t
  }
}

declare const cam: uniform<Camera>
declare const data: storage<array<f32>, "read_write">

@pure declare function project(p: vec2, h: f32): vec4;

@fragment
export function fs(uv: location<0, vec2>): vec4 {
  const ray = new Ray()
  const gain = f32(2) * ray.point(uv.x)
  return cam.pos * gain
}

@compute([8, 8, 1])
export function cs(id: builtin<"global_invocation_id", vec3<u32>>) {
  data[id.x] = 1.
}
`;

/** The same text as plain TypeScript, whose colours are TypeScript's own. */
export const COLOURS_WITHOUT_DIRECTIVE = COLOURS.replace('"use typeshade"\n', 'export {}\n');

/** Every file of the fixture project, by name. */
export const PROJECT: Readonly<Record<string, string>> = {
  'tsconfig.json': TSCONFIG,
  'clean.shade.ts': CLEAN,
  'broken.shade.ts': BROKEN,
  'syntax.shade.ts': SYNTAX,
  'lib.shade.ts': LIB,
  'main.shade.ts': MAIN,
  'builtin.shade.ts': BUILTIN,
  'documented.shade.ts': DOCUMENTED,
  'ambient.shade.ts': AMBIENT,
  'subgroup.shade.ts': SUBGROUP,
  'f64.shade.ts': F64,
  'unused-import.shade.ts': UNUSED_IMPORT,
  'host.ts': HOST,
  'host-imports-shader.ts': HOST_IMPORTS_SHADER,
  'big.shade.ts': longShader(520),
  'uses-package.shade.ts': USES_PACKAGE,
  'references.shade.ts': REFERENCES,
  'unassigned.shade.ts': UNASSIGNED,
  'pure.shade.ts': PURE,
  'pure-on-body.shade.ts': PURE_ON_BODY,
  'colours.shade.ts': COLOURS,
  'plain-colours.ts': COLOURS_WITHOUT_DIRECTIVE,
  'node_modules/shade-lib/package.json': PACKAGE_JSON,
  'node_modules/shade-lib/src/index.shade.ts': PACKAGE_SHADER,
  'node_modules/shade-lib/dist/index.js': 'export const triple = (x) => x * 3\n',
};

/** A host project that imports shader modules the way the compiler's host import sets it up
 *  (compiler proposals 0009, 0013, 0016 and 0138, surface §64, §65 and §67): the host
 *  `tsconfig.json` resolves `./terrain.shade.ts` to the generated host view through
 *  `moduleSuffixes`, and excludes the shader sources. `app.ts` calls a helper; `gpu.ts` calls a
 *  `@compute` entry, draws a full-screen `@fragment` entry and draws one that reaches no binding
 *  with no bindings argument (change 0125); `kernel.ts` calls a kernel
 *  function with a `Float32Array` and with a `Buffer` that `array()` makes. Each view is the text
 *  `typeshade sync` writes for its module at the pin, with the author's comments (change 0108) in the
 *  words of a library (change 0184), the host type family (change 0116) and the default export,
 *  the compiled program. The compiler's own tests hold the generation, and this fixture holds
 *  what the editor makes of it. The views import the host types, `Buffer` and `Pack` from
 *  `typeshade/runtime/internal`, which a host project has installed, so the test links the
 *  pinned compiler as `node_modules/typeshade`. */
export const HOST_IMPORT_PROJECT: Readonly<Record<string, string>> = {
  'tsconfig.json': JSON.stringify(
    {
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'bundler',
        allowImportingTsExtensions: true,
        moduleSuffixes: ['.typeshade', ''],
        lib: ['ES2022', 'DOM'],
        strict: true,
        noEmit: true,
      },
      include: ['*.ts'],
      exclude: ['*.shade.ts'],
    },
    null,
    2,
  ),
  'terrain.shade.ts': `"use typeshade"

export function height(p: vec2, k: vec4): f32 {
  return k.x * sin(p.x * k.y) + k.z * cos(p.y * k.w)
}

export function normal(p: vec2, k: vec4): vec3 {
  const e = 0.001
  const dx = height(p + vec2(e, 0.), k) - height(p - vec2(e, 0.), k)
  const dy = height(p + vec2(0., e), k) - height(p - vec2(0., e), k)
  return normalize(vec3(-dx, 2. * e, -dy))
}
`,
  'terrain.shade.typeshade.ts': `// Generated by typeshade from terrain.shade.ts. Do not edit; \`typeshade sync\` rewrites it.

import type { f32, vec2, vec3, vec4 } from "typeshade/runtime/internal";
import type { Pack } from "typeshade/runtime/internal";
export declare function height(p: vec2, k: vec4): f32;
export declare function normal(p: vec2, k: vec4): vec3;
/** The compiled program: its shader text and the binding layout of each entry, which the program runtime loads. */
declare const program: Pack<{  }>;
export default program;
`,
  'app.ts': `import type { f32, vec3 } from 'typeshade/runtime'
import { height, normal } from './terrain.shade.ts'

const k = [1, 0.5, 2, 0.25] as const
export const h: f32 = height([0.5, 0.5], k)
export const n: vec3 = normal([0.5, 0.5], k)
`,
  'kernels.shade.ts': `"use typeshade"

const WIDTH: override<u32> = 64

declare const k: uniform<f32>
declare const xs: storage<array<f32>>
declare const ys: storage<array<f32>, "read_write">

@compute([WIDTH])
export function scale(gid: builtin<"global_invocation_id">) {
  if (gid.x >= xs.length) {
    return
  }
  ys[gid.x] = xs[gid.x] * k
}
`,
  'kernels.shade.typeshade.ts': `// Generated by typeshade from kernels.shade.ts. Do not edit; \`typeshade sync\` rewrites it.

import type { f32, u32 } from "typeshade/runtime/internal";
import type { Pack } from "typeshade/runtime/internal";
import type { Buffer } from "typeshade/runtime/internal";
/** The workgroup size is [64, 1, 1] by default; the \`offset\` of \`{ indirect, offset? }\` counts elements, not bytes. */
export declare function scale(bindings: { readonly k: f32; readonly xs: Float32Array; readonly ys: Float32Array }, workgroups: number | readonly [number, number?, number?] | { readonly indirect: Buffer<u32>; readonly offset?: number }, options?: { readonly constants?: Readonly<Record<string, number | boolean>> }): Promise<void>;
export declare function scale(bindings: { readonly k: f32; readonly xs: Float32Array | Buffer<f32>; readonly ys: Buffer<f32> }, workgroups: number | readonly [number, number?, number?] | { readonly indirect: Buffer<u32>; readonly offset?: number }, options?: { readonly constants?: Readonly<Record<string, number | boolean>> }): void;
export declare function scale(bindings: { readonly k: f32; readonly xs: Float32Array | Buffer<f32>; readonly ys: Float32Array | Buffer<f32> }, workgroups: number | readonly [number, number?, number?] | { readonly indirect: Buffer<u32>; readonly offset?: number }, options?: { readonly constants?: Readonly<Record<string, number | boolean>> }): Promise<void>;
/** The compiled program: its shader text and the binding layout of each entry, which the program runtime loads. */
declare const program: Pack<{ readonly scale: { readonly k: f32 | { readonly mapAsync: unknown; readonly getMappedRange: unknown }; readonly xs: Float32Array | Buffer<f32> | { readonly mapAsync: unknown; readonly getMappedRange: unknown }; readonly ys: Float32Array | Buffer<f32> | { readonly mapAsync: unknown; readonly getMappedRange: unknown } } }>;
export default program;
`,
  'plasma.shade.ts': `"use typeshade"

class Frame {
  time: f32
  scale: f32
}

declare const frame: uniform<Frame>

class Color {
  color: location<0, vec4>
}

@fragment
export function fs(p: builtin<"position">): Color {
  const uv = p.xy * frame.scale
  const v = sin(uv.x + frame.time) * cos(uv.y - frame.time)
  const c = v * 0.5 + 0.5
  return { color: vec4(c, c * c, 1 - c, 1) }
}
`,
  'plasma.shade.typeshade.ts': `// Generated by typeshade from plasma.shade.ts. Do not edit; \`typeshade sync\` rewrites it.

import type { f32 } from "typeshade/runtime/internal";
import type { Pack } from "typeshade/runtime/internal";
/** Draws one frame into target. The first draw into a canvas decides its tier: WebGPU, then WebGL2, then the CPU. The promise resolves when the frame is submitted; nothing is read back. */
export declare function fs(target: HTMLCanvasElement | OffscreenCanvas, bindings: { readonly frame: { readonly time: f32; readonly scale: f32 } }): Promise<void>;
/** The compiled program: its shader text and the binding layout of each entry, which the program runtime loads. */
declare const program: Pack<{ readonly fs: { readonly frame: { readonly time: f32; readonly scale: f32 } | { readonly mapAsync: unknown; readonly getMappedRange: unknown } } }>;
export default program;
`,
  'solid.shade.ts': `"use typeshade"

@fragment
export function fs(): location<0, vec4> {
  return vec4(1., 0.5, 0., 1.)
}
`,
  'solid.shade.typeshade.ts': `// Generated by typeshade from solid.shade.ts. Do not edit; \`typeshade sync\` rewrites it.

import type { Pack } from "typeshade/runtime/internal";
/** Draws one frame into target. The first draw into a canvas decides its tier: WebGPU, then WebGL2, then the CPU. The promise resolves when the frame is submitted; nothing is read back. */
export declare function fs(target: HTMLCanvasElement | OffscreenCanvas, bindings?: {}): Promise<void>;
/** The compiled program: its shader text and the binding layout of each entry, which the program runtime loads. */
declare const program: Pack<{ readonly fs: {  } }>;
export default program;
`,
  'gpu.ts': `import { array } from 'typeshade/runtime'
import { scale } from './kernels.shade.ts'
import { fs } from './plasma.shade.ts'
import { fs as solid } from './solid.shade.ts'

const xs = Float32Array.from({ length: 256 }, (_, i) => i)
const ys = new Float32Array(256)
export const read: Promise<void> = scale({ k: 2.5, xs, ys }, 4)
export const queued: void = scale({ k: 2.5, xs, ys: array(new Float32Array(256)) }, 4)

declare const canvas: HTMLCanvasElement
export const frame: Promise<void> = fs(canvas, { frame: { time: 0, scale: 0.02 } })
export const blank: Promise<void> = solid(canvas)
`,
  'overrides.ts': `import { array, createDevice } from 'typeshade/runtime'
import 'typeshade/fuse'
import { scale } from './kernels.shade.ts'

const xs = Float32Array.from({ length: 259 }, (_, i) => i)
const ys = new Float32Array(xs.length)
export const read: Promise<void> = scale({ k: 2.5, xs, ys }, 9, { constants: { WIDTH: 32 } })
export const queued: void = scale({ k: 2.5, xs, ys: array(ys) }, 9, { constants: { WIDTH: 32 } })

export async function planned() {
  const device = await createDevice({ prefer: ['cpu'] })
  try {
    const input = device.array(xs)
    const output = device.array(xs.length, 'f32')
    return await device.fuse(() => {
      scale({ k: 2.5, xs: input, ys: output }, 9, { constants: { WIDTH: 32 } })
    })
  } finally {
    await device.dispose()
  }
}
`,
  'loops.shade.ts': `"use typeshade"

export function height(p: vec2, k: vec4): f32 {
  return k.x * sin(p.x * k.y) + k.z * cos(p.y * k.w)
}

/** Fills \`out\` with the height field, one value for each texel. */
export function render(k: vec4, size: u32, out: array<f32>) {
  for (let i: u32 = 0; i < size * size; i++) {
    const p = vec2(f32(i % size), f32(i / size)) / f32(size)
    out[i] = height(p, k)
  }
}

export function total(xs: array<f32>): f32 {
  let s = 0.
  for (const x of xs) {
    s += x
  }
  return s
}
`,
  'loops.shade.typeshade.ts': `// Generated by typeshade from loops.shade.ts. Do not edit; \`typeshade sync\` rewrites it.

import type { f32, u32, vec2, vec4 } from "typeshade/runtime/internal";
import type { Pack } from "typeshade/runtime/internal";
import type { Buffer } from "typeshade/runtime/internal";
export declare function height(p: vec2, k: vec4): f32;
/** Fills \`out\` with the height field, one value for each texel. */
export declare function render(k: vec4, size: u32, out: Float32Array): Promise<void>;
export declare function render(k: vec4 | Buffer<vec4>, size: u32 | Buffer<u32>, out: Buffer<f32>): void;
export declare function render(k: vec4 | Buffer<vec4>, size: u32 | Buffer<u32>, out: Float32Array | Buffer<f32>): Promise<void>;
export declare function total(xs: Float32Array): Promise<f32>;
export declare function total(xs: Float32Array | Buffer<f32>): Buffer<f32>;
/** The compiled program: its shader text and the binding layout of each entry, which the program runtime loads. */
declare const program: Pack<{  }>;
export default program;
`,
  'kernel.ts': `import { array, type Buffer, type f32 } from 'typeshade/runtime'
import { render, total } from './loops.shade.ts'

const k = [1, 0.5, 2, 0.25] as const
const img = new Float32Array(64 * 64)
export const filled: Promise<void> = render(k, 64, img)
const dev = array(new Float32Array(64 * 64))
export const queued: void = render(k, 64, dev)
export const sum: Promise<number> = total(img)
export const onDevice: Buffer<f32> = total(dev)
`,
};

/** A workspace with no `tsconfig.json` at all, which is how most people first open a shader:
 *  tsserver puts the file in an inferred project, whose constructor calls `enableGlobalPlugins`
 *  (`typescript.js:184978`), so the plugin is enabled there too. */
export const INFERRED_PROJECT: Readonly<Record<string, string>> = {
  'clean.shade.ts': CLEAN,
};
