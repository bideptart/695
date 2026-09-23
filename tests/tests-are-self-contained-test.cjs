/* Everything a test needs is a file in THIS tree.
 *
 * Audit D-A1: a suite in the core gate read C10's module out of
 * `origin/build/c10-voicemail-levels-20260921`. Every builder's worktree shares
 * the main checkout's ref store, so it passed for all of them and died with
 * `fatal: invalid object name` the first time anyone made a single-branch
 * clone. The gate exited 1 on the release branch as shipped.
 *
 * The rule this enforces: no file under tests/, scripts/ or
 * backend-patches/<anything>/tests/ may name, at RUN TIME, another git branch,
 * another worktree, a scratchpad, or a shared checkout beside this repository.
 * A documented optional env override (MCM_API_SRC, MCM_API_NODE_MODULES,
 * TS_PATH, MCM_EXPRESS_FROM) is allowed, because an env var is not a path this
 * tree depends on; what is forbidden is the hard-coded literal.
 *
 * COMMENTS AND DOCSTRINGS ARE EXEMPT, and have to be: the audit trail has to be
 * able to say what was compared against what. So this does not grep the file.
 * It strips comments first — with a real scanner, not a regex, because `//` in
 * a URL inside a string is not a comment — and searches what is left.
 *
 * ITS OWN CONTROL: §3 plants each forbidden shape in a scratch file and
 * requires the scanner to find it, and plants the same shapes inside comments
 * and requires it NOT to. A sweep that cannot fail proves nothing.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

let passed = 0;
let failed = 0;
const ok = (label, fn) => {
  try { fn(); passed += 1; } catch (error) { failed += 1; console.error(`  FAIL ${label}: ${error.message}`); }
};

/* ---- 1. the forbidden shapes ------------------------------------------- */

