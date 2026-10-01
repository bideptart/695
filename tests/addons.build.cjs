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

// src/lib/addons.ts
var addons_exports = {};
__export(addons_exports, {
  ADD_ONS: () => ADD_ONS,
  GROUP_LABEL: () => GROUP_LABEL,
  GROUP_ORDER: () => GROUP_ORDER,
  PRICED_ELSEWHERE: () => PRICED_ELSEWHERE,
  STATE_LABEL: () => STATE_LABEL,
  addOnState: () => addOnState,
  addOnsInGroup: () => addOnsInGroup,
  canPurchaseHere: () => canPurchaseHere,
  countByState: () => countByState,
  estimateMonthlyCost: () => estimateMonthlyCost,
  faxLineCount: () => faxLineCount,
  faxLineCountText: () => faxLineCountText,
  findAgentPlan: () => findAgentPlan,
  includedLines: () => includedLines,
  priceLine: () => priceLine,
  priceText: () => priceText,
  pricedAddOns: () => pricedAddOns,
  userLicenceView: () => userLicenceView
});
module.exports = __toCommonJS(addons_exports);

// src/lib/product-plans.ts
var live = (label, detail) => ({
  label,
  readiness: "live",
  ...detail ? { detail } : {}
});
var building = (label, detail) => ({
  label,
  readiness: "build",
  ...detail ? { detail } : {}
});
var PRODUCTS = [
  /* THE BUSINESS LINE, and what its plans are called.
   *
   * The reference product for this ladder is Dialpad Connect, and the obvious
   * move is to copy the word — call ours Connect too. It is the wrong move,
   * for one reason that outlasts any redesign: "Connect" is a name, not a
   * description. It works for Dialpad because their four ladders are Connect,
   * Support, Sell and AI and a visitor arrives already knowing whose shop they
   * are in. Nobody searches for "connect". They search for a business phone
   * system, and the plan they find should be called one.
   *
   * So the rule this line follows, and every other line here with it:
   *
   *     plan name  =  product name + rung        "Business phone Pro"
   *     rung       =  Standard / Pro / Enterprise
   *
   * The product name is descriptive, because that is the half a stranger
   * types into a search box. The rung is the industry's own three words — the
   * same three Dialpad uses — because a rung is a position on a ladder, and
   * inventing a fresh word for "the middle one" only makes a customer work the
   * order out for themselves.
   *
   * The qualifier is not decoration. Rung words repeat across the four
   * ladders (there is an Essentials in two products and a Premium in two
   * more), so an unqualified rung on an invoice, in a support ticket or in the
   * admin plan list does not say which product it belongs to. The legacy plans
   * still sitting in this line — Ultimate, Basic, Starter, Professional — are
   * every one of them unqualified, and that is exactly why nobody can now say
   * which ladder they were meant to be a rung of.
   *
   * HOW THE RUNGS ARE SOLD, and why that is said on the Enterprise tier rather
   * than on the product. Standard and Pro are bought by the seat and started
   * from the site; Enterprise is quoted. The obvious home for that sentence is
   * the product's `note`, which is where a line every tier shares belongs — but
   * this is the one product in the file without a note, and the fallback that
   * explains a pool-priced product only ever reaches a screen through that gap
   * (see POOL_PRODUCT_NOTE in product-plans-live.ts). Filling the gap here
   * would make that fallback unreachable, so the quoted-pricing wording sits on
   * the tier it belongs to instead, as the commercial lines a quoted card leads
   * with everywhere else on this platform.
   */
  {
    id: "business-phone",
    name: "Business phone",
    summary: "The phone system itself \u2014 numbers, calls, texts, menus and meetings.",
    tiers: [
      {
        id: "phone-standard",
        name: "Standard",
        monthlyPerSeat: 20,
        minimumSeats: 1,
        who: "A small team that needs a proper phone number and a menu.",
        features: [
          live("Unlimited domestic calling"),
          live("100 text messages a month", "50 picture messages too. Extra texts are charged from your balance."),
          live("One local number for every person"),
          live("5 GB of recording storage", "About 85 hours. More at $0.50 a GB."),
          live("IVR and auto attendant", "Multi-level menus, opening hours and holidays."),
          live("Voicemail and greetings"),
          live("Call recording", "Record by hand on any call."),
          live("AI call summaries", "A written recap after the call ends."),
          live("Video meetings"),
          live("Desk phones", "Five brands set themselves up from the portal."),
          live("Company directory"),
          live("Up to 3 departments"),
          live("Call reports"),
          live("Google Contacts and Sheets"),
          building("Voicemail transcription", "Read a voicemail instead of playing it.")
        ]
      },
      {
        id: "phone-pro",
        name: "Pro",
        monthlyPerSeat: 32,
        minimumSeats: 3,
        who: "A growing business with more than one office or team.",
        builtOn: "Standard",
        recommended: true,
        features: [
          live("500 text messages a month"),
          live("Extra local and international numbers"),
          live("Number stock", "Pick a number from ready inventory and use it in seconds."),
          live("Extensions and dial by name"),
          live("Hold queues"),
          live("Up to 25 departments"),
          live("Always-on call recording"),
          live("Call quality reports", "Measured from the switch, not estimated."),
          live("CRM integrations", "HubSpot, Salesforce, Zoho, Pipedrive, Monday, EspoCRM, Odoo."),
          live("Microsoft Teams"),
          live("Zapier"),
          live("Multiple sites"),
          building("Live call transcription"),
          building("Zendesk"),
          building("Slack"),
          building("Microsoft 365")
        ]
      },
      {
        id: "phone-enterprise",
        name: "Enterprise",
        /* Quoted, not free. The plan record behind this rung carries a
           zero-cost row, and zero is the one number that must never reach the
           card: a company that reads "$0" on the enterprise tier does not ring
           sales, it signs up and then finds out. `null` is what makes the
           screen print "Talk to us" and no figure at all. */
        monthlyPerSeat: null,
        minimumSeats: 25,
        who: "A company whose identity provider, retention rules and paperwork decide how it is allowed to buy software.",
        builtOn: "Pro",
        features: [
          live("Priced on a quote, not from this list", "What a quote settles is the seat floor, the retention rules, the paperwork and who runs the onboarding \u2014 not which features the switch has. You get the same phone system Pro does, with everything below added to it."),
          live("Invoicing and a signed agreement", "Annual terms, a purchase order and a security review, rather than a card."),
          live("Single sign-on", "SAML with Okta, Entra ID or Google. We set it up with you."),
          live("Directory provisioning", "SCIM 2.0, so your provider creates, updates and deactivates people rather than an admin doing it twice. The owner role can never be provisioned."),
          live("Enforced multi-factor sign-in", "Required of everyone, with a named exception list for the few who genuinely cannot."),
          live("Sign-in restricted to your own networks", "An IP allowlist, and a record of every decision it made."),
          live("Allowed e-mail domains", "A new person has to be on a domain you own."),
          live("Trusted device sign-in", "A device that passed a code skips it for 30 days."),
          live("Idle sign-out enforced at the gateway", "Checked on every request, not a browser script somebody can switch off."),
          live("Unlimited departments and sites"),
          live("Roles, permissions and admin scope"),
          live("Priority routing"),
          live("Custom data retention", "Recordings and voicemail kept for exactly as long as your rules say, then swept."),
          live("Change log", "Every settings save, who made it, and the value before and after it."),
          live("Uptime commitment and a named manager")
        ]
      }
    ]
  },
  {
    id: "contact-centre",
    name: "Contact centre",
    summary: "For teams whose job is answering \u2014 queues, supervisors and AI on chat.",
    note: "Every contact centre seat includes a Business phone Pro seat.",
    tiers: [
      {
        id: "cc-essentials",
        name: "Essentials",
        monthlyPerSeat: 65,
        minimumSeats: 3,
        who: "A support desk that has outgrown a ring group.",
        builtOn: "Business phone Pro",
        features: [
          live("Domestic calling stays included", "Moving somebody onto a contact centre seat does not start a per-minute meter."),
          live("Automatic call distribution"),
          live("Blended agents", "The same people take queue calls between outbound campaign calls."),
          live("Skills-based queues", "Skills with star ratings, widening when nobody is free."),
          live("Queue reports and wallboards"),
          live("Monitor, whisper and barge"),
          live("Call takeover", "A supervisor can take the call over completely."),
          live("Coaching teams"),
          live("Blocked numbers", "Block a number, a whole prefix, or anonymous callers."),
          building("Call transcription")
        ]
      },
      {
        id: "cc-advanced",
        name: "Advanced",
        monthlyPerSeat: 95,
        minimumSeats: 3,
        who: "A contact centre that wants AI answering the easy questions.",
        builtOn: "Essentials",
        recommended: true,
        features: [
          live("AI chat agent", "Answers on its own and hands over with the transcript."),
          live("Chat widget builder"),
          live("AI sentiment"),
          live("In-queue callback", "Keep your place, we ring you back."),
          live("Post-call surveys"),
          live("Agent duty, breaks and wrap-up timers"),
          live("Screen capture", "The agent's screen recorded alongside the call."),
          live("Call park, pickup and call waiting")
        ]
      },
      {
        id: "cc-premium",
        name: "Premium",
        monthlyPerSeat: 125,
        minimumSeats: 5,
        who: "A centre answering on more than one channel, with rosters to run.",
        builtOn: "Advanced",
        features: [
          live("Web chat and Telegram together"),
          live("Callback scheduling"),
          live("Routing by number, hours and skill"),
          live("Coverage, adherence, rosters and time off"),
          live("Custom data retention"),
          live("Priority support")
        ]
      }
    ]
  },
  {
    id: "dialer",
    name: "Sell",
    summary: "Outbound campaigns \u2014 work a list, keep the talking time, log every outcome.",
    note: "Every dialer seat includes a Business phone Pro seat and 2,000 connected minutes, pooled across your account. Answering inbound is a Contact centre seat, not a dialer one \u2014 the two sit side by side and share the same agents. Preview, progressive and predictive are settings on a campaign rather than plans of their own: a rung decides which pacing you may switch on, and you switch it on campaign by campaign. The seat price is quoted on your volume: tell us your list size and how many agents.",
    includedMinutesPerSeat: 2e3,
    usage: [
      {
        label: "Outbound connected minutes, beyond the pool",
        rate: 0.012,
        detail: "Charged on connected time only. A ring that nobody answers costs nothing."
      },
      {
        label: "Inbound connected minutes, beyond the pool",
        rate: 8e-3
      }
    ],
    tiers: [
      {
        id: "dialer-essentials",
        name: "Essentials",
        /* Named for the dialling mode until Sep 2026. The rung is the same
           rung; a record still saying "Preview" keeps these words. */
        alsoKnownAs: ["Preview"],
        monthlyPerSeat: null,
        minimumSeats: 3,
        who: "A small team working one list at a time, where the agent reads before calling.",
        builtOn: "Business phone Pro",
        features: [
          live("2,000 connected minutes a seat", "Pooled across the account, so a quiet agent funds a busy one."),
          live("Preview campaigns", "The lead is shown first, and the agent calls it or skips it."),
          live("Preview and wrap-up timers", "How long to read, and how long to finish afterwards. Set per campaign."),
          live("Lead lists, groups and imports"),
          live("Call scripts"),
          live("Dispositions", "An outcome recorded on every call, and a report of them."),
          live("Campaign reports and call logs")
        ]
      },
      {
        id: "dialer-advanced",
        name: "Advanced",
        alsoKnownAs: ["Progressive"],
        monthlyPerSeat: null,
        minimumSeats: 3,
        who: "A sales floor that wants no dead air between calls, dialling inside the rules.",
        builtOn: "Essentials",
        recommended: true,
        features: [
          live("Progressive campaigns", "One call placed for each free agent, so nobody sits waiting."),
          live("Answering machine detection"),
          live("Calling-hour compliance", "Legal calling windows per country."),
          live("Do-not-call and blocked lists"),
          live("Attempt limits and retry rules"),
          live("Consent-only dialling", "A contact with no consent recorded is never offered to an agent."),
          building("Voicemail drop", "Leave a recorded message without waiting out the beep.")
        ]
      },
      {
        id: "dialer-premium",
        name: "Premium",
        alsoKnownAs: ["Predictive"],
        monthlyPerSeat: null,
        minimumSeats: 5,
        who: "A large floor that needs every agent talking, with a supervisor watching it happen.",
        builtOn: "Advanced",
        features: [
          live("Predictive campaigns", "Dials ahead of the floor and paces itself to the answer rate."),
          live("Abandon-rate control"),
          live("A floor predictive will not run below", "Under five agents on duty it paces one call per agent instead. Predicting an answer rate needs a crowd to predict from."),
          live("Live campaign monitor", "Who is on a call, who is waiting, and how the list is going down."),
          live("Screen capture", "The agent's screen recorded alongside the call."),
          live("Dedicated onboarding")
        ]
      }
    ]
  },
  {
    id: "ai-agent",
    name: "AI agent",
    summary: "An AI that answers calls and chats on its own, and hands over when it should.",
    note: "No seat fee for the agent itself. Every plan already carries free AI minutes and replies \u2014 charging starts only after those run out.",
    tiers: [
      {
        id: "ai-voice",
        name: "AI voice agent",
        monthlyPerSeat: 45,
        minimumSeats: 1,
        who: "Callers who should be answered the moment they ring.",
        features: [
          live("100 voice minutes included", "Then $0.25 a minute."),
          live("Answers, speaks and takes action"),
          live("Handoff to a person with the transcript"),
          live("Recording and transcript on every AI call"),
          live("Guardrails", "Rules for what the agent may and may not say or do."),
          live("Test it before you launch it")
        ]
      },
      {
        id: "ai-chat",
        name: "AI chat agent",
        monthlyPerSeat: 25,
        minimumSeats: 1,
        who: "A website that gets the same twenty questions all day.",
        recommended: true,
        features: [
          live("1,000 replies included", "Then $0.02 a reply."),
          live("Web chat and Telegram"),
          live("Answers from your own documents and FAQs"),
          live("No-code builder", "Build an agent without a developer.")
        ]
      }
    ]
  }
];
var CATALOGUE_ADD_ONS = [
  {
    id: "toll-free",
    name: "Toll-free number",
    summary: "A free-to-call number, plus $0.02 a minute for calls in.",
    price: 12,
    per: "number a month",
    available: true
  },
  {
    id: "extra-number",
    name: "Extra local number",
    summary: "Another number on the same account.",
    price: 3,
    per: "number a month",
    available: true
  },
  {
    id: "international",
    name: "Extra international minutes",
    summary: "2,000 more landline minutes across the same 20 countries your plan covers.",
    price: 20,
    per: "seat a month",
    available: true
  },
  {
    id: "storage",
    name: "Extra recording storage",
    summary: "More room for recordings beyond what the plan includes.",
    price: 0.5,
    per: "GB a month",
    available: true
  },
  {
    id: "ai-copilot",
    name: "AI copilot",
    summary: "Transcripts, summaries and sentiment on your own calls.",
    price: 10,
    per: "seat a month",
    available: true
  },
  {
    id: "screen-capture",
    name: "Screen capture",
    summary: "Record the agent's screen alongside the call.",
    price: 6,
    per: "seat a month",
    available: true
  },
  {
    id: "spam-watch",
    name: "Spam monitoring",
    summary: "Watch whether your numbers get flagged, and get them cleared.",
    price: 15,
    per: "number a month",
    available: true
  },
  {
    id: "compliance",
    name: "Messaging compliance pack",
    summary: "Brand and campaign registration so your texts get delivered.",
    price: 10,
    per: "brand a month, plus $25 to register",
    available: true
  },
  {
    id: "room-device",
    name: "Conference room device",
    summary: "A licence for a phone in a meeting room.",
    price: 8,
    per: "device a month",
    available: true
  },
  {
    id: "large-meeting",
    name: "Large meeting",
    summary: "Up to 300 people in one meeting.",
    price: 25,
    per: "host a month",
    available: true
  },
  {
    id: "fax",
    name: "Internet fax",
    summary: "Send and receive fax from the portal, on its own fax number.",
    /* Deliberately null, and not because fax is unsold. A fax line is a number,
           bought for one person, and what it costs is that number's own price -
           quoted where the number is chosen, from the number packages. This
           catalogue has no figure of its own for it (the server's row carries 0,
           meaning "not set here"), and one invented here would be budgeted
           against. `available` stays false for the same reason it always was: it
           means "can be priced and ordered from this list", and fax cannot.
    
           The sentence used to read "Not on sale until its price is set", which
           stopped being true when fax went on sale with the number. */
    price: null,
    per: "number a month",
    available: false,
    soldElsewhere: "Bought per fax number, one number for one person. Its monthly price is the number's own, shown where the number is chosen, before you pay."
  },
  {
    id: "porting",
    name: "Number porting",
    summary: "Bring an existing number across from another provider. Not built yet.",
    price: null,
    per: "number",
    available: false
  }
];

