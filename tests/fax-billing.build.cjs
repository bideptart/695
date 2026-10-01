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

// src/lib/fax-billing.ts
var fax_billing_exports = {};
__export(fax_billing_exports, {
  ALLOWANCE_WARN_AT: () => ALLOWANCE_WARN_AT,
  NO_ALLOWANCE_TEXT: () => NO_ALLOWANCE_TEXT,
  allowanceState: () => allowanceState,
  composerAllowance: () => composerAllowance,
  faxMoney: () => faxMoney,
  faxSentAllowanceText: () => faxSentAllowanceText,
  faxUsageRows: () => faxUsageRows,
  periodLabel: () => periodLabel,
  readFaxUsage: () => readFaxUsage,
  sendAllowanceOf: () => sendAllowanceOf,
  usageAfterSend: () => usageAfterSend,
  usageLineFor: () => usageLineFor
});
module.exports = __toCommonJS(fax_billing_exports);

// src/lib/fax-licence.ts
var isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
var faxAnswerOf = (response, fields) => {
  const r = response;
  const candidates = [r?.data?.data?.result, r?.data?.result, r?.data?.data, r?.result, r?.data, r];
  for (const candidate of candidates) {
    if (isObject(candidate) && fields.some((field) => field in candidate)) return candidate;
  }
  return null;
};

