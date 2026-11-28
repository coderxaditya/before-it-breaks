/** Binary files embedded by esbuild's binary loader (see the "bundle" script). */
declare module '*.zip' {
  const bytes: Uint8Array;
  export default bytes;
}