// src/lib/pricing-cards.ts
var PRODUCT_ORDER = ["BUSINESS", "SELL", "CX", "SUPPORT", "AI"];
var PRODUCT_SLUG = {
  BUSINESS: "business-phone",
  CX: "support",
  SUPPORT: "contact-centre",
  SELL: "sell",
  AI: "ai-agent"
};
var SLUG_TO_PRODUCT = (() => {
  const out = {};
  for (const p of PRODUCT_ORDER) {
    out[PRODUCT_SLUG[p]] = p;
    out[p.toLowerCase()] = p;
  }
  out["contact-center"] = "SUPPORT";
  out["sales-dialer"] = "SELL";
  out["support"] = "CX";
  out["business_phone"] = "BUSINESS";
  out["sales_dialer"] = "SELL";
  out["ai_agent"] = "AI";
  return out;
})();
var productOf = (plan) => {
  const raw = String(plan.product_line || "").trim().toUpperCase();
  return PRODUCT_ORDER.includes(raw) ? raw : "BUSINESS";
};
var billingModelOf = (plan) => {
  const raw = String(plan.billing_model || "").trim().toUpperCase();
  return raw === "POOL" || raw === "QUOTE" ? raw : "PER_SEAT";
};
var num = (v) => {
  if (v === null || v === void 0 || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};
var round2 = (n) => Math.round(n * 100) / 100;
var costFor = (plan, cycle) => (plan.cost || []).find((c) => c && c.type === cycle) || null;
var priceView = (plan, cycle) => {
  if (billingModelOf(plan) === "QUOTE") return { kind: "quote", reason: "priced on a quote" };
  const monthlyCost = costFor(plan, "MONTHLY");
  const yearlyCost = costFor(plan, "YEARLY");
  const monthlyList = num(monthlyCost?.original_price);
  const monthlyDiscounted = monthlyCost?.discount_enabled ? num(monthlyCost?.discount_price) : null;
  const monthly = monthlyDiscounted !== null && monthlyDiscounted > 0 ? monthlyDiscounted : monthlyList;
  if (monthly === null) return { kind: "quote", reason: "no monthly price on the record" };
  if (monthly < 0) return { kind: "quote", reason: "negative monthly price" };
  if (monthlyList !== null && monthlyDiscounted !== null && monthlyDiscounted > monthlyList)
    return { kind: "quote", reason: "discounted month above the list month" };
  const yearList = num(yearlyCost?.original_price);
  const yearDiscounted = yearlyCost?.discount_enabled ? num(yearlyCost?.discount_price) : null;
  const yearTotal = yearDiscounted !== null && yearDiscounted > 0 ? yearDiscounted : yearList;
  if (monthly === 0 && (yearTotal === null || yearTotal === 0)) return { kind: "free" };
  if (monthly === 0) return { kind: "quote", reason: "free month with a paid year" };
  if (yearList !== null && yearList > 0) {
    if (yearDiscounted !== null && yearDiscounted > yearList)
      return { kind: "quote", reason: "discounted year above the list year" };
    if (yearList < monthly) return { kind: "quote", reason: "a year cheaper than a month" };
  }
  if (yearTotal !== null && yearTotal > 0 && yearTotal < monthly)
    return { kind: "quote", reason: "the year charged is cheaper than a month" };
  if (cycle === "YEARLY" && yearTotal !== null && yearTotal > 0) {
    const perMonth = round2(yearTotal / 12);
    const savePct = perMonth < monthly ? Math.round((1 - perMonth / monthly) * 100) : 0;
    return {
      kind: "priced",
      cycle: "YEARLY",
      perMonth,
      perYear: yearTotal,
      listPerMonth: savePct > 0 ? monthly : null,
      savePct: savePct > 0 ? savePct : null
    };
  }
  const monthSavePct = monthlyList !== null && monthlyList > 0 && monthly < monthlyList ? Math.round((1 - monthly / monthlyList) * 100) : 0;
  return {
    kind: "priced",
    cycle: "MONTHLY",
    perMonth: monthly,
    perYear: null,
    listPerMonth: monthSavePct > 0 ? monthlyList : null,
    savePct: monthSavePct > 0 ? monthSavePct : null
  };
};

// src/lib/plan-catalogue.ts
var UNLIMITED_STORED_THRESHOLD = 999999999;
var storedAllowanceIsUnlimited = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= UNLIMITED_STORED_THRESHOLD;
};
var describeStoredAllowance = (value, unit) => {
  if (value === null || value === void 0 || value === "") return "Not available yet";
  if (storedAllowanceIsUnlimited(value)) return `Unlimited ${unit}`;
  const n = Number(value);
  return Number.isFinite(n) ? `${n.toLocaleString()} ${unit}` : "Not available yet";
};

