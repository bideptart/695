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

// src/lib/fax-licence.ts
var fax_licence_exports = {};
__export(fax_licence_exports, {
  CANNOT_BUY_TEXT: () => CANNOT_BUY_TEXT,
  DUE_TODAY_UNKNOWN: () => DUE_TODAY_UNKNOWN,
  FAX_ADDON_KEY: () => FAX_ADDON_KEY,
  NOT_ON_SALE_TEXT: () => NOT_ON_SALE_TEXT,
  NO_ALLOWANCE_SET: () => NO_ALLOWANCE_SET,
  atLimitText: () => atLimitText,
  faxAnswerOf: () => faxAnswerOf,
  faxLicenceFacts: () => faxLicenceFacts,
  faxLineStep: () => faxLineStep,
  faxRefusalOf: () => faxRefusalOf,
  isSupplierOutOfCredit: () => isSupplierOutOfCredit,
  licenceLateText: () => licenceLateText,
  licencePriceWords: () => licencePriceWords,
  licencePurchaseNotAllowed: () => licencePurchaseNotAllowed,
  licencesStillAllowed: () => licencesStillAllowed,
  lineAddedText: () => lineAddedText,
  lineNotAddedAfterPurchaseText: () => lineNotAddedAfterPurchaseText,
  lineNotAddedText: () => lineNotAddedText,
  numberNotHeldText: () => numberNotHeldText,
  readFaxLicence: () => readFaxLicence,
  setupFeeWords: () => setupFeeWords,
  supplierOutOfCreditText: () => supplierOutOfCreditText,
  waitForFaxLicence: () => waitForFaxLicence
});
module.exports = __toCommonJS(fax_licence_exports);

// src/lib/fax-line-capacity.ts
var FAX_ADDON_KEY = "fax";
var known = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
var faxCapacity = (licence) => {
  const held = known(licence?.held);
  const consumed = known(licence?.consumed);
  const spare = known(licence?.spare);
  if (held === null || spare === null) return { state: "unknown", held, consumed, spare: null };
  if (spare > 0) return { state: "spare", held, consumed, spare };
  if (held === 0) return { state: "unlicensed", held, consumed, spare: 0 };
  return { state: "none", held, consumed, spare: 0 };
};
var capacityNote = (capacity) => {
  switch (capacity.state) {
    case "unknown":
      return "Checking your fax licences\u2026";
    case "spare":
      return capacity.spare === 1 ? "1 fax licence spare. This uses it \u2014 nothing extra to buy." : `${capacity.spare} fax licences spare. This uses one \u2014 nothing extra to buy.`;
    case "none":
      return "All your fax licences are in use. Adding this line buys another.";
    case "unlicensed":
    default:
      return "Adding this line buys your first fax licence.";
  }
};
var capacitySummary = (capacity, loading = false) => {
  if (capacity.state === "unknown") return loading ? "Checking\u2026" : "Could not be read just now";
  const parts = [`${capacity.held} held`];
  if (capacity.consumed !== null) parts.push(`${capacity.consumed} in use`);
  parts.push(`${capacity.spare} spare`);
  return parts.join(" \xB7 ");
};

