/* Just enough browser for @/lib/utils to load under node. */
globalThis.Audio = class {};
globalThis.window = globalThis;
globalThis.document = { createElement: () => ({ style: {} }), addEventListener() {}, body: {} };
globalThis.navigator = { userAgent: 'node' };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.sessionStorage = globalThis.localStorage;
globalThis.location = { origin: 'http://localhost', href: 'http://localhost/', hostname: 'localhost' };
