/* No console line is handed a whole API response or a whole API error.
 *
 * WHY. What the HTTP client answers with is not just the answer. A response
 * carries the request it answered - `response.config` - and that holds the
 * `Authorization: Bearer ...` header, which is the session token, and the body
 * that was posted. An error from the client carries the same. Printing either
 * one whole prints the session. Five such lines were found on SUCCESS paths on
 * 2 Oct 2026 (`console.log('makeCallQueueAvailable response:', response)` and
 * its like), after the error paths had been dealt with.
 *
 * Two things now stand between a console line and the token, and this is the
 * second:
 *
 *   1. the API clients take the token and the body out of every response and
 *      error before a caller is handed it (lib/request-error-redaction.ts), and
 *      a built bundle has no console.log/info/debug at all (vite.config.ts);
 *   2. the source itself may not hand a console line the whole object - so the
 *      first does not have to be relied on, and a line written tomorrow fails
 *      here rather than in somebody's console.
 *
 * WHAT IS LOOKED FOR. In every file under src/, every `console.<anything>(...)`
 * call. An argument is "the whole object" when it is a name by itself, or a
 * name inside an object or array literal (`{ response }`, `{ err: error }`,
 * `[res]`, `{ ...data }`). A name is "an API response or error" when, in the
 * same file, it is
 *
 *   - what an API call was awaited or assigned into:  const r = await getX(...)
 *   - the parameter of a .then/.catch/.finally callback on an API call
 *   - the first parameter of an onSuccess / onError / onSettled callback (those
 *     are handed the mutation's or query's answer, or its failure)
 *   - the variable of a `catch` whose `try` makes an API call
 *
 * and an "API call" is a call to anything imported from a services module
 * (`@/services/...`, `./axios`), or to `apiClient`, `inboxApiClient`, `axios`
 * or `fetch` themselves. Reading a FIELD is fine and is how a line should be
 * written: `error?.message`, `response?.data?.data?.message`, `response.status`.
 *
 * It reads syntax, not types: it does not follow a value through a function
 * call or out of a file. It is a net for the pattern that was found, with a
 * control that proves it catches that pattern.
 *
 * Run from the repository root (the core gate does). Needs `typescript`, which
 * the build already does.
 */
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

let passed = 0;
let failed = 0;
const check = (name, ok, detail) => {
  if (ok) { passed += 1; return; }
  failed += 1;
  console.error(`FAIL ${name}${detail ? `\n     ${detail}` : ''}`);
};

const API_MODULE = /(^|\/)services(\/|$)|(^|\/)axios$|captain-api$|fetch-all-pages$/;
const API_GLOBALS = new Set(['apiClient', 'inboxApiClient', 'agenticApiClient', 'axios', 'fetch']);
const ANSWER_CALLBACKS = new Set(['onSuccess', 'onError', 'onSettled']);
const CHAIN_CALLBACKS = new Set(['then', 'catch', 'finally']);

