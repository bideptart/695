/* Reads the loaded Express routers - no request is made, so nothing can be ordered.
   Prints, for each route of interest, the names of the middleware in front of it. */
const path = require('path');
const root = process.argv[2];
const show = (file, want) => {
  const r = require(path.join(root, file)); const router = r.default || r;
  for (const layer of router.stack || []) {
    if (!layer.route) continue;
    const p = layer.route.path; if (!want.includes(p)) continue;
    const names = layer.route.stack.map((s) => s.name || s.handle.name || 'anonymous');
    console.log(`${file} ${Object.keys(layer.route.methods).join(',').toUpperCase()} ${p}: ${names.join(' > ')}`);
  }
};
try {
  show('routers/authRoute.js', ['/purchase-did', '/send-otp-signup', '/signup', '/signup-on-trial']);
  show('routers/validatorRoute.js', ['/account']);
} catch (e) { console.log('LOAD FAILED', e && e.message); process.exitCode = 1; }
setTimeout(() => process.exit(process.exitCode || 0), 300);
