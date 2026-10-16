/* MCM_MEDIA_SIGNED_LINKS_V1 - load single modules of a webpack "eval" bundle
 * WITHOUT running the bundle's entry point (which would connect to databases).
 *
 * Each module's source is taken from the bundle exactly as the service would
 * eval it, compiled with the same parameter names, and given a
 * __webpack_require__ that serves real modules from the same bundle except the
 * ids the test overrides with stubs. `require` inside a module is Node's
 * require relative to the bundle file - as in production, where the module
 * code runs inside the bundle's CommonJS wrapper - so the patched
 * require("./mediaLinkToken.js") resolves to dist/src/mediaLinkToken.js.
 */
const fs = require("fs");
const path = require("path");
const Module = require("module");

const MOD_RE = /\/\*\*\*\/ "([^"]+)"\n\/\*![^\n]*\n[^\n]*\n[^\n]*\*\/\n\(([^)]*)\) \{\n\neval\(("(?:[^"\\]|\\.)*")\);/gs;

function load(bundlePath, overrides) {
  const text = fs.readFileSync(bundlePath, "utf8");
  const sources = {};
  let m;
  while ((m = MOD_RE.exec(text))) sources[m[1]] = { params: m[2].split(",").map((s) => s.trim()).filter(Boolean), src: JSON.parse(m[3]) };
  const nodeRequire = Module.createRequire(bundlePath);
  const cache = {};
  function wr(id) {
    if (overrides && Object.prototype.hasOwnProperty.call(overrides, id)) return overrides[id];
    if (cache[id]) return cache[id].exports;
    const s = sources[id];
    if (!s) return nodeRequire(id); // externals: "axios", "crypto", ...
    const module = { exports: {} };
    cache[id] = module;
    const params = s.params.length ? s.params : ["module", "exports", "__webpack_require__"];
    const args = params.map((p) => (/exports/.test(p) && !/module/.test(p) ? module.exports : /require/.test(p) ? wr : module));
    // eslint-disable-next-line no-new-func
    const fn = new Function(...params, "require", "__dirname", "__filename", s.src);
    fn.call(module.exports, ...args, nodeRequire, path.dirname(bundlePath), bundlePath);
    return module.exports;
  }
  wr.r = (e) => Object.defineProperty(e, "__esModule", { value: true });
  wr.d = (e, d) => { for (const k in d) Object.defineProperty(e, k, { enumerable: true, get: d[k] }); };
  wr.n = (m2) => () => (m2 && m2.__esModule ? m2.default : m2);
  wr.o = (o, p) => Object.prototype.hasOwnProperty.call(o, p);
  return { require: wr, ids: Object.keys(sources) };
}
module.exports = { load };