/** Every place in `text` where a console call is handed a whole API answer. */
const findings = (fileName, text) => {
  const kind = /\.(tsx|jsx)$/.test(fileName) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, kind);
  const found = [];

  /* The names this file imports from an API module. */
  const apiNames = new Set(API_GLOBALS);
  for (const statement of sf.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    if (!API_MODULE.test(statement.moduleSpecifier.text)) continue;
    const clause = statement.importClause;
    if (!clause) continue;
    if (clause.name) apiNames.add(clause.name.text);
    const bindings = clause.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) bindings.elements.forEach((element) => apiNames.add(element.name.text));
    if (bindings && ts.isNamespaceImport(bindings)) apiNames.add(bindings.name.text);
  }

  const calleeRoot = (expression) => {
    let node = expression;
    while (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node) || ts.isNonNullExpression(node) || ts.isParenthesizedExpression(node)) node = node.expression;
    return ts.isIdentifier(node) ? node.text : '';
  };
  const isApiCall = (node) => ts.isCallExpression(node) && apiNames.has(calleeRoot(node.expression));
  /* An expression that IS an API call, through `await` and brackets. */
  const unwrap = (node) => {
    let current = node;
    while (current && (ts.isAwaitExpression(current) || ts.isParenthesizedExpression(current) || ts.isAsExpression(current) || ts.isNonNullExpression(current))) current = current.expression;
    return current;
  };
  const containsApiCall = (node) => {
    let hit = false;
    const look = (child) => {
      if (hit) return;
      if (isApiCall(child)) { hit = true; return; }
      ts.forEachChild(child, look);
    };
    look(node);
    return hit;
  };
  /* The call at the bottom of a promise chain: getX().then(a).catch(b) -> getX(). */
  const chainStart = (call) => {
    let node = call;
    while (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && CHAIN_CALLBACKS.has(node.expression.name.text)) node = unwrap(node.expression.expression);
    return node;
  };

  /* name -> why it is an answer, per scope. A scope is a function or the file. */
  const scopes = [new Map()];
  const declare = (name, why) => scopes[scopes.length - 1].set(name, why);
  const lookup = (name) => {
    for (let i = scopes.length - 1; i >= 0; i -= 1) if (scopes[i].has(name)) return scopes[i].get(name);
    return null;
  };
  const firstParam = (fn, index = 0) => {
    const param = fn.parameters[index];
    return param && ts.isIdentifier(param.name) ? param.name.text : '';
  };

  /* A function is handed an answer when it is a chain callback on an API call
     or an onSuccess/onError/onSettled property. */
  const answerParams = (fn) => {
    const names = [];
    const parent = fn.parent;
    if (ts.isCallExpression(parent) && ts.isPropertyAccessExpression(parent.expression) && CHAIN_CALLBACKS.has(parent.expression.name.text) && parent.arguments.includes(fn)) {
      const start = chainStart(parent);
      if (start && isApiCall(start)) {
        const index = parent.expression.name.text === 'then' && parent.arguments.indexOf(fn) === 1 ? 0 : 0;
        const name = firstParam(fn, index);
        if (name) names.push([name, `.${parent.expression.name.text}() on an API call`]);
      }
    }
    if (ts.isPropertyAssignment(parent) && (ts.isIdentifier(parent.name) || ts.isStringLiteral(parent.name)) && ANSWER_CALLBACKS.has(parent.name.text)) {
      const settled = parent.name.text === 'onSettled';
      const first = firstParam(fn, 0);
      if (first) names.push([first, `${parent.name.text}'s answer`]);
      if (settled) {
        const second = firstParam(fn, 1);
        if (second) names.push([second, "onSettled's failure"]);
      }
    }
    return names;
  };

  const report = (node, name, why) => {
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    found.push({ line: line + 1, name, why, text: node.getText(sf).replace(/\s+/g, ' ').slice(0, 110), start: node.getStart(sf), end: node.getEnd() });
  };

  /* The names an argument hands over whole. */
  const wholeNames = (argument) => {
    const names = [];
    const node = unwrap(argument);
    if (!node) return names;
    if (ts.isIdentifier(node)) names.push(node.text);
    else if (ts.isObjectLiteralExpression(node)) {
      for (const property of node.properties) {
        if (ts.isShorthandPropertyAssignment(property)) names.push(property.name.text);
        else if (ts.isSpreadAssignment(property)) names.push(...wholeNames(property.expression));
        else if (ts.isPropertyAssignment(property)) names.push(...wholeNames(property.initializer));
      }
    } else if (ts.isArrayLiteralExpression(node)) {
      for (const element of node.elements) names.push(...wholeNames(ts.isSpreadElement(element) ? element.expression : element));
    }
    return names;
  };

  const visit = (node) => {
    const isFunction = ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node);
    if (isFunction) {
      scopes.push(new Map());
      /* A parameter shadows an outer name of the same spelling. */
      node.parameters.forEach((param) => { if (ts.isIdentifier(param.name)) declare(param.name.text, null); });
      if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) answerParams(node).forEach(([name, why]) => declare(name, why));
    }

    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      const value = node.initializer ? unwrap(node.initializer) : null;
      declare(node.name.text, value && isApiCall(value) ? 'the result of an API call' : null);
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(node.left)) {
      const value = unwrap(node.right);
      if (value && isApiCall(value) && lookup(node.left.text) === null) {
        /* assigned later: `let r; r = await getX()` */
        for (let i = scopes.length - 1; i >= 0; i -= 1) if (scopes[i].has(node.left.text)) { scopes[i].set(node.left.text, 'the result of an API call'); break; }
      }
    }

    if (ts.isTryStatement(node) && node.catchClause && node.catchClause.variableDeclaration && ts.isIdentifier(node.catchClause.variableDeclaration.name) && containsApiCall(node.tryBlock)) {
      visit(node.tryBlock);
      scopes.push(new Map());
      declare(node.catchClause.variableDeclaration.name.text, 'the failure of an API call in the try above');
      visit(node.catchClause.block);
      scopes.pop();
      if (node.finallyBlock) visit(node.finallyBlock);
      if (isFunction) scopes.pop();
      return;
    }
    if (ts.isCatchClause(node) && node.variableDeclaration && ts.isIdentifier(node.variableDeclaration.name)) {
      /* a catch whose try makes no API call: the name is its own, not an answer */
      scopes.push(new Map());
      declare(node.variableDeclaration.name.text, null);
      ts.forEachChild(node, visit);
      scopes.pop();
      return;
    }

    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && ts.isIdentifier(node.expression.expression) && node.expression.expression.text === 'console') {
      for (const argument of node.arguments) {
        for (const name of wholeNames(argument)) {
          const why = lookup(name);
          if (why) report(node, name, why);
        }
        /* and an API call written straight into the console call */
        const direct = unwrap(argument);
        if (direct && isApiCall(direct)) report(node, calleeRoot(direct.expression), 'an API call, printed as it is made');
      }
    }

    ts.forEachChild(node, visit);
    if (isFunction) scopes.pop();
  };
  visit(sf);
  return found;
};

