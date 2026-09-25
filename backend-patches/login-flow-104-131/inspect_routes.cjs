/* Reads the loaded auth router - no request is made. */
const path = require('path'); const root = process.argv[2];
try {
  const r = require(path.join(root, 'routers/authRoute.js')); const router = r.default || r;
  for (const l of router.stack || []) if (l.route && ['/auth/google', '/update-user-setting', '/send-otp', '/verify-otp'].includes(l.route.path))
    console.log(`POST ${l.route.path}: ${l.route.stack.map((s) => s.name || 'anonymous').join(' > ')}`);
  const c = require(path.join(root, 'controllers/AuthController.js')).default;
  console.log('googleLogin is a function:', typeof (c && c.googleLogin) === 'function');
} catch (e) { console.log('LOAD FAILED', e && e.message); process.exitCode = 1; }
setTimeout(() => process.exit(process.exitCode || 0), 300);