// src/lib/fax-licence.ts
var figure = (value) => {
  if (value === null || value === void 0 || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};
var count = (value) => {
  const parsed = figure(value);
  return parsed === null || parsed < 0 ? null : Math.floor(parsed);
};
var positiveCount = (value) => {
  const parsed = count(value);
  return parsed !== null && parsed > 0 ? parsed : null;
};
var sentence = (value) => {
  const text = String(value ?? "").trim();
  return text ? text : null;
};
var isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
var faxAnswerOf = (response, fields) => {
  const r = response;
  const candidates = [r?.data?.data?.result, r?.data?.result, r?.data?.data, r?.result, r?.data, r];
  for (const candidate of candidates) {
    if (isObject(candidate) && fields.some((field) => field in candidate)) return candidate;
  }
  return null;
};
var readFaxLicence = (response) => {
  const raw = faxAnswerOf(response, ["on_sale", "held", "spare", "can_buy"]);
  if (!raw) return null;
  const held = count(raw.held);
  const consumed = count(raw.consumed);
  const spare = count(raw.spare) ?? (held !== null && consumed !== null ? Math.max(0, held - consumed) : null);
  return {
    onSale: raw.on_sale === true,
    reason: sentence(raw.reason),
    price: figure(raw.price),
    setupFee: figure(raw.setup_fee),
    includedPages: positiveCount(raw.included_pages),
    maxPagesPerFax: positiveCount(raw.max_pages_per_fax),
    maxLines: positiveCount(raw.max_lines),
    held,
    consumed,
    spare,
    canBuy: raw.can_buy === true,
    planDays: count(raw.plan_days),
    remainingDays: count(raw.remaining_days),
    dueTodayForOne: figure(raw.due_today_for_one)
  };
};
var licencesStillAllowed = (licence) => {
  if (!licence || licence.maxLines === null || licence.held === null) return null;
  return Math.max(0, licence.maxLines - licence.held);
};
var NO_ALLOWANCE_SET = "No allowance set \u2014 every page is charged per page";
var thousands = (value) => value.toLocaleString("en-US");
var faxLicenceFacts = (licence, loading = false) => {
  const facts = [
    { label: "Fax licences", value: capacitySummary(faxCapacity(licence), loading) }
  ];
  if (!licence) return facts;
  facts.push({
    label: "Pages included",
    value: licence.includedPages !== null ? `${thousands(licence.includedPages)} a line, each month` : NO_ALLOWANCE_SET
  });
  if (licence.maxPagesPerFax !== null) {
    facts.push({ label: "Most pages in one fax", value: thousands(licence.maxPagesPerFax) });
  }
  if (licence.maxLines !== null) {
    facts.push({ label: "Most licences an account may hold", value: thousands(licence.maxLines) });
  }
  return facts;
};
var NOT_ON_SALE_TEXT = "Fax lines are not on sale on this account.";
var CANNOT_BUY_TEXT = "No fax licence is spare, and one cannot be bought from this account just now.";
var atLimitText = (maxLines) => `Every fax licence is in use, and this account already holds the most it may: ${maxLines}. Release a fax line to free a licence.`;
var faxLineStep = (licence) => {
  if (!licence) return { kind: "checking" };
  if (!licence.onSale) return { kind: "not-on-sale", reason: licence.reason ?? NOT_ON_SALE_TEXT };
  const capacity = faxCapacity(licence);
  if (capacity.state === "unknown") return { kind: "checking" };
  if (capacity.state === "spare") return { kind: "spare", note: capacityNote(capacity) };
  if (licence.maxLines !== null && (licence.held ?? 0) >= licence.maxLines) {
    return { kind: "at-limit", reason: atLimitText(licence.maxLines), maxLines: licence.maxLines };
  }
  if (!licence.canBuy) return { kind: "cannot-buy", reason: licence.reason ?? CANNOT_BUY_TEXT };
  return {
    kind: "buy",
    note: capacityNote(capacity),
    price: licence.price,
    setupFee: licence.setupFee,
    dueToday: licence.dueTodayForOne
  };
};
var waitForFaxLicence = async ({
  heldBefore,
  fetchLicence,
  intervalMs = 3e3,
  timeoutMs = 6e4,
  now = () => Date.now(),
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
}) => {
  const deadline = now() + timeoutMs;
  let last = null;
  for (; ; ) {
    try {
      const licence = readFaxLicence(await fetchLicence());
      if (licence) {
        last = licence;
        if (licence.held !== null && licence.held > heldBefore) return { outcome: "arrived", licence };
      }
    } catch {
    }
    if (now() >= deadline) return { outcome: "late", licence: last };
    await wait(intervalMs);
  }
};
var faxRefusalOf = (error) => {
  const e = error;
  return String(
    e?.response?.data?.message ?? e?.response?.data?.error?.message ?? e?.response?.data?.data?.message ?? ""
  ).trim();
};
var licencePurchaseNotAllowed = (error) => {
  if (Number(error?.response?.status) !== 403) return null;
  const said = faxRefusalOf(error) || "You do not have permission to buy a fax licence.";
  return `${/[.!?]$/.test(said) ? said : `${said}.`} Nothing was charged and no fax line was added. A fax licence has to be bought by somebody who may change what the company pays for, on Billing \u203A Add-ons. Once a licence is spare you can add this line with it.`;
};
var lineAddedText = (didNumber, personName) => personName ? `${didNumber} is now ${personName}'s fax line.` : `${didNumber} is now a fax line on this account.`;
var licenceLateText = (didNumber, paymentConfirmed) => (paymentConfirmed ? "The fax licence has been paid for, but it has not appeared on the account yet. " : "The payment for one fax licence was started and has not been confirmed yet, so the licence is not on the account. ") + `${didNumber} has not been added and no fax number was ordered. Nothing else has been charged. Once the licence shows here as spare, add the line - there will be nothing more to pay.`;
var withStop = (detail) => detail && !/[.!?]$/.test(detail) ? `${detail}.` : detail;
var lineNotAddedAfterPurchaseText = (didNumber, serverMessage, status) => {
  const detail = withStop(String(serverMessage ?? "").trim());
  if (status === 409) {
    return `The fax licence was paid for, but it is no longer spare - another line has used it. ${didNumber} was not added. Nothing else was charged.`;
  }
  return `The fax licence is paid for and is spare. ${didNumber} could not be added${detail ? `: ${detail}` : "."} Nothing else was charged. Choose another number - it uses the spare licence, with nothing more to pay.`;
};
var isSupplierOutOfCredit = (serverMessage) => /not enough credit|insufficient (credit|balance|funds)|credit available|balance is too low/i.test(
  String(serverMessage ?? "")
);
var supplierOutOfCreditText = (afterPurchase) => "Fax numbers cannot be ordered right now: our number supplier did not complete the order. This is on our side, not your account balance. " + (afterPurchase ? "Your fax licence is paid for and stays spare, so adding a line later costs nothing more. " : "Nothing was charged and your spare fax licence is untouched. ") + "Please try again later, or contact support if this keeps happening.";
var lineNotAddedText = (didNumber, serverMessage) => {
  const detail = withStop(String(serverMessage ?? "").trim());
  return `${didNumber} was not added${detail ? `: ${detail}` : "."} Nothing was charged.`;
};
var numberNotHeldText = (didNumber, serverMessage) => {
  const detail = withStop(String(serverMessage ?? "").trim());
  return `${didNumber} could not be held${detail ? `: ${detail}` : "."} Nothing was charged. Choose another number.`;
};
var licencePriceWords = (price) => price === null ? "Price not set" : price === 0 ? "No charge on your plan" : null;
var setupFeeWords = (fee) => fee === null ? "Not set" : fee === 0 ? "None" : null;
var DUE_TODAY_UNKNOWN = "Shown before you pay";
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  CANNOT_BUY_TEXT,
  DUE_TODAY_UNKNOWN,
  FAX_ADDON_KEY,
  NOT_ON_SALE_TEXT,
  NO_ALLOWANCE_SET,
  atLimitText,
  faxAnswerOf,
  faxLicenceFacts,
  faxLineStep,
  faxRefusalOf,
  isSupplierOutOfCredit,
  licenceLateText,
  licencePriceWords,
  licencePurchaseNotAllowed,
  licencesStillAllowed,
  lineAddedText,
  lineNotAddedAfterPurchaseText,
  lineNotAddedText,
  numberNotHeldText,
  readFaxLicence,
  setupFeeWords,
  supplierOutOfCreditText,
  waitForFaxLicence
});