// src/lib/fax-billing.ts
var ALLOWANCE_WARN_AT = 0.8;
var count = (value) => {
  if (value === null || value === void 0 || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : null;
};
var amount = (value) => {
  if (value === null || value === void 0 || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};
var allowanceOf = (value) => {
  const parsed = count(value);
  return parsed !== null && parsed > 0 ? parsed : null;
};
var digitsOf = (value) => String(value ?? "").replace(/\D/g, "");
var number = (value) => value.toLocaleString("en-US");
var pagesWord = (pages) => `${number(pages)} ${pages === 1 ? "page" : "pages"}`;
var faxMoney = (value) => {
  const parsed = amount(value);
  if (parsed === null) return null;
  const four = parsed.toFixed(4).replace(/0{1,2}$/, "");
  return `$${four}`;
};
var allowanceState = (used, includedPages, remainingFromServer) => {
  const included = allowanceOf(includedPages);
  if (included === null) return null;
  const spent = Math.min(count(used) ?? 0, included);
  const remaining = Math.min(count(remainingFromServer) ?? Math.max(0, included - spent), included);
  const fraction = spent / included;
  return {
    used: spent,
    included,
    remaining,
    fraction,
    shouldWarn: fraction >= ALLOWANCE_WARN_AT || remaining === 0,
    exhausted: remaining === 0
  };
};
var text = (value) => {
  const trimmed = String(value ?? "").trim();
  return trimmed ? trimmed : null;
};
var readFaxUsage = (response) => {
  const raw = faxAnswerOf(response, ["lines", "included_pages", "period"]);
  if (!raw) return null;
  const lines = Array.isArray(raw.lines) ? raw.lines : [];
  return {
    period: text(raw.period),
    includedPages: allowanceOf(raw.included_pages),
    lines: lines.filter((line) => digitsOf(line?.did_number)).map((line) => ({
      didNumber: String(line.did_number).trim(),
      userUuid: text(line.user_uuid),
      userName: text(line.user_name),
      used: count(line.used),
      remaining: count(line.remaining),
      faxes: count(line.faxes),
      pages: count(line.pages),
      chargedPages: count(line.charged_pages),
      cost: amount(line.cost)
    }))
  };
};
var usageLineFor = (usage, didNumber) => {
  const wanted = digitsOf(didNumber);
  if (!usage || !wanted) return null;
  return usage.lines.find((line) => digitsOf(line.didNumber) === wanted) ?? null;
};
var MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December"
];
var periodLabel = (period) => {
  const match = /^(\d{4})-(\d{2})$/.exec(String(period ?? ""));
  const month = match ? MONTHS[Number(match[2]) - 1] : void 0;
  return match && month ? `${month} ${match[1]}` : "this month";
};
var NO_ALLOWANCE_TEXT = "No allowance set \u2014 every page is charged per page.";
var sentTextOf = (line) => {
  if (line.faxes === null && line.pages === null) return null;
  const parts = [];
  if (line.faxes !== null) parts.push(`${number(line.faxes)} ${line.faxes === 1 ? "fax" : "faxes"}`);
  if (line.pages !== null) parts.push(`${pagesWord(line.pages)} sent`);
  return parts.join(" \xB7 ");
};
var beyondTextOf = (line, hasAllowance) => {
  if (line.chargedPages === null || line.chargedPages === 0) return null;
  const cost = faxMoney(line.cost) ?? "cost not available yet";
  return hasAllowance ? `${pagesWord(line.chargedPages)} beyond the allowance \xB7 ${cost}` : `${pagesWord(line.chargedPages)} charged \xB7 ${cost}`;
};
var faxUsageRows = (usage) => {
  if (!usage) return [];
  return usage.lines.map((line) => {
    const state = allowanceState(line.used, usage.includedPages, line.remaining);
    const base = {
      didNumber: line.didNumber,
      person: line.userName ?? "Nobody",
      assigned: Boolean(line.userName || line.userUuid),
      sentText: sentTextOf(line),
      beyondText: beyondTextOf(line, state !== null)
    };
    if (!state) {
      return { ...base, usedText: NO_ALLOWANCE_TEXT, barPercent: null, tone: "none", warning: null };
    }
    const warning = state.exhausted ? "All included pages are used. Further pages this month are charged per page." : state.shouldWarn ? `${pagesWord(state.remaining)} left this month before pages are charged.` : null;
    return {
      ...base,
      usedText: `${number(state.used)} of ${number(state.included)} included pages used`,
      barPercent: Math.min(100, Math.round(state.fraction * 100)),
      tone: state.exhausted ? "full" : state.shouldWarn ? "warn" : "ok",
      warning
    };
  });
};
var composerAllowance = ({
  usage,
  didNumber,
  pages,
  maxPagesPerFax
}) => {
  const sending = typeof pages === "number" && pages > 0 ? Math.floor(pages) : null;
  const limit = typeof maxPagesPerFax === "number" && maxPagesPerFax > 0 ? Math.floor(maxPagesPerFax) : null;
  const refusal = sending !== null && limit !== null && sending > limit ? `This PDF has ${pagesWord(sending)}. One fax can carry at most ${pagesWord(limit)}, so this one cannot be sent. Split it and send it in parts.` : null;
  const line = usageLineFor(usage, didNumber);
  if (!usage || !line) return { lineText: null, faxText: null, refusal };
  const state = allowanceState(line.used, usage.includedPages, line.remaining);
  if (!state) {
    return {
      lineText: "No page allowance is set for this line \u2014 every page is charged per page.",
      faxText: sending !== null && !refusal ? `All ${pagesWord(sending)} of this fax are charged per page.` : null,
      refusal
    };
  }
  const lineText = state.exhausted ? `No included pages left this month on this line (${number(state.included)} a month) \u2014 pages are charged per page.` : `${number(state.remaining)} of ${number(state.included)} included pages left this month on this line.`;
  let faxText = null;
  if (sending !== null && !refusal) {
    const beyond = Math.max(0, sending - state.remaining);
    if (beyond === 0) faxText = "This fax is inside the allowance \u2014 nothing extra to pay.";
    else if (beyond === sending) faxText = `All ${pagesWord(sending)} of this fax are beyond the allowance, charged per page.`;
    else faxText = `${number(beyond)} of its ${pagesWord(sending)} ${beyond === 1 ? "is" : "are"} beyond the allowance, charged per page.`;
  }
  return { lineText, faxText, refusal };
};
var sendAllowanceOf = (response) => {
  const details = response?.data?.data?.fax_details ?? response?.data?.fax_details;
  if (!details || typeof details !== "object") return null;
  const read = {
    includedPagesUsed: count(details.included_pages_used),
    chargedPages: count(details.charged_pages),
    allowanceRemaining: count(details.allowance_remaining)
  };
  return read.includedPagesUsed === null && read.chargedPages === null && read.allowanceRemaining === null ? null : read;
};
var faxSentAllowanceText = (sent) => {
  if (!sent) return null;
  const used = sent.includedPagesUsed ?? 0;
  const charged = sent.chargedPages ?? 0;
  if (used === 0 && charged === 0) return null;
  const parts = [];
  if (used > 0 && charged > 0) {
    parts.push(`${pagesWord(used)} came from the allowance and ${pagesWord(charged)} ${charged === 1 ? "was" : "were"} charged per page.`);
  } else if (used > 0) {
    parts.push(`${pagesWord(used)} came from the allowance \u2014 nothing was charged.`);
  } else {
    parts.push(`${pagesWord(charged)} ${charged === 1 ? "was" : "were"} charged per page.`);
  }
  if (sent.allowanceRemaining !== null) {
    parts.push(
      sent.allowanceRemaining === 0 ? "No included pages are left on this line this month." : `${pagesWord(sent.allowanceRemaining)} left on this line this month.`
    );
  }
  return `Fax sent. ${parts.join(" ")}`;
};
var usageAfterSend = (usage, didNumber, sent) => {
  if (!usage) return null;
  if (!sent) return usage;
  const wanted = digitsOf(didNumber);
  return {
    ...usage,
    lines: usage.lines.map((line) => {
      if (digitsOf(line.didNumber) !== wanted) return line;
      return {
        ...line,
        used: sent.includedPagesUsed !== null ? (line.used ?? 0) + sent.includedPagesUsed : line.used,
        remaining: sent.allowanceRemaining !== null ? sent.allowanceRemaining : line.remaining,
        chargedPages: sent.chargedPages !== null ? (line.chargedPages ?? 0) + sent.chargedPages : line.chargedPages
      };
    })
  };
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  ALLOWANCE_WARN_AT,
  NO_ALLOWANCE_TEXT,
  allowanceState,
  composerAllowance,
  faxMoney,
  faxSentAllowanceText,
  faxUsageRows,
  periodLabel,
  readFaxUsage,
  sendAllowanceOf,
  usageAfterSend,
  usageLineFor
});
