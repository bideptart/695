/* The little of Express these harnesses actually use, over node:http.
 *
 * `express` is a dependency of the API services, not of this website, so a
 * suite that mounts real middlewares on a real app could only run on a machine
 * that happened to have a checkout of default-api beside it. That made the core
 * gate 215-only (audit D-A7). The suites that need ONLY express — not sequelize
 * and the rest of the live closure — use the real one when it resolves and this
 * when it does not, and say in their output which one ran.
 *
 * Scope, deliberately small: app.use(mw), app.get/post/put/delete(path, ...mw),
 * express.json(), res.status().json()/send(), req.body, req.params from `:name`
 * and `?`-optional segments, req.query. Nothing else. A middleware that reaches
 * for more of Express than this will throw rather than quietly do nothing.
 */

const http = require('http');
const { URL } = require('url');

const compilePath = (pattern) => {
  const names = [];
  const source = pattern
    .split('/')
    .filter((s, i) => !(i === 0 && s === ''))
    .map((segment) => {
      if (!segment.startsWith(':')) return `/${segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`;
      const optional = segment.endsWith('?');
      names.push(segment.slice(1, optional ? -1 : undefined));
      return optional ? '(?:/([^/]+))?' : '/([^/]+)';
    })
    .join('');
  return { re: new RegExp(`^${source || '/'}/?$`), names };
};

const dress = (res) => {
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (body) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(body));
    return res;
  };
  res.send = (body) => {
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
    return res;
  };
  return res;
};

function createApp() {
  const globalMw = [];
  const routes = [];
  const app = (req, res) => app.handle(req, res);

  app.use = (mw) => { globalMw.push(mw); return app; };
  app.listen = (...args) => http.createServer(app).listen(...args);
  for (const verb of ['get', 'post', 'put', 'patch', 'delete']) {
    app[verb] = (pattern, ...chain) => {
      routes.push({ method: verb.toUpperCase(), ...compilePath(pattern), chain });
      return app;
    };
  }

  app.handle = (req, res) => {
    dress(res);
    const url = new URL(req.url, 'http://mini.invalid');
    req.query = Object.fromEntries(url.searchParams.entries());
    req.params = {};
    const route = routes.find((r) => r.method === req.method && r.re.test(url.pathname));
    if (route) {
      const m = route.re.exec(url.pathname);
      route.names.forEach((name, i) => { if (m[i + 1] !== undefined) req.params[name] = decodeURIComponent(m[i + 1]); });
    }
    const chain = [...globalMw, ...(route ? route.chain : [])];
    let i = 0;
    const next = (err) => {
      if (err) {
        res.statusCode = 500;
        res.end(JSON.stringify({ success: false, message: String(err && err.message) }));
        return;
      }
      const fn = chain[i];
      i += 1;
      if (!fn) {
        if (!res.writableEnded) {
          res.statusCode = route ? 500 : 404;
          res.end(JSON.stringify({ success: false, message: route ? 'no handler answered' : 'not found' }));
        }
        return;
      }
      let out;
      try { out = fn(req, res, next); } catch (error) { next(error); return; }
      if (out && typeof out.catch === 'function') out.catch(next);
    };
    next();
  };

  return app;
}

/* express.json(): read the body, parse it, never throw on rubbish. */
createApp.json = () => (req, _res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD') { req.body = {}; next(); return; }
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    try { req.body = raw ? JSON.parse(raw) : {}; } catch { req.body = {}; }
    next();
  });
};
createApp.urlencoded = () => createApp.json();

/** Real express when it resolves, this when it does not. MCM_HTTP_RUNNER=1
 *  forces this one, so the fallback is exercised on every machine. */
function resolveExpress(extraDirs = []) {
  if (process.env.MCM_HTTP_RUNNER !== '1') {
    for (const candidate of ['express', ...extraDirs]) {
      try { return { express: require(candidate), mode: 'real express' }; } catch { /* try the next */ }
    }
  }
  return { express: createApp, mode: 'node:http chain runner (tests/mini-express.cjs)' };
}

module.exports = { createApp, resolveExpress, createServer: (app) => http.createServer(app) };