/* Read by a one-off tool that rewrites what this finds; the test itself is run
   as a program. */
if (require.main !== module) { module.exports = { findings }; return; }

/* ---- its control: the pattern that was found is caught --------------------- */
{
  const planted = `
    import { makeCallQueueAvailable, getThing } from '@/services/api';
    import { apiClient } from './axios';
    export const a = async () => {
      const availabilityResponse = await makeCallQueueAvailable({ id: 1 });
      console.log('makeCallQueueAvailable response:', availabilityResponse);
    };
    export const b = () => useMutation({ mutationFn: getThing, onSuccess: (data) => { console.log(data, 'x'); }, onError: (err) => console.error({ err }) });
    export const c = () => getThing().then((res) => { console.info('got', res); }).catch((e) => console.warn(e));
    export const d = async () => { try { await apiClient({ url: '/x' }); } catch (error) { console.error('failed', error); } };
    export const e = () => mutate(payload, { onSettled: (answer, failure) => { console.debug([answer], { ...failure }); } });
    export const f = async () => { console.log(await getThing()); };
  `;
  const caught = findings('planted.ts', planted).map((finding) => finding.name).sort();
  check('the control: every shape the leak took is caught', JSON.stringify(caught) === JSON.stringify(['answer', 'availabilityResponse', 'data', 'e', 'err', 'error', 'failure', 'getThing', 'res']), caught.join(', '));

  const fine = `
    import { getThing } from '@/services/api';
    export const a = async () => {
      const response = await getThing();
      console.log('status', response.status, response?.data?.data?.message);
      try { await getThing(); } catch (error) { console.error('failed:', (error as Error)?.message, error?.response?.status); }
      try { JSON.parse('x'); } catch (error) { console.error('not JSON', error); }
      socket.emit('x', {}, (response) => { console.log('ack', response); });
      const mine = { a: 1 }; console.log(mine, [mine], { mine });
      getThing().then((res) => { const inner = (res) => console.log(res); inner(1); });
    };
  `;
  const wrongly = findings('fine.ts', fine);
  check('the control: a field of an answer, a socket ack and an error that is not from the API are left alone', wrongly.length === 0, wrongly.map((finding) => `${finding.line} ${finding.name}`).join(', '));
}

