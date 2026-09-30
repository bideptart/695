/* Just enough browser for the three editors to load and render under node.
   Its own file rather than an edit to tests/browser-globals-stub.js, which
   other lanes inject.

   HTMLElement matters: @emotion/react (under react-select, which every
   destination picker on these screens uses) creates its style cache only when
   it can see one, and hands components a null cache when it cannot. */
const style = () => {
  const values = {};
  return {
    getPropertyValue: (name) => values[name] || '',
    setProperty: (name, value) => {
      values[name] = value;
    },
    removeProperty: (name) => {
      delete values[name];
    },
  };
};

const element = (tag) => ({
  tagName: String(tag || 'div').toUpperCase(),
  nodeType: 1,
  style: style(),
  sheet: { cssRules: [], insertRule() {} },
  classList: { add() {}, remove() {}, contains: () => false, toggle() {} },
  attributes: {},
  childNodes: [],
  setAttribute(name, value) {
    this.attributes[name] = value;
  },
  getAttribute(name) {
    return this.attributes[name] ?? null;
  },
  removeAttribute(name) {
    delete this.attributes[name];
  },
  appendChild(child) {
    this.childNodes.push(child);
    return child;
  },
  insertBefore(child) {
    this.childNodes.push(child);
    return child;
  },
  removeChild(child) {
    return child;
  },
  addEventListener() {},
  removeEventListener() {},
  contains: () => false,
});

globalThis.HTMLElement = class HTMLElement {};
globalThis.Node = class Node {};
globalThis.Audio = class Audio {};
globalThis.window = globalThis;
globalThis.document = {
  documentElement: element('html'),
  head: element('head'),
  body: element('body'),
  createElement: element,
  createTextNode: () => ({ nodeType: 3 }),
  querySelector: () => null,
  querySelectorAll: () => [],
  getElementById: () => null,
  getElementsByTagName: () => [],
  addEventListener() {},
  removeEventListener() {},
};
globalThis.navigator = { userAgent: 'node', clipboard: { writeText: async () => {} } };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
globalThis.sessionStorage = globalThis.localStorage;
globalThis.location = {
  origin: 'http://localhost',
  href: 'http://localhost/',
  hostname: 'localhost',
  pathname: '/',
  search: '',
};
globalThis.matchMedia = () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
});
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.IntersectionObserver = globalThis.ResizeObserver;
globalThis.scrollTo = () => {};
