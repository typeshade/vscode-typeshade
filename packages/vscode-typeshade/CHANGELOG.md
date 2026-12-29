# Changelog

## 0.6.0

### Added

- A declared host function can be marked `@pure` (compiler change 0218). Completion after the `@`
  above a `declare function` offers it, and hover says what it promises.
- A program can compare two functions with `===` and `!==` (compiler change 0221).
- A new warning, `TS8083`, marks a read of an optional value that a call may have cleared (0222).

### Changed

- The compiler is `typeshade` at `73933830`. Its full changes are in the
  [compiler changelog](https://github.com/typeshade/typeshade/blob/73933830ec56be1f8f790b8402872f225764d5b1/CHANGELOG.md).
- In a file with an `import` or an `export`, a type that the file declares is the file's, also under
  a built-in type name such as `vec3` (compiler change 0217).
- A constant, a variable or a parameter hides a function of its name, so a call of it is `TS8004`,
  as TypeScript refuses it.
- A struct that holds itself through a union is `TS8010`.

### Fixed

- Accepting an attribute completion after `@` writes one `@`. Before, `@` became `@@vertex`, and
  after a typed prefix such as `@ver` no suggestion could be accepted.

## 0.5.1

0.4.0 and 0.5.0 reached neither the Marketplace nor Open VSX, so an update from 0.3.0 brings the changes
of 0.4.0 too. Read Changed of both if you have shader files.

### Added

- Go to definition on a built-in name opens it in VS Code for the Web too, in a read-only file
  that the extension serves (compiler change 0201).
- A shader can declare a function or a global that the host's own shader text supplies
  (`declare function`, `extern<T>`; compiler change 0209). The reflection tab lists them under
  `requires`. The Canvas and Run Entry cannot run such a shader and say so.
- A constant at the top of a file or a static field can hold a function (compiler change 0214),
  and a constant can name the length of an array (0215). A new warning, `TS8082`, marks a write
  that no entry can see (0203).
- A parameter takes a destructuring pattern: `function area({ a, b }: Size): f32`.

### Changed

- The compiler is `typeshade` at `87313c7d`. Its full changes are in the
  [compiler changelog](https://github.com/typeshade/typeshade/blob/87313c7dc6e99810cb380b15050d5b869e8d836b/CHANGELOG.md).
- A function you declare under the name of a
  constructor, such as `f32`, now wins over it (compiler change 0206).
- A declaration that takes the name of a built-in type, such as `interface vec3 { q: f32 }`, is
  refused (0217). Give it another name.
- An expression of written numbers has the value that TypeScript gives, on every target (0216).
  `floor(0.7 / 0.1)` is 6 everywhere, where a function gave 7.
- Some code that ran with a wrong value is refused instead, such as a read of a field before a
  mixin sets it.

### Fixed

- The file that go to definition opens shows no errors of its own.
- A project that holds only that file builds no TypeShade service.
- The editor accepts an array whose length is computed from constants, such as
  `new Array(LIMITS.a + LIMITS.b)`, as the compiler does. A class field takes its size from one too.
- A private member called on a parameter (`o.#p()`) could keep the compiler running without an
  end. It compiles now.

## 0.4.0

The compiler moves by about two months, and it refuses some code that 0.3.0 accepted. Read
Changed first if you have shader files.

### Added

- More of TypeScript compiles in a shader file: a union of GPU types, a function held in a
  variable and chosen at run time, recursion, assignment to a swizzle (`v.xy = …`), and `number`
  and `boolean` written as types.
- `group<1, uniform<T>>` puts a binding in the bind group you name.
- Go to definition works on a built-in name such as `mix`: on the desktop it opens the
  declaration in TypeShade's library.

### Changed

- The compiler is `typeshade` 0.1.0 at `6cc14c4e`. Its full changes are in the
  [compiler changelog](https://github.com/typeshade/typeshade/blob/6cc14c4e9d7c6580fba93931f5de869b7a884853/CHANGELOG.md).
- `@inout` and `@out` are refused with `TS8073`, and the inlay hint `&` that showed them is gone.
  A function changes an object that it receives, so a class or struct parameter needs no mark. For
  a number, a bool, a vector or a matrix, return the value.
- `@builtin(…)` and `@location(…)` on a parameter or a field give the warning `TS8028`. Write the
  attribute as a type: `uv: location<0, vec2>`, `pos: builtin<"position">`. The attributes of a
  function, such as `@vertex` and `@compute([8, 8, 1])`, stay.
- `pow(a, b)` is refused. Write `a ** b`.
- Hover, signature help and completion show one text for a name. A vector reads `vec3` where it
  read `vec3<f32>`, and a call shows the form that its arguments select.
- The extension ships as one package for each platform, ten in all, where it was one package for
  all. VS Code picks the package. A platform outside the ten, such as FreeBSD, stays at 0.3.0.

### Fixed

- A name has one colour wherever it is written. `@vertex` and `@fragment` have the colour of a
  function, as `@compute([8, 8, 1])` had. A binding has the same colour in its declaration and in
  its uses. A method and a called type, such as `f32(2)`, have the colour of a function.

## 0.3.0

### Added

- Nullable shader values (`T | null`) and three-state values (`T | null | undefined`) in
  functions, callbacks, generic classes, constructors, member variables and accessors. Hover
  preserves the declared absent states; diagnostics explain narrowing and invalid positions.
- Optional fields and parameters, fixed-array destructuring, and implicit absent returns
  follow the bundled compiler. Null-only implicit returns produce null; results admitting
  undefined produce undefined.

- An inlay hint `&` before each argument that an `@inout` or `@out` parameter takes, the
  compiler's parameter qualifiers (its change 0040). The call passes the variable unmarked, and
  the hint shows that the function may change it. The hint covers a function of the same file,
  called by its name or through its namespaces. VS Code shows it only where it shows inlay hints.

### Changed

- The compiler is `typeshade` 0.1.0 at `3e1e8420`. Its full changes are in the
  [compiler changelog](https://github.com/typeshade/typeshade/blob/3e1e8420a5313e045beb175131148920bfdc2d07/CHANGELOG.md).
  A hover on a qualified parameter shows its qualifier,
  and a read of a variable before it is assigned is the compiler's `TS8075`, where TypeScript
  reported TS2454.

### Fixed

- Nullable reads report the compiler diagnostic without duplicate TypeScript nullability
  errors. Valid null-only bare returns and fall-through do not retain TypeScript return errors.

- The preview panel shows an untitled editor that starts with `"use typeshade"`. Its WGSL and
  GLSL tabs were empty: the panel runs its own copy of the compiler's service, which left the
  untitled name out of its program, as the plugin's copy did before 0.2.1.
- The Reflection tab lists a program's overrides, and Run Entry on CPU runs an entry that reads
  an override or a module-scope `var` (a `workgroup` or a `private` one). The panel built the
  module it reflects and runs with four of the compiler's eight fields, and showed a static-only
  class, a namespace of functions, as an empty struct.

## 0.2.1

A fix over 0.2.0, with the same compiler (`typeshade` 0.0.1 at `7c274e2`).

### Fixed

- An untitled editor that starts with `"use typeshade"` now gets TypeShade's diagnostics and
  hover, on the desktop and on the web. Before, TypeScript's false errors went away and nothing
  took their place: an untitled editor's name has no extension, and the compiler's service left a
  file with such a name out of its program.

## 0.2.0

The first release that runs in VS Code for the Web, over the same compiler as 0.1.0: `typeshade`
0.0.1 at `7c274e2`. On the desktop nothing changes.

### Added

- Web support for the language features. On VS Code for the Web (vscode.dev and other pages) the
  TypeScript server plugin gives `"use typeshade"` files TypeShade's diagnostics, hover and
  imports between shader files, and TypeScript's false errors on them go away. Completion,
  signature help, references, rename and the outline use the same plugin methods and are not
  covered by a browser test.
- A web entry for the extension (`browser` in the manifest), a small stub, and a second plugin
  bundle for the browser.

### Notes

- The web build needs VS Code for the Web 1.110 or newer and a cross-origin isolated page. On an
  older VS Code the plugin is not loaded, and on a page that is not isolated the TypeScript server
  reports no semantic errors at all, so neither TypeScript nor TypeShade shows one. The extension
  says which once, when it activates.
- On the web every command of the extension shows a message and does nothing else: the preview, the
  Canvas, Run Entry on CPU, Copy Output, Open in Playground and Open Playground Link need the
  desktop version. The extension's settings are not read on the web.
- Tested on VS Code for the Web 1.139.1 and 1.110.0 in Chromium. Other browsers, other VS Code
  builds and a real installed copy on vscode.dev were not tested at the time of writing.
- The package grows from about 4.1 MB to 5.4 MB, which is the web plugin bundle (4.6 MB, about
  1.3 MB compressed). The desktop extension bundle is byte for byte what it was, and the
  desktop plugin bundle grew by 673 bytes for the split that lets both entries share one factory.

## 0.1.0

The first release, over the compiler `typeshade` 0.0.1 at `7c274e2`.

- A TypeScript server plugin gives `"use typeshade"` files TypeShade's diagnostics, hover,
  completions, signature help, definitions, references and rename.
- A preview panel shows the WGSL, the GLSL ES 3.00 and the reflection of the active file.
- A Canvas tab in the preview panel draws the active shader with the compiler's program runtime:
  the passes of a `typeshade.json` in order and then the main file, each frame, with `time`,
  `resolution`, `mouse`, `frame` and `timeDelta` filled where the uniform struct declares them
  and a checker on a texture that is no pass. It needs WebGPU in the webview; where there is
  none it says so and draws nothing. `TypeShade: Show Canvas` opens it.
- Run Entry on CPU runs an entry point of the file on the compiler's CPU oracle.
- Open in Playground and Open Playground Link move a workspace between the file's folder and the
  site's Playground, passes included.
- A link is data from a stranger, since the `vscode://` handler takes it from any web page: only a
  short link on `https://typeshade.dev` is fetched, and only to read where it redirects. Any
  other link is read from its own fragment and never fetched, and a redirect that does not lead
  back to `https://typeshade.dev` is refused. A link's files must be `.shade.ts` paths at or below
  the workspace folder, so a link cannot write outside the folder the user picked.
