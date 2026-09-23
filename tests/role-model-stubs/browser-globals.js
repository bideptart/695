/* Just enough browser for these screens to load under node.
   Its own file rather than an edit to tests/browser-globals-stub.js, which the
   pricing test injects and another lane is editing. */
globalThis.Audio = class {};
globalThis.window = globalThis;
globalThis.document = {
  documentElement: { style: {}, classList: { add() {}, remove() {}, contains: () => false } },
  createElement: () => ({ style: {} }),
  addEventListener() {},
  removeEventListener() {},
  body: { style: {}, appendChild() {}, removeChild() {} },
};
globalThis.navigator = { userAgent: 'node' };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.sessionStorage = globalThis.localStorage;
globalThis.location = { origin: 'http://localhost', href: 'http://localhost/', hostname: 'localhost' };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
