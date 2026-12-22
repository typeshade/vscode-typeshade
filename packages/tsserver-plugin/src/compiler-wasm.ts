// === The one function of the compiler that only the web needs ===
//
// The second and last file that imports the compiler (`compiler.ts` is the first). It is a file of its
// own so that no module of the desktop bundle imports the start of the wasm build.

export { initCompiler } from 'typeshade/wasm';
