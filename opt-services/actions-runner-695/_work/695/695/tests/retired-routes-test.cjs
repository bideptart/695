/* Routes the server retired in the third round, and the one about your own
 * sessions.
 *
 * The round-three server answers these with 410 "This route has been
 * retired." (server/services-104/numbers-round-3): they answered or ordered
 * with no sign-in or no payment, or handed out every company's numbers.
 *
 *   GET  /api/numbers/release/:uuid      emptied any company's call handling
 *   POST /api/did/complete-did-process   ordered a number on the browser's word
 *                                        that the payment had succeeded
 *   POST /api/did/create-order           the legacy order: charged what it was sent
 *   GET  /api/did/list                   the carrier account's whole list
 *   GET  /api/did/owned-list
 *   POST /api/didw/list
 *   GET  /api/didw/owned-list
 *   POST /api/didw/order                 the test order
 *
 * The portal must not call any of them - a call would now fail in front of a
 * customer - and must not grow a call back. This reads every source file under
 * src/ and fails if one names any of these addresses.
 *
 * And `POST /api/logout` ends only the CALLER's own sessions. The portal may
 * reach it in two ways only, both of which name the signed-in person and
 * nobody else: sign-out itself (lib/sign-out.ts: signOutBody) and the Security
 * page (ownLogoutBody). Ending somebody else's sessions is another route
 * (People > Sign out everywhere).
 *
 * Run from the repository root (the core gate does).
 */
const fs = require('node:fs');
const path = require('node:path');

let passed = 0;
let failed = 0;
const check = (name, ok, detail) => {
  if (ok) { passed += 1; return; }
  failed += 1;
  console.error(`FAIL ${name}${detail ? `\n     ${detail}` : ''}`);
};

const root = process.cwd();
const files = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) files.push(full);
  }
};
walk(path.join(root, 'src'));
const sources = files.map((file) => ({ file: path.relative(root, file), text: fs.readFileSync(file, 'utf8') }));

/* An address as it is written in the route table or in a call: in quotes or a
   template, optionally followed by a further path. `end` is what may follow
   the last segment, so "/api/did/list" does not match "/api/did/list-something". */
const RETIRED = [
  ['GET /api/numbers/release/:uuid', /\/api\/numbers\/release(?=['"`/$])/],
  ['POST /api/did/complete-did-process', /\/api\/did\/complete-did-process\b/],
  ['POST /api/did/create-order', /\/api\/did\/create-order\b/],
  ['GET /api/did/list', /\/api\/did\/list(?=['"`?])/],
  ['GET /api/did/owned-list', /\/api\/did\/owned-list\b/],
  ['POST /api/didw/list', /\/api\/didw\/list(?=['"`?])/],
  ['GET /api/didw/owned-list', /\/api\/didw\/owned-list\b/],
  ['POST /api/didw/order', /\/api\/didw\/order(?=['"`?])/],
];
for (const [name, pattern] of RETIRED) {
  const users = sources.filter((source) => pattern.test(source.text)).map((source) => source.file);
  check(`nothing calls ${name}`, users.length === 0, users.join(', '));
}

/* Its control: the patterns do find an address when one is written. */
{
  const planted = "URL: '/api/did/list',\n url: `/api/numbers/release/${uuid}`\n '/api/didw/order'";
  check('the patterns find what they are for', RETIRED.filter(([, pattern]) => pattern.test(planted)).length === 3);
  check('and are not fooled by a longer address', !RETIRED.some(([, pattern]) => pattern.test("'/api/did/list-deleted' '/api/didw/create-order' '/api/numbers/list' '/api/did/release-forwarding'")));
}

/* ---- POST /api/logout ------------------------------------------------------- */
{
  const api = sources.find((source) => source.file === path.join('src', 'services', 'api', 'index.tsx'));
  const wrappers = [...api.text.matchAll(/export const (\w+) = [^;]*?routes\.LOGOUT\.URL/gs)].map((match) => match[1]);
  /* The lazy match starts at the nearest `export const` before each use. */
  const named = [...api.text.matchAll(/export const (\w+) = (?:(?!export const)[\s\S])*?routes\.LOGOUT\.URL/g)].map((match) => match[1]);
  check('the logout route is wrapped twice, and only twice', JSON.stringify(named) === JSON.stringify(['logout', 'logoutThisSession']), `${named.join(', ')} (${wrappers.length})`);
  const elsewhere = sources.filter((source) => source !== api && /routes\.LOGOUT\b|['"`]\/api\/logout\b/.test(source.text) && !source.file.endsWith(path.join('api', 'routes.tsx'))).map((source) => source.file);
  check('and nothing reaches it except through them', elsewhere.length === 0, elsewhere.join(', '));

  /* `logout` - the wrapper that takes any body - is used by the Security page
     alone, and what that page sends is built by ownLogoutBody. */
  const importsLogout = sources.filter((source) => source !== api && /import\s*\{[^}]*\blogout\b[^}]*\}\s*from\s*'@\/services\/api'/.test(source.text)).map((source) => source.file);
  const security = path.join('src', 'pages', 'settings', 'security', 'index.tsx');
  check('only the Security page uses the open logout call', JSON.stringify(importsLogout) === JSON.stringify([security]), importsLogout.join(', '));
  const page = sources.find((source) => source.file === security);
  check('and it builds what it sends with ownLogoutBody', /ownLogoutBody\(/.test(page.text) && /logoutMutate\(payload\)/.test(page.text));
  check('it never takes the person from the row that was pressed', !/user_uuid:\s*item\b/.test(page.text));

  /* `logoutThisSession` is always handed to tellServerSignedOut, which builds
     the body from the signed-in user (signOutBody). */
  const direct = sources.filter((source) => source !== api && /logoutThisSession\(/.test(source.text)).map((source) => source.file);
  check('sign-out never builds its own body', direct.length === 0, direct.join(', '));
}

console.log(`retired-routes: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
