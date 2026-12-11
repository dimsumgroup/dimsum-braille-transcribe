/**
 * Minimal zero-dependency ES module wrapper for `mathcat.wasm`.
 * Works identically in Web browsers, WebView2 (Windows), WKWebView (macOS), and Node.js.
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8');

export default async function createMathCatModule(options = {}) {
  let wasmBytes = options.wasmBinary;
  if (!wasmBytes) {
    const url = options.wasmUrl || new URL('./mathcat.wasm', import.meta.url).href;
    if (typeof fetch === 'function' && !url.startsWith('file://')) {
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Failed to fetch mathcat.wasm (${res.status})`);
      }
      wasmBytes = await res.arrayBuffer();
    } else {
      const fs = await import('node:fs');
      const { fileURLToPath } = await import('node:url');
      wasmBytes = fs.readFileSync(url.startsWith('file://') ? fileURLToPath(url) : url);
    }
  }

  // `zip` on wasm32 pulls `getrandom/wasm_js` for zip-writing paths that MathCAT never invokes.
  // Stub those unused import slots so `mathcat.wasm` runs without `wasm-bindgen` runtime glue.
  const unusedStub = () => 0;
  const wasmImports = {
    __wbindgen_placeholder__: {
      __wbindgen_describe: () => {},
    },
    __wbindgen_externref_xform__: {
      __wbindgen_externref_statics_end: unusedStub,
      __wbindgen_externref_table_set_null: () => {},
      __wbindgen_externref_table_grow: unusedStub,
    },
  };

  const { instance } = await WebAssembly.instantiate(wasmBytes, wasmImports);
  const exports = instance.exports;

  const readMemString = (ptrFn, lenFn) => {
    const ptr = ptrFn() >>> 0;
    const len = lenFn() >>> 0;
    if (len === 0) return '';
    return textDecoder.decode(new Uint8Array(exports.memory.buffer, ptr, len));
  };

  const withUtf8Input = (str, fn) => {
    const encoded = textEncoder.encode(str);
    const ptr = exports.mathcat_alloc(encoded.length) >>> 0;
    try {
      new Uint8Array(exports.memory.buffer, ptr, encoded.length).set(encoded);
      return fn(ptr, encoded.length);
    } finally {
      exports.mathcat_free(ptr, encoded.length);
    }
  };

  if (exports.mathcat_init() === 0) {
    const err = readMemString(exports.mathcat_error_ptr, exports.mathcat_error_len);
    throw new Error(`MathCAT init failed: ${err || 'unknown error'}`);
  }

  const version = readMemString(exports.mathcat_version_ptr, exports.mathcat_version_len) || '0.7.8';

  return {
    version,
    setUebStartMode(mode) {
      const ok = withUtf8Input(mode, (ptr, len) => exports.mathcat_set_ueb_start_mode(ptr, len));
      if (ok === 0) {
        const err = readMemString(exports.mathcat_error_ptr, exports.mathcat_error_len);
        throw new Error(`MathCAT setUebStartMode("${mode}") failed: ${err || 'unknown error'}`);
      }
    },
    mathmlToUeb(mathml) {
      const outLen = withUtf8Input(mathml, (ptr, len) => exports.mathcat_mathml_to_ueb(ptr, len));
      if (outLen < 0) {
        const err = readMemString(exports.mathcat_error_ptr, exports.mathcat_error_len);
        throw new Error(`MathCAT mathmlToUeb failed: ${err || 'unknown error'}`);
      }
      const ptr = exports.mathcat_result_ptr() >>> 0;
      if (outLen === 0) return '';
      return textDecoder.decode(new Uint8Array(exports.memory.buffer, ptr, outLen));
    },
  };
}
