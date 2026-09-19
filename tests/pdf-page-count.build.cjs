var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/lib/pdf-page-count.ts
var pdf_page_count_exports = {};
__export(pdf_page_count_exports, {
  readPdfPageCount: () => readPdfPageCount
});
module.exports = __toCommonJS(pdf_page_count_exports);
var decode = (bytes) => new TextDecoder("latin1").decode(bytes);
var findObject = (text, objectNumber) => {
  const pattern = new RegExp(`(?:^|[^0-9])${objectNumber}\\s+\\d+\\s+obj\\b`, "g");
  let start = -1;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    start = match.index + match[0].length;
  }
  if (start < 0) return null;
  const end = text.indexOf("endobj", start);
  return text.slice(start, end < 0 ? Math.min(start + 4096, text.length) : end);
};
var referencedObject = (body, key) => {
  if (!body) return null;
  const match = body.match(new RegExp(`/${key}\\s+(\\d+)\\s+\\d+\\s+R`));
  return match ? Number(match[1]) : null;
};
var countFromCatalogue = (text) => {
  const rootMatch = [...text.matchAll(/\/Root\s+(\d+)\s+\d+\s+R/g)].pop();
  if (!rootMatch) return null;
  const catalogue = findObject(text, Number(rootMatch[1]));
  const pagesRef = referencedObject(catalogue, "Pages");
  if (pagesRef === null) return null;
  const pages = findObject(text, pagesRef);
  const count = pages?.match(/\/Count\s+(\d+)/);
  if (!count) return null;
  const value = Number(count[1]);
  return Number.isFinite(value) && value > 0 ? value : null;
};
var countFromPagesNodes = (text) => {
  let highest = 0;
  for (const node of text.matchAll(/\/Type\s*\/Pages(?![A-Za-z])/g)) {
    const window = text.slice(node.index ?? 0, (node.index ?? 0) + 4096);
    const body = window.slice(0, window.indexOf(">>") + 2 || window.length);
    const count = body.match(/\/Count\s+(\d+)/);
    if (!count) continue;
    const value = Number(count[1]);
    if (Number.isFinite(value) && value > highest) highest = value;
  }
  return highest > 0 ? highest : null;
};
var countPageObjects = (text) => {
  const matches = text.match(/\/Type\s*\/Page(?![sA-Za-z])/g);
  return matches ? matches.length : 0;
};
var inflateStreams = async (text, bytes) => {
  if (typeof DecompressionStream === "undefined") return "";
  const parts = [];
  const marker = /stream\r?\n/g;
  let match;
  while ((match = marker.exec(text)) !== null) {
    const dictionary = text.slice(Math.max(0, match.index - 512), match.index);
    if (!/\/FlateDecode/.test(dictionary)) continue;
    const start = match.index + match[0].length;
    const end = text.indexOf("endstream", start);
    if (end < 0) continue;
    let stop = end;
    while (stop > start && (bytes[stop - 1] === 10 || bytes[stop - 1] === 13)) stop -= 1;
    if (stop <= start) continue;
    try {
      const stream = new Blob([bytes.slice(start, stop)]).stream().pipeThrough(new DecompressionStream("deflate"));
      parts.push(decode(new Uint8Array(await new Response(stream).arrayBuffer())));
    } catch {
    }
  }
  return parts.join("\n");
};
var readPdfPageCount = async (file) => {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const text = decode(bytes);
    if (!text.startsWith("%PDF-")) return null;
    const declared = countFromCatalogue(text);
    if (declared !== null) return declared;
    const counted = countPageObjects(text);
    if (counted > 0) return counted;
    const inflated = await inflateStreams(text, bytes);
    if (!inflated) return null;
    return countFromPagesNodes(inflated) ?? (countPageObjects(inflated) || null);
  } catch {
    return null;
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  readPdfPageCount
});
