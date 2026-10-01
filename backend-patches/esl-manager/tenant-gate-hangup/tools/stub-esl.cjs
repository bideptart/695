// Loads exposed-esl-bundle.js (a copy of the LIVE esl-manager bundle, tail
// edited only to expose __webpack_require__/__webpack_modules__ instead of
// eagerly invoking module 752 — same two bytes-for-bytes module bodies
// otherwise) with every external dependency stubbed via Module._load
// interception, proven to work for nested requires in this Node version
// (v22.23.2) by a standalone test before use here.
"use strict";
const Module = require("module");

function noop() {}

class FakeESLConnection {
  constructor(host, port, pw, cb) { this._cb = cb; setImmediate(() => cb && cb()); }
  api(cmd, cb) { const r = { getBody: () => "" }; if (cb) setImmediate(() => cb(r)); return Promise.resolve(r); }
  bgapi(cmd, arg, cb) { if (cb) setImmediate(() => cb({ getBody: () => "" })); return Promise.resolve(); }
  execute() {}
  subscribe() {}
  on() {}
  removeListener() {}
}

const stubs = {
  express: (() => {
    function express() {
      const app = {};
      const chain = () => app;
      app.use = chain; app.get = chain; app.post = chain;
      app.listen = () => ({ on: () => {} });
      return app;
    }
    express.json = () => (req, res, next) => next && next();
    return express;
  })(),
  http: { createServer: () => ({ listen: () => ({}), on: () => {} }) },
  ws: { WebSocketServer: class { constructor() {} on() {} } },
  dotenv: { config: () => ({}) },
  jsonwebtoken: { sign: () => "test-token", verify: () => ({}) },
  modesl: { Connection: FakeESLConnection },
  nats: {
    connect: async () => ({
      publish: noop,
      subscribe: () => ({ closed: new Promise(() => {}), [Symbol.asyncIterator]() { return { next: () => new Promise(() => {}) }; } }),
      close: async () => {},
    }),
    StringCodec: () => ({ encode: (s) => Buffer.from(String(s)), decode: (b) => b.toString() }),
    JSONCodec: () => ({ encode: (o) => Buffer.from(JSON.stringify(o)), decode: (b) => JSON.parse(b.toString()) }),
  },
  "@deepgram/sdk": { createClient: () => ({}) },
  "microsoft-cognitiveservices-speech-sdk": {},
  "node-vad": function VAD() {},
  "simple-json-db": class JsonDB { constructor() {} get() { return undefined; } set() {} },
  "@reduxjs/toolkit": {
    configureStore: (opts) => ({
      getState: () => ({ bridgeCalls: [] }),
      dispatch: noop,
      subscribe: noop,
    }),
    createSlice: (opts) => ({ reducer: (s) => s, actions: {} }),
  },
};

const realLoad = Module._load;
function install() {
  Module._load = function (request, parent, isMain) {
    if (Object.prototype.hasOwnProperty.call(stubs, request)) return stubs[request];
    return realLoad.apply(this, arguments);
  };
}
function uninstall() {
  Module._load = realLoad;
}

module.exports = { install, uninstall, stubs, FakeESLConnection };