/* ---- the source ------------------------------------------------------------- */
const root = process.cwd();
const files = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(ts|tsx|js|jsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) files.push(full);
  }
};
walk(path.join(root, 'src'));

const all = [];
for (const file of files) {
  const text = fs.readFileSync(file, 'utf8');
  if (!text.includes('console.')) continue;
  for (const finding of findings(file, text)) all.push(`${path.relative(root, file)}:${finding.line}  ${finding.name} is ${finding.why}:  ${finding.text}`);
}
check(`no console line under src/ is handed a whole API response or error (${files.length} files read)`, all.length === 0, `${all.length} found\n     ${all.join('\n     ')}\n     print a field instead: error?.message, response?.data?.data?.message, response.status`);

/* ---- every way out of every API client is cleaned ---------------------------- */
/* The cleaning is only as good as its coverage. One client had none, and one
   branch of another (the "temporarily unavailable" early return) left before
   it. So: in each client file, nothing after `interceptors.response.use(` hands
   a response or an error on untouched. */
{
  const clients = [
    path.join('src', 'services', 'api', 'axios.tsx'),
    path.join('src', 'services', 'api', 'inbox-axios.tsx'),
    path.join('src', 'services', 'agentic-api', 'axios.tsx'),
  ];
  /* and there is no fourth: every file that makes a client is one of these. */
  const makers = files.filter((file) => /axios\.create\(/.test(fs.readFileSync(file, 'utf8'))).map((file) => path.relative(root, file)).sort();
  check('the API clients are the three that are checked', JSON.stringify(makers) === JSON.stringify([...clients].sort()), makers.join(', '));
  for (const client of clients) {
    const text = fs.readFileSync(path.join(root, client), 'utf8');
    const at = text.indexOf('interceptors.response.use(');
    const handler = at >= 0 ? text.slice(at) : '';
    check(`${client}: has a response handler`, at >= 0);
    const bare = handler.match(/Promise\.reject\(\s*error\s*\)/g) || [];
    check(`${client}: no failure leaves the response handler uncleaned`, bare.length === 0, `${bare.length} bare Promise.reject(error)`);
    check(`${client}: failures are cleaned`, /Promise\.reject\(redactRequestError\(error\)\)/.test(handler));
    check(`${client}: answers are cleaned`, /redactRequestRecord\(response\)/.test(handler) && !/\(response\) => response\b/.test(handler) && !/return response;/.test(handler));
  }
}

/* ---- a socket's connection error --------------------------------------------- */
/* socket.io's error object holds the request that failed, and the address of
   that request carries the session token in its query. Only its message is
   printed. */
{
  const offenders = [];
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    if (!text.includes('connect_error')) continue;
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, /\.(tsx|jsx)$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (node) => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'on' && node.arguments.length >= 2 && ts.isStringLiteral(node.arguments[0]) && /^(connect_error|error|reconnect_error)$/.test(node.arguments[0].text)) {
        const handler = node.arguments[1];
        if ((ts.isArrowFunction(handler) || ts.isFunctionExpression(handler)) && handler.parameters[0] && ts.isIdentifier(handler.parameters[0].name)) {
          const name = handler.parameters[0].name.text;
          const look = (child) => {
            if (ts.isCallExpression(child) && ts.isPropertyAccessExpression(child.expression) && ts.isIdentifier(child.expression.expression) && child.expression.expression.text === 'console') {
              if (child.arguments.some((argument) => ts.isIdentifier(argument) && argument.text === name)) {
                offenders.push(`${path.relative(root, file)}:${sf.getLineAndCharacterOfPosition(child.getStart(sf)).line + 1}`);
              }
            }
            ts.forEachChild(child, look);
          };
          look(handler.body);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  check('no socket error handler prints the error object whole', offenders.length === 0, offenders.join(', '));
}

console.log(`console-safety: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
