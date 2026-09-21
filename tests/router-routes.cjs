/* Reads the real route table out of src/router/index.tsx with the TypeScript
 * parser, so the two regression tests below check the shipped file rather than
 * a copy of it that can drift.
 *
 * Nothing here executes the router: it imports React pages, and a test that has
 * to render the whole app is a test nobody runs.
 */

const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const ts = require('typescript');

const ROOT = join(__dirname, '..');

const parse = (relPath) => {
  const text = readFileSync(join(ROOT, relPath), 'utf8');
  return {
    text,
    source: ts.createSourceFile(relPath, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX),
  };
};

const lineOf = (source, node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;

/* The value of a string property on an object literal, or undefined. */
const stringProp = (obj, name) => {
  const prop = obj.properties.find(
    (p) => ts.isPropertyAssignment(p) && p.name && p.name.getText() === name,
  );
  if (!prop || !ts.isStringLiteral(prop.initializer)) return undefined;
  return prop.initializer.text;
};

const prop = (obj, name) =>
  obj.properties.find((p) => ts.isPropertyAssignment(p) && p.name && p.name.getText() === name);

const isTrueProp = (obj, name) => {
  const found = prop(obj, name);
  return Boolean(found && found.initializer.kind === ts.SyntaxKind.TrueKeyword);
};

/* A JSX tag anywhere inside `node`, by tag name. */
const findJsxTag = (node, tagName) => {
  let hit;
  const visit = (n) => {
    if (hit) return;
    if (ts.isJsxSelfClosingElement(n) && n.tagName.getText() === tagName) hit = n;
    else if (ts.isJsxElement(n) && n.openingElement.tagName.getText() === tagName)
      hit = n.openingElement;
    else ts.forEachChild(n, visit);
  };
  visit(node);
  return hit;
};

/* True when the tag carries `guard={{ ... }}` with at least one key in it. An
   empty or absent guard is exactly the defect these tests exist for:
   ProtectedRoute returns its element unchanged when guard is undefined. */
const hasRealGuard = (tag) => {
  const attr = tag.attributes.properties.find(
    (a) => ts.isJsxAttribute(a) && a.name.getText() === 'guard',
  );
  if (!attr || !attr.initializer || !ts.isJsxExpression(attr.initializer)) return false;
  const expr = attr.initializer.expression;
  return Boolean(expr && ts.isObjectLiteralExpression(expr) && expr.properties.length > 0);
};

const joinPath = (parent, segment) => {
  if (!segment) return parent;
  if (segment.startsWith('/')) return segment;
  return parent ? `${parent}/${segment}` : segment;
};

/* Walks one route object and everything under it, recording a row per leaf. */
const walkRoute = (source, obj, parentPath, parentGuarded, out) => {
  const segment = stringProp(obj, 'path');
  const path = joinPath(parentPath, segment);

  const elementProp = prop(obj, 'element');
  let guarded = parentGuarded;
  let redirect = false;
  if (elementProp) {
    const gate = findJsxTag(elementProp.initializer, 'ProtectedRoute');
    if (gate && hasRealGuard(gate)) guarded = true;
    if (findJsxTag(elementProp.initializer, 'Navigate')) redirect = true;
  }

  const childrenProp = prop(obj, 'children');
  if (childrenProp && ts.isArrayLiteralExpression(childrenProp.initializer)) {
    for (const child of childrenProp.initializer.elements) {
      if (ts.isObjectLiteralExpression(child)) {
        walkRoute(source, child, path, guarded, out);
      } else if (ts.isSpreadElement(child)) {
        /* `...BILLING_SECTIONS.map(...)` and friends: the routes are generated,
           so the guard is read out of the generator's text instead. */
        const text = child.getText(source);
        out.push({
          path: `${path}/<generated>`,
          line: lineOf(source, child),
          guarded: guarded || /ProtectedRoute[\s\S]*guard=\{\{/.test(text),
          redirect: /<Navigate\b/.test(text),
          index: false,
        });
      }
    }
    return;
  }

  out.push({
    path: isTrueProp(obj, 'index') ? `${path} (index)` : path,
    line: lineOf(source, obj),
    guarded,
    redirect,
    index: isTrueProp(obj, 'index'),
  });
};

/* Every leaf route under /admin-settings, with the guard that reaches it. */
const adminSettingsRoutes = () => {
  const { source } = parse('src/router/index.tsx');
  let adminNode;
  const visit = (n) => {
    if (
      !adminNode &&
      ts.isObjectLiteralExpression(n) &&
      stringProp(n, 'path') === 'admin-settings'
    ) {
      adminNode = n;
      return;
    }
    ts.forEachChild(n, visit);
  };
  visit(source);
  if (!adminNode) throw new Error('admin-settings route not found in src/router/index.tsx');

  const out = [];
  walkRoute(source, adminNode, '', false, out);
  return out;
};

/* The company settings sections the router actually mounts, taken from the
   children of the CompanyLayout route. */
const routedCompanySections = () => {
  const { source } = parse('src/router/index.tsx');
  let layoutNode;
  const visit = (n) => {
    if (layoutNode) return;
    if (ts.isObjectLiteralExpression(n)) {
      const elementProp = prop(n, 'element');
      if (elementProp && findJsxTag(elementProp.initializer, 'CompanyLayout') && prop(n, 'children')) {
        layoutNode = n;
        return;
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(source);
  if (!layoutNode) throw new Error('CompanyLayout route not found in src/router/index.tsx');

  const children = prop(layoutNode, 'children').initializer;
  return children.elements
    .filter((el) => ts.isObjectLiteralExpression(el))
    .map((el) => stringProp(el, 'path'))
    .filter(Boolean);
};

/* The company settings sections the navigation offers, from COMPANY_SECTIONS. */
const menuCompanySections = () => {
  const { source } = parse('src/pages/admin-settings/company/company-sections.ts');
  let listNode;
  const visit = (n) => {
    if (
      !listNode &&
      ts.isVariableDeclaration(n) &&
      n.name.getText() === 'COMPANY_SECTIONS' &&
      n.initializer &&
      ts.isArrayLiteralExpression(n.initializer)
    ) {
      listNode = n.initializer;
      return;
    }
    ts.forEachChild(n, visit);
  };
  visit(source);
  if (!listNode) throw new Error('COMPANY_SECTIONS array not found');

  return listNode.elements
    .filter((el) => ts.isObjectLiteralExpression(el))
    .map((el) => stringProp(el, 'path'))
    .filter(Boolean);
};

module.exports = { adminSettingsRoutes, routedCompanySections, menuCompanySections };
