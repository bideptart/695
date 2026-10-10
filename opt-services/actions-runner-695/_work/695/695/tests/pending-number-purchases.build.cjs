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

// src/lib/pending-number-purchases.ts
var pending_number_purchases_exports = {};
__export(pending_number_purchases_exports, {
  PROVISIONING_TIMEOUT_MS: () => PROVISIONING_TIMEOUT_MS,
  agoWords: () => agoWords,
  forgetPendingPurchase: () => forgetPendingPurchase,
  getPendingPurchase: () => getPendingPurchase,
  pendingPurchaseNotice: () => pendingPurchaseNotice,
  reconcilePendingPurchases: () => reconcilePendingPurchases,
  rememberPendingPurchase: () => rememberPendingPurchase,
  viewPendingPurchases: () => viewPendingPurchases
});
module.exports = __toCommonJS(pending_number_purchases_exports);
var STORAGE_KEY = "mcm.pendingNumberPurchases.v1";
var PROVISIONING_TIMEOUT_MS = 10 * 60 * 1e3;
var digitsOf = (value) => String(value ?? "").replace(/\D/g, "");
var readRaw = () => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter((p) => p && digitsOf(p.didNumber)) : [];
  } catch {
    return [];
  }
};
var writeRaw = (rows) => {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(rows));
  } catch {
  }
};
var rememberPendingPurchase = (purchase) => {
  const wanted = digitsOf(purchase.didNumber);
  if (!wanted) return;
  const rows = readRaw();
  const existing = rows.find((p) => digitsOf(p.didNumber) === wanted);
  const merged = {
    ...existing,
    ...purchase,
    startedAt: Math.min(
      Number(existing?.startedAt) || purchase.startedAt,
      purchase.startedAt
    ),
    assignTo: purchase.assignTo ?? existing?.assignTo ?? null,
    isFax: purchase.isFax ?? existing?.isFax
  };
  writeRaw([...rows.filter((p) => digitsOf(p.didNumber) !== wanted), merged]);
};
var getPendingPurchase = (didNumber) => {
  const wanted = digitsOf(didNumber);
  if (!wanted) return null;
  return readRaw().find((p) => digitsOf(p.didNumber) === wanted) ?? null;
};
var forgetPendingPurchase = (didNumber) => {
  const wanted = digitsOf(didNumber);
  writeRaw(readRaw().filter((p) => digitsOf(p.didNumber) !== wanted));
};
var viewPendingPurchases = (liveNumbers, now = Date.now(), timeoutMs = PROVISIONING_TIMEOUT_MS) => {
  const present = new Set(
    (liveNumbers || []).map((row) => digitsOf(row?.did_number ?? row?.number ?? row?.phone_number ?? row)).filter(Boolean)
  );
  return readRaw().filter((p) => !present.has(digitsOf(p.didNumber))).map((p) => {
    const elapsedMs = Math.max(0, now - Number(p.startedAt || 0));
    return {
      ...p,
      elapsedMs,
      status: elapsedMs > timeoutMs ? "unconfirmed" : "provisioning"
    };
  });
};
var agoWords = (elapsedMs) => {
  const minutes = Math.max(1, Math.round(Math.max(0, Number(elapsedMs) || 0) / 6e4));
  if (minutes < 120) return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hours ago`;
  return `${Math.round(hours / 24)} days ago`;
};
var pendingPurchaseNotice = (row) => {
  const kind = row.isFax ? "Fax \xB7 " : "";
  if (row.status === "unconfirmed") {
    return {
      badge: `${kind}Not confirmed`,
      text: `We could not confirm this order. It was placed ${agoWords(row.elapsedMs)} and the number is still not in your inventory. Your card may have been charged. Do not buy this number again - contact support and quote ${row.didNumber}, and they will find the order.`
    };
  }
  return {
    badge: `${kind}Setting up`,
    text: "Payment authorized. This number is being set up - it should appear in the list below on its own, usually within a minute."
  };
};
var reconcilePendingPurchases = (liveNumbers) => {
  const present = new Set(
    (liveNumbers || []).map((row) => digitsOf(row?.did_number ?? row?.number ?? row?.phone_number ?? row)).filter(Boolean)
  );
  if (!present.size) return;
  const remaining = readRaw().filter((p) => !present.has(digitsOf(p.didNumber)));
  if (remaining.length !== readRaw().length) writeRaw(remaining);
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  PROVISIONING_TIMEOUT_MS,
  agoWords,
  forgetPendingPurchase,
  getPendingPurchase,
  pendingPurchaseNotice,
  reconcilePendingPurchases,
  rememberPendingPurchase,
  viewPendingPurchases
});