const FORBIDDEN = [
  { name: 'another git branch', re: /origin\//, sample: 'x = "origin/build/some-lane";' },
  { name: 'reading another ref', re: /git\s+show/, sample: 'run("git show HEAD:file");' },
  { name: 'a session scratchpad', re: /\/tmp\/claude-/, sample: 'x = "/tmp/claude-0/scratchpad";' },
  { name: 'another agent worktree', re: /\.claude\/worktrees/, sample: 'x = "/repo/.claude/worktrees/agent-1";' },
  { name: 'a shared checkout beside this repo', re: /\/home\/ucaas\/UCAAS/, sample: 'x = "/home/ucaas/UCAAS/mcm-repos/x";' },
];

/* Lines that are allowed to carry a shape, each with the reason. A line is
   matched by exact text, so an edit to it brings it back here for a decision. */
const ALLOWED = new Map([
  ["git(['update-ref', 'refs/remotes/origin/main', head]);",
    'deploy-guard-test builds its OWN throwaway git repo and writes this ref into it; it reads no ref of this repository'],
  ["git(['update-ref', 'refs/remotes/origin/main', '0000000000000000000000000000000000000000'], repo);",
    'the same throwaway repo, set to a ref that does not resolve, which is the case under test'],
  ["assert.strictEqual(r.status, 1, 'a branch that is not origin/main must refuse');",
    'the wording of an assertion message about that throwaway repo; nothing is read'],
  ["is('10.g2 so nothing is sent, and the body is the one origin/main sends',",
    'the NAME of a check. The payload compared is a fixture in this tree'],
  ["+ 'and would fail on ~150 files origin/main already ships');",
    'the wording of a message in the naming detector; the count is a constant, nothing is read'],
  ['+ `${INHERITED_FROM_MAIN.size} files, pre-existing on origin/main`);',
    'the wording of that detector’s summary line; the list it counts is in this tree'],
]);

/* scripts/ holds the DEPLOY scripts as well as the gate. A deploy script
   comparing HEAD against origin/main is the whole point of it — that check is
   what stopped a nine-commits-behind checkout being published. Those two are
   named, so a NEW script cannot quietly join them. */
const DEPLOY_SCRIPTS = new Set(['scripts/deploy-frontend.sh', 'scripts/root-build-and-deploy.sh']);

/* This file names every shape it looks for, so it matches itself — the same
   exemption tests/reference-platform-naming-test.cjs takes, for the same
   reason. It is the only file exempt as a whole. */
const SELF = 'tests/tests-are-self-contained-test.cjs';

/* ---- 2. comment stripping, per language -------------------------------- */

/** JS/TS/CJS/MJS: walk the characters, tracking strings so `//` in a URL stays. */
function stripCLike(source) {
  let out = '';
  let i = 0;
  const n = source.length;
  /* A regex literal may contain a quote — /['"]/ — which would otherwise put
     the scanner into string mode and leave the rest of the file unstripped. */
  const regexMayStart = () => {
    for (let k = out.length - 1; k >= 0; k -= 1) {
      const ch = out[k];
      if (/\s/.test(ch)) continue;
      return '(,=:[!&|?{;+-*%~^'.includes(ch);
    }
    return true;
  };
  while (i < n) {
    const c = source[i];
    const next = source[i + 1];
    if (c === '/' && next !== '/' && next !== '*' && regexMayStart()) {
      const start = i;
      i += 1;
      let closed = false;
      let inClass = false;
      while (i < n && source[i] !== '\n') {
        if (source[i] === '\\') { i += 2; continue; }
        if (source[i] === '[') inClass = true;
        else if (source[i] === ']') inClass = false;
        else if (source[i] === '/' && !inClass) { i += 1; closed = true; break; }
        i += 1;
      }
      if (closed) { out += source.slice(start, i); continue; }
      i = start;
      out += c;
      i += 1;
      continue;
    }
    if (c === '/' && next === '/') {
      while (i < n && source[i] !== '\n') i += 1;
      continue;
    }
    if (c === '/' && next === '*') {
      i += 2;
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) { if (source[i] === '\n') out += '\n'; i += 1; }
      i += 2;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      const quote = c;
      out += c; i += 1;
      while (i < n) {
        if (source[i] === '\\') { out += source.slice(i, i + 2); i += 2; continue; }
        out += source[i];
        if (source[i] === quote) { i += 1; break; }
        i += 1;
      }
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

/** Python: `#` outside a string, and triple-quoted blocks read as docstrings. */
function stripPython(source) {
  let out = '';
  let i = 0;
  const n = source.length;
  while (i < n) {
    const three = source.slice(i, i + 3);
    if (three === '"""' || three === "'''") {
      i += 3;
      while (i < n && source.slice(i, i + 3) !== three) { if (source[i] === '\n') out += '\n'; i += 1; }
      i += 3;
      continue;
    }
    const c = source[i];
    if (c === '#') { while (i < n && source[i] !== '\n') i += 1; continue; }
    if (c === '"' || c === "'") {
      const quote = c;
      out += c; i += 1;
      while (i < n) {
        if (source[i] === '\\') { out += source.slice(i, i + 2); i += 2; continue; }
        out += source[i];
        if (source[i] === quote) { i += 1; break; }
        if (source[i] === '\n') { i += 1; break; }
        i += 1;
      }
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

/** Shell: `#` that starts a word, outside quotes. */
function stripShell(source) {
  return source.split('\n').map((line) => {
    let inS = false;
    let inD = false;
    for (let i = 0; i < line.length; i += 1) {
      const c = line[i];
      if (c === '\\') { i += 1; continue; }
      if (c === "'" && !inD) inS = !inS;
      else if (c === '"' && !inS) inD = !inD;
      else if (c === '#' && !inS && !inD && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i);
    }
    return line;
  }).join('\n');
}

const STRIPPERS = {
  '.js': stripCLike, '.cjs': stripCLike, '.mjs': stripCLike, '.ts': stripCLike, '.tsx': stripCLike,
  '.py': stripPython, '.sh': stripShell, '.bash': stripShell,
};

/* ---- 3. THE CONTROL, before the sweep ---------------------------------- */

const control = fs.mkdtempSync(path.join(os.tmpdir(), 'self-contained-control-'));
try {
  for (const shape of FORBIDDEN) {
    ok(`CONTROL: a planted "${shape.name}" in code is found`, () => {
      assert.ok(shape.re.test(stripCLike(`const ${shape.sample}\n`)), 'the scanner did not see it');
    });
  }
  ok('CONTROL: a regex literal holding a quote does not blind the rest of the file', () => {
    const src = 'const q = /[\'"]/;\n// an origin/main mention in a comment after it\nconst a = 1;\n';
    assert.ok(!/origin\//.test(stripCLike(src)), 'the scanner went blind after the regex literal');
  });
  ok('CONTROL: the same shape inside a // comment is NOT found', () => {
    assert.ok(!/origin\//.test(stripCLike('// reads origin/main here\nconst a = 1;\n')));
  });
  ok('CONTROL: the same shape inside a /* */ comment is NOT found', () => {
    assert.ok(!/\/home\/ucaas\/UCAAS/.test(stripCLike('/* see /home/ucaas/UCAAS/mcm-repos */\nconst a = 1;\n')));
  });
  ok('CONTROL: the same shape inside a # comment is NOT found', () => {
    assert.ok(!/origin\//.test(stripShell('# behind origin/main\necho hi\n')));
  });
  ok('CONTROL: the same shape inside a python docstring is NOT found', () => {
    assert.ok(!/git\s+show/.test(stripPython('"""run git show here"""\nx = 1\n')));
  });
  ok('CONTROL: a URL in a string is not mistaken for a comment', () => {
    assert.strictEqual(stripCLike('const u = "https://example.test/a";\n').trim(), 'const u = "https://example.test/a";');
  });
  /* A planted VIOLATION in a real swept directory, which the sweep below must
     report. Written, swept, removed — never committed. */
  const planted = path.join(ROOT, 'tests', '__self-contained-control.cjs');
  fs.writeFileSync(planted, 'const C10 = "origin/build/c10-voicemail-levels-20260921";\nmodule.exports = C10;\n');
  try {
    ok('CONTROL: a planted violation inside tests/ is reported by the sweep itself', () => {
      const hits = sweep();
      assert.ok(hits.some((h) => h.file.endsWith('__self-contained-control.cjs')), 'the sweep missed its own planted file');
    });
  } finally {
    fs.rmSync(planted, { force: true });
  }
} finally {
  fs.rmSync(control, { recursive: true, force: true });
}

/* ---- 4. the sweep ------------------------------------------------------ */

function targets() {
  const out = [];
  const walk = (dir, keep) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === '.git') continue;
        walk(full, keep || entry.name === 'tests');
        continue;
      }
      if (!keep) continue;
      if (STRIPPERS[path.extname(entry.name)]) out.push(path.relative(ROOT, full));
    }
  };
  walk(path.join(ROOT, 'tests'), true);
  walk(path.join(ROOT, 'scripts'), true);
  if (fs.existsSync(path.join(ROOT, 'backend-patches'))) walk(path.join(ROOT, 'backend-patches'), false);
  return out;
}

function sweep() {
  const hits = [];
  for (const rel of targets()) {
    if (DEPLOY_SCRIPTS.has(rel) || rel === SELF) continue;
    const source = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const code = STRIPPERS[path.extname(rel)](source);
    code.split('\n').forEach((line, i) => {
      if (ALLOWED.has(line.trim())) return;
      for (const shape of FORBIDDEN) {
        if (shape.re.test(line)) hits.push({ file: rel, line: i + 1, shape: shape.name, text: line.trim().slice(0, 100) });
      }
    });
  }
  return hits;
}

const swept = targets();
ok('the sweep actually reached the tree', () => {
  assert.ok(swept.length > 150, `only ${swept.length} files swept`);
  assert.ok(swept.includes('backend-patches/default-api/c6-governed-writers/tests/queue-retention.test.cjs'),
    'the file D-A1 was filed against is not in the sweep');
});

const hits = sweep();
ok('no test reads another branch, worktree, scratchpad or shared checkout at run time', () => {
  const report = hits.map((h) => `    ${h.file}:${h.line}  [${h.shape}]  ${h.text}`).join('\n');
  assert.strictEqual(hits.length, 0, `${hits.length} violation(s):\n${report}`);
});

ok('the two deploy scripts are named, so a new one cannot join them silently', () => {
  for (const rel of DEPLOY_SCRIPTS) assert.ok(fs.existsSync(path.join(ROOT, rel)), `${rel} is gone; remove it from DEPLOY_SCRIPTS`);
});

console.log(`tests are self-contained: ${passed} passed, ${failed} failed (${swept.length} files swept)`);
if (failed > 0) process.exitCode = 1;