// src/lib/billing-money.ts
var knownNumber = (value) => {
  if (value === null || value === void 0 || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
};
var roundMoney = (amount) => Math.round((amount + Number.EPSILON) * 100) / 100;

// src/lib/addons.ts
var GROUP_LABEL = {
  seat: { title: "Per user licence", blurb: "Bought for each seat, and billed under that seat." },
  number: { title: "Per number", blurb: "Bought for each number, and billed with the numbers." },
  account: { title: "For the whole account", blurb: "One per account, not tied to a seat or a number." }
};
var GROUP_ORDER = ["seat", "number", "account"];
var estimateMonthlyCost = (addOn, used) => {
  if (addOn.monthlyPrice === void 0) return null;
  const base = addOn.monthlyPrice;
  const allowance = addOn.included ?? 0;
  const rate = addOn.overageRate ?? 0;
  const consumed = Number.isFinite(used) ? Math.max(0, used) : 0;
  const overUnits = Math.max(0, consumed - allowance);
  const overage = Math.round(overUnits * rate * 100) / 100;
  return { total: Math.round((base + overage) * 100) / 100, base, overage, overUnits };
};
var fromCatalogue = (catalogueId, prose) => {
  const entry = CATALOGUE_ADD_ONS.find((candidate) => candidate.id === catalogueId);
  const available = Boolean(entry?.available);
  return {
    id: catalogueId,
    proseId: prose.id,
    name: entry?.name ?? "",
    summary: entry?.summary ?? "",
    replaces: prose.replaces,
    billing: entry ? `Charged per ${entry.per}.` : "Not available yet.",
    group: prose.group,
    source: { kind: "catalogue", id: catalogueId },
    featureKey: prose.featureKey,
    detail: prose.detail,
    available,
    soldElsewhere: entry?.soldElsewhere,
    soldAt: prose.soldAt,
    /* A price on an unbuilt add-on is a price nobody can pay. */
    monthlyPrice: available && entry && entry.price !== null ? entry.price : void 0,
    per: entry?.per
  };
};
var fromPlan = (tier, summary, allowance, prose) => ({
  /* Not catalogue-backed (`available: false`, `source.kind: 'plan'`), so this
     id never correlates with a server row and the prose one stays its identity. */
  id: prose.id,
  proseId: prose.id,
  name: tier,
  summary,
  replaces: prose.replaces,
  billing: "Bought per seat, monthly, as a licence of its own.",
  group: prose.group,
  source: { kind: "plan", tier, allowance },
  featureKey: prose.featureKey,
  detail: prose.detail,
  available: false
});
var ADD_ONS = [
  /* --- per seat --- */
  fromCatalogue("international", {
    id: "international",
    group: "seat",
    replaces: "Replaces per-minute charges for landline calls to the countries your plan already covers.",
    featureKey: "calling_rates",
    detail: [
      "Adds to the pooled international minutes your plan includes; the pool is shared across the account.",
      "Past the pool, calls carry on at the per-country rate on the destinations page rather than being blocked.",
      "Unused minutes do not carry over to the following month."
    ]
  }),
  fromCatalogue("ai-copilot", {
    id: "ai",
    group: "seat",
    replaces: "Replaces writing up calls by hand.",
    featureKey: "ai"
  }),
  fromCatalogue("screen-capture", {
    id: "screen_capture",
    group: "seat",
    replaces: "Replaces asking an agent what was on their screen when a call went wrong."
    /* No featureKey: the platform reports no flag of its own for screen capture,
       so the card says it cannot tell rather than borrowing the monitoring flag. */
  }),
  fromPlan(
    "AI voice agent",
    "An AI voice that answers and speaks to callers, sold as a licence of its own.",
    { includedField: "ai_call_free_minutes", rateField: "ai_call_rate", unit: "minutes" },
    {
      id: "ai_voice",
      group: "seat",
      replaces: "Replaces somebody having to pick up simply to find out what a caller wants.",
      /* No featureKey on purpose. This is bought separately from AI copilot and
         the platform reports no flag of its own for it. */
      detail: [
        "Past the included minutes it keeps working, and each further minute is charged at the rate shown.",
        "Every minute costs real money to run - speech recognition, the model and the voice - so the rate covers that rather than being set to look cheap."
      ]
    }
  ),
  fromPlan(
    "AI chat agent",
    "An AI that answers web chat and messaging on its own, sold as a licence of its own.",
    { includedField: "ai_message_free_reply", rateField: "ai_message_rate", unit: "replies" },
    {
      id: "ai_chat",
      group: "seat",
      replaces: "Replaces somebody answering the same twenty questions all day.",
      detail: ["Past the included replies it keeps answering, and each further reply is charged at the rate shown."]
    }
  ),
  /* --- per number --- */
  fromCatalogue("toll-free", {
    id: "toll_free",
    group: "number",
    replaces: "Replaces callers paying to reach you."
  }),
  fromCatalogue("extra-number", {
    id: "extra_number",
    group: "number",
    replaces: "Replaces sharing one number across a whole team.",
    featureKey: "virtual_numbers"
  }),
  fromCatalogue("spam-watch", {
    id: "spam_watch",
    group: "number",
    replaces: "Replaces finding out your number is flagged when nobody answers it any more."
  }),
  fromCatalogue("fax", {
    id: "fax",
    group: "number",
    replaces: "Replaces a physical fax line.",
    /* A fax line is bought for one person, so it is bought where that person
       is: their row in People. The numbers wizard stopped selling fax when it
       turned out to ask "which number" and never "for whom". */
    soldAt: {
      to: "/admin-settings/people",
      label: "Add a fax line",
      how: "Open People, then the menu on the row of the person the line is for, and choose Add a fax line."
    }
  }),
  fromCatalogue("porting", {
    id: "porting",
    group: "number",
    replaces: "Replaces telling everyone your new number."
  }),
  /* --- for the whole account --- */
  fromCatalogue("storage", {
    id: "storage",
    group: "account",
    replaces: "Replaces deleting old recordings to make room."
  }),
  fromCatalogue("compliance", {
    id: "compliance",
    group: "account",
    replaces: "Replaces texts that never arrive because the carrier filtered them."
  }),
  fromCatalogue("room-device", {
    id: "room_device",
    group: "account",
    replaces: "Replaces a personal seat sitting in a meeting room."
  }),
  fromCatalogue("large-meeting", {
    id: "large_meeting",
    group: "account",
    replaces: "Replaces a separate webinar subscription."
  })
];
var findAgentPlan = (planRows, tier) => {
  const rows = Array.isArray(planRows) ? planRows : [];
  const wanted = tier.trim().toLowerCase();
  return rows.find((row) => productOf(row) === "AI" && String(row?.tier ?? "").trim().toLowerCase() === wanted) ?? rows.find((row) => productOf(row) === "AI" && String(row?.plan_name ?? "").trim().toLowerCase() === wanted) ?? null;
};
var withPlanPrice = (addOn, plan) => {
  if (addOn.source.kind !== "plan") return addOn;
  if (!plan) return addOn;
  const { allowance } = addOn.source;
  const view = priceView(plan, "MONTHLY");
  const included = knownNumber(plan?.[allowance.includedField]);
  const rate = knownNumber(plan?.[allowance.rateField]);
  return {
    ...addOn,
    name: String(plan?.plan_name ?? "").trim() || addOn.name,
    available: true,
    monthlyPrice: view.kind === "priced" ? view.perMonth : void 0,
    per: "seat a month",
    included: included ?? void 0,
    includedUnit: allowance.unit,
    overageRate: rate ?? void 0
  };
};
var pricedAddOns = (planRows, addOns = ADD_ONS) => addOns.map(
  (addOn) => addOn.source.kind === "plan" ? withPlanPrice(addOn, findAgentPlan(planRows, addOn.source.tier)) : addOn
);
var addOnsInGroup = (addOns, group) => addOns.filter((addOn) => addOn.group === group);
var addOnState = (features, addOn) => {
  if (addOn.soldAt) return "sold-elsewhere";
  if (!addOn.available) return "unavailable";
  if (!addOn.featureKey) return "unknown";
  if (!features || typeof features !== "object") return "unknown";
  const node = features[addOn.featureKey];
  if (node === void 0 || node === null) return "not-included";
  if (typeof node === "boolean") return node ? "included" : "not-included";
  if (typeof node === "object") {
    const shown = node.IS_SHOW;
    if (shown === void 0) return "included";
    return shown ? "included" : "not-included";
  }
  return "unknown";
};
var STATE_LABEL = {
  included: "On your plan",
  "not-included": "Not on your plan",
  /* Not "Not available yet": that phrase is reserved for things nobody can buy,
     and a card wearing it for the wrong reason would tell a customer a $12
     number cannot be had. */
  unknown: "Cannot tell from your plan",
  unavailable: "Not available yet",
  "sold-elsewhere": "Bought with the number"
};
var countByState = (features, addOns = ADD_ONS) => {
  const counts = { included: 0, notIncluded: 0, unknown: 0, unavailable: 0, soldElsewhere: 0 };
  addOns.forEach((addOn) => {
    const state = addOnState(features, addOn);
    if (state === "included") counts.included += 1;
    else if (state === "not-included") counts.notIncluded += 1;
    else if (state === "unavailable") counts.unavailable += 1;
    else if (state === "sold-elsewhere") counts.soldElsewhere += 1;
    else counts.unknown += 1;
  });
  return counts;
};
var priceText = () => "Not available yet";
var PRICED_ELSEWHERE = "Priced with the number";
var priceLine = (addOn, pricePending = false) => {
  if (addOn.soldAt) return { kind: "words", text: PRICED_ELSEWHERE };
  if (!addOn.available) return { kind: "words", text: priceText() };
  const amount = Number(addOn.monthlyPrice);
  if (addOn.monthlyPrice === void 0 || !Number.isFinite(amount) || amount <= 0) {
    return {
      kind: "words",
      text: pricePending && addOn.source.kind === "plan" ? "Loading price\u2026" : priceText()
    };
  }
  return { kind: "money", amount, per: addOn.per ?? "month" };
};
var faxLineCount = (numbers) => {
  if (!Array.isArray(numbers)) return null;
  return numbers.filter((row) => {
    const flag = row?.is_fax_enabled;
    return flag === true || flag === 1 || flag === "1" || flag === "true";
  }).length;
};
var faxLineCountText = (count, loading = false) => {
  if (count === null) return loading ? "Counting\u2026" : "Could not be counted just now";
  if (count === 0) return "None yet";
  return count === 1 ? "1 fax line" : `${count} fax lines`;
};
var canPurchaseHere = () => false;
var INCLUDED_FIELDS = [
  { field: "free_calls", label: "Domestic calling", unit: "minutes", perSeat: true },
  { field: "free_sms", label: "Text messages", unit: "texts", perSeat: true },
  { field: "intl_pool_minutes", label: "International landline minutes, pooled", unit: "minutes", perSeat: true },
  { field: "ai_message_free_reply", label: "AI replies", unit: "replies", perSeat: true },
  { field: "ai_call_free_minutes", label: "AI voice minutes", unit: "minutes", perSeat: true },
  { field: "free_storage", label: "Recording storage", unit: "GB", perSeat: false }
];
var present = (value) => value !== null && value !== void 0 && value !== "";
var includedLines = (planRecord) => INCLUDED_FIELDS.filter((entry) => present(planRecord?.[entry.field])).map((entry) => ({
  label: entry.label,
  detail: `${describeStoredAllowance(planRecord[entry.field], entry.unit)} ${entry.perSeat ? "with each seat" : "on the account"}, each month.`,
  nested: true,
  amount: null
}));
var userLicenceView = (input) => {
  const record = input.planRecord ?? null;
  const detail = input.planDetail ?? {};
  const planName = String(record?.plan_name ?? detail?.plan_name ?? "").trim() || "Current plan";
  const seats = knownNumber(input.seats);
  let rate = null;
  let rateNote = null;
  if (!record) {
    rateNote = "Your plan could not be matched to a plan on the list, so the seat price is not shown.";
  } else {
    const view = priceView(record, "MONTHLY");
    if (view.kind === "priced") rate = view.perMonth;
    else if (view.kind === "free") rate = 0;
    else rateNote = "This plan is priced on a quote, so there is no list price per seat.";
  }
  const monthly = seats !== null && rate !== null ? roundMoney(seats * rate) : null;
  const billedYearly = knownNumber(detail?.plan_duration) === 12;
  const lines = [
    {
      label: seats !== null ? `${planName} \u2014 ${seats} ${seats === 1 ? "seat" : "seats"}` : planName,
      detail: rate !== null && seats !== null ? `${seats} \xD7 $${rate.toFixed(2)} a seat, a month${billedYearly ? " at list price; this account is billed yearly" : ""}.` : void 0,
      qty: seats,
      rate,
      amount: monthly
    },
    ...includedLines(record)
  ];
  return { planName, seats, rate, rateNote, monthly, billedYearly, lines };
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  ADD_ONS,
  GROUP_LABEL,
  GROUP_ORDER,
  PRICED_ELSEWHERE,
  STATE_LABEL,
  addOnState,
  addOnsInGroup,
  canPurchaseHere,
  countByState,
  estimateMonthlyCost,
  faxLineCount,
  faxLineCountText,
  findAgentPlan,
  includedLines,
  priceLine,
  priceText,
  pricedAddOns,
  userLicenceView
});
