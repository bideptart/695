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

// src/lib/product-plans-live.ts
var product_plans_live_exports = {};
__export(product_plans_live_exports, {
  annualSavingPct: () => annualSavingPct,
  productsFromPlans: () => productsFromPlans,
  tierAnnual: () => tierAnnual
});
module.exports = __toCommonJS(product_plans_live_exports);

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

// src/lib/pricing-cards.ts
var PRODUCT_ORDER = ["BUSINESS", "SELL", "CX", "SUPPORT", "AI"];
var PRODUCT_NAME = {
  BUSINESS: "Business phone",
  CX: "Support",
  SUPPORT: "Contact centre",
  SELL: "Sell",
  AI: "AI agents"
};
var PRODUCT_BLURB = {
  BUSINESS: "Calls, texts and meetings for the whole company, on any device.",
  CX: "A contact centre with real-time AI, for a team whose job is answering customers.",
  SUPPORT: "Queues, routing and live coaching for a team that answers customers.",
  SELL: "Work an outbound list, keep the talking time, and log every outcome.",
  /* Chat only, on purpose. The voice half of this product has not carried a
     call since 26 August and the switch it needs has no credentials on the
     host, so "answers calls" is a sentence we cannot stand behind today. The
     moment the voice runtime is provably back, the missing clause goes back
     in here and the `ai.VOICE` row in the comparison is flipped on in the
     record - one word here, one flag there, no new mechanism. */
  AI: "An agent that answers your web chat on its own, from your own documents, and hands over to a person when it should."
};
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
var shownOnPricing = (plan) => plan.show_on_pricing === void 0 || plan.show_on_pricing === null || Number(plan.show_on_pricing) === 1 || plan.show_on_pricing === true;
var adminBullets = (plan) => Array.isArray(plan.pricing_bullets) ? plan.pricing_bullets.map((b) => String(b || "").trim()).filter(Boolean).slice(0, 8) : [];
var UNLIMITED_THRESHOLD = 999999;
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
var money = (n) => Number.isInteger(n) ? `$${n.toLocaleString("en-US")}` : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
var tierLabel = (plan) => {
  const t = String(plan.tier || "").trim();
  return t || null;
};
var poolSize = (plan) => {
  if (billingModelOf(plan) !== "POOL") return null;
  const n = num(plan.pool_size);
  return n !== null && n > 0 ? n : null;
};
var poolLine = (plan) => {
  const n = poolSize(plan);
  return n === null ? null : `${n.toLocaleString("en-US")} conversation${n === 1 ? "" : "s"} a month`;
};
var minSeats = (plan) => {
  if (billingModelOf(plan) !== "PER_SEAT") return 1;
  const n = num(plan.min_seats);
  return n !== null && n > 1 ? Math.floor(n) : 1;
};
var countryList = (plan) => {
  const names = (plan.call_countries || []).map((c) => c.country_name || c.country_code_iso2 || "").filter(Boolean);
  if (!names.length) return "your country";
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.length} countries`;
};
var QUOTE_BULLETS = {
  BUSINESS: [
    "Everything in the plans beside it, without the seat ceiling",
    "Volume pricing, invoicing and a signed agreement",
    "A named contact for onboarding and support"
  ],
  /* The AI lines, and what each one is standing on:
       documents/FAQs/website - src/pages/admin-settings/captain/documents.tsx
         and faqs.tsx, both against the live captain-api, plus the site crawl
         at /api/ai/chat-agent/site-crawl;
       your own apps - the connector catalogue, answered live and unauthenticated
         at /captain-api/api/captain/composio/categories, wired in actions.tsx,
         tool-wizard.tsx and toolkit-detail.tsx. "each with your own account"
         rather than "works with hundreds of apps", because every one of them
         still needs its own connection before it does anything;
       minutes and replies - ai_call_free_minutes / ai_call_rate and
         ai_message_free_reply / ai_message_rate, which the server draws down
         and then charges against the wallet, refusing with 402 when it cannot.
     Deliberately absent: answering calls, Telegram, recording and transcripts,
     and the word "credits". Each of those is either a runtime we cannot prove
     is up or a meter we do not have. */
  AI: [
    "An agent set up on your own documents, FAQs and website",
    "Connected to your own business apps, each with your own account",
    "Included minutes and replies agreed up front, then metered at your contract rate",
    "Volume pricing, invoicing and a named contact for setup"
  ]
};
var bullets = (plan) => {
  const own = adminBullets(plan);
  if (own.length) return own;
  const model = billingModelOf(plan);
  if (model === "QUOTE") return QUOTE_BULLETS[productOf(plan)] || QUOTE_BULLETS.BUSINESS;
  const out = [];
  const view = priceView(plan, "MONTHLY");
  const pool = poolLine(plan);
  if (pool) out.push(`${pool.charAt(0).toUpperCase()}${pool.slice(1)}, shared across the company`);
  const minutes = num(plan.free_calls) ?? 0;
  const texts = num(plan.free_sms) ?? 0;
  const numbers = num(plan.did_count) ?? 0;
  const storage = num(plan.free_storage) ?? 0;
  const credit = num(plan.credits) ?? 0;
  const where = countryList(plan);
  const perUser = model === "PER_SEAT" ? ", per user" : "";
  if (view.kind === "free") {
    out.push("No monthly fee, no seat charge");
    out.push(`Pay per number and per minute in ${where}`);
  } else if (minutes >= UNLIMITED_THRESHOLD) {
    out.push(`Unlimited calling in ${where}${perUser}`);
  } else if (minutes > 0) {
    out.push(`${minutes.toLocaleString("en-US")} calling minutes a month in ${where}${perUser}`);
  }
  if (texts >= UNLIMITED_THRESHOLD) out.push("Unlimited texts");
  else if (texts > 0) out.push(`${texts.toLocaleString("en-US")} texts a month${perUser}`);
  if (numbers > 0) out.push(`${numbers} phone number${numbers === 1 ? "" : "s"} included`);
  const types = (plan.did_number_type || []).map((t) => String(t).toLowerCase());
  if (types.length) out.push(`${types.map((t) => t === "toll free" ? "toll-free" : t).join(", ")} numbers`.replace(/^./, (c) => c.toUpperCase()));
  if (storage > 0) out.push(`${storage.toLocaleString("en-US")} GB recording storage`);
  if (credit > 0) out.push(`${money(credit)} calling credit to start`);
  if (view.kind !== "free") out.push("Auto attendant, call routing, voicemail and texting");
  return out;
};
var orderPlans = (plans) => {
  const pos = (p) => {
    const n = Number(p.sort_order);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const rung = (p) => {
    const n = Number(p.tier_rank);
    return Number.isFinite(n) ? n : 0;
  };
  const key = (p) => {
    const v = priceView(p, "MONTHLY");
    if (v.kind === "free") return 0;
    if (v.kind === "priced") return v.perMonth;
    return Number.POSITIVE_INFINITY;
  };
  return plans.filter(shownOnPricing).sort((a, b) => {
    const la = PRODUCT_ORDER.indexOf(productOf(a));
    const lb = PRODUCT_ORDER.indexOf(productOf(b));
    if (la !== lb) return la - lb;
    const ra = rung(a);
    const rb = rung(b);
    if (ra !== rb) return ra - rb;
    const pa = pos(a);
    const pb = pos(b);
    if (pa !== pb) {
      if (pa === 0) return 1;
      if (pb === 0) return -1;
      return pa - pb;
    }
    return key(a) - key(b);
  });
};
var plansForProduct = (plans, product) => orderPlans(plans).filter((p) => productOf(p) === product);

// src/lib/product-plans-live.ts
var asPlans = (rows) => (Array.isArray(rows) ? rows : []).filter(
  (row) => !!row && typeof row === "object" && typeof row.uuid === "string" && !!row.uuid
);
var monthlyOf = (plan) => {
  const view = priceView(plan, "MONTHLY");
  if (view.kind === "free") return 0;
  return view.kind === "priced" ? view.perMonth : null;
};
var annualOf = (plan) => {
  const view = priceView(plan, "YEARLY");
  if (view.kind !== "priced") return null;
  return view.cycle === "YEARLY" && view.perYear !== null && view.perYear > 0 ? view.perYear : null;
};
var minimumSeatsOf = (plan) => {
  if (billingModelOf(plan) !== "QUOTE") return minSeats(plan);
  const n = Number(plan.min_seats);
  return Number.isFinite(n) && n > 1 ? Math.floor(n) : 1;
};
var flaggedPopular = (plan) => Number(plan.is_popular) === 1 || plan.is_popular === true;
var EDITORIAL_FOR_LINE = {
  BUSINESS: "business-phone",
  /* No editorial catalogue entry of its own yet: the Support ladder's prose
     comes from the plan records, which is where its bullets are written. */
  CX: "contact-centre",
  SUPPORT: "contact-centre",
  SELL: "dialer",
  AI: "ai-agent"
};
var editorialProduct = (line) => PRODUCTS.find((p) => p.id === EDITORIAL_FOR_LINE[line]);
var lower = (s) => String(s || "").trim().toLowerCase();
var proseFor = (line, plan, used, claimed) => {
  const product = editorialProduct(line);
  if (!product) return null;
  const prefix = lower(PRODUCT_NAME[line]);
  const planName = lower(plan.plan_name);
  const candidates = [
    lower(tierLabel(plan)),
    planName,
    planName.startsWith(`${prefix} `) ? planName.slice(prefix.length + 1) : ""
  ].filter(Boolean);
  if (!candidates.length) return null;
  const free = (t) => !used.has(t.id);
  for (const name of candidates) {
    const hit = product.tiers.find((t) => free(t) && lower(t.name) === name);
    if (hit) return hit;
  }
  for (const name of candidates) {
    const hit = product.tiers.find(
      (t) => free(t) && !claimed.has(lower(t.name)) && (t.alsoKnownAs || []).some((old) => lower(old) === name)
    );
    if (hit) return hit;
  }
  return null;
};
var featuresFromRecord = (plan) => bullets(plan).map((label) => ({ label, readiness: "live" }));
var POOL_PRODUCT_NOTE = "Each plan here is a pool of conversations for the whole company, not a seat somebody sits in. The size is how many conversations are included each month.";
var productsFromPlans = (rows) => {
  const plans = asPlans(rows);
  const out = [];
  for (const line of PRODUCT_ORDER) {
    const forLine = plansForProduct(plans, line);
    if (!forLine.length) continue;
    const editorial = editorialProduct(line);
    const used = /* @__PURE__ */ new Set();
    const claimed = new Set(
      forLine.map((p) => lower(tierLabel(p)) || lower(p.plan_name)).filter(Boolean)
    );
    const tiers = [];
    for (const plan of forLine) {
      const prose = proseFor(line, plan, used, claimed);
      if (prose) used.add(prose.id);
      const name = tierLabel(plan) || String(plan.plan_name || "").trim();
      const pool = poolSize(plan);
      const description = String(plan.description || "").trim();
      let builtOn;
      if (prose?.builtOn) {
        const withinProduct = (editorial?.tiers || []).some(
          (t) => lower(t.name) === lower(prose.builtOn)
        );
        builtOn = withinProduct ? tiers.length ? tiers[tiers.length - 1].name : void 0 : prose.builtOn;
      }
      tiers.push({
        id: plan.uuid,
        name,
        monthlyPerSeat: monthlyOf(plan),
        annualPrice: annualOf(plan),
        minimumSeats: minimumSeatsOf(plan),
        who: prose?.who || description || poolLine(plan) || "",
        ...builtOn ? { builtOn } : {},
        features: prose ? prose.features : featuresFromRecord(plan),
        ...pool ? { poolSize: pool } : {},
        ...flaggedPopular(plan) ? { recommended: true } : {}
      });
    }
    const everyTierIsAPool = tiers.length > 0 && tiers.every((t) => !!t.poolSize);
    out.push({
      id: PRODUCT_SLUG[line],
      name: PRODUCT_NAME[line],
      summary: editorial?.summary || PRODUCT_BLURB[line],
      ...editorial?.note ? { note: editorial.note } : everyTierIsAPool ? { note: POOL_PRODUCT_NOTE } : {},
      ...editorial?.usage ? { usage: editorial.usage } : {},
      ...editorial?.includedMinutesPerSeat ? { includedMinutesPerSeat: editorial.includedMinutesPerSeat } : {},
      tiers
    });
  }
  return out;
};
var annualSavingPct = (product) => {
  let best = 0;
  for (const tier of product?.tiers || []) {
    const monthly = tier.monthlyPerSeat;
    const year = tier.annualPrice;
    if (monthly === null || monthly <= 0) continue;
    if (year === null || year === void 0 || year <= 0) continue;
    const perMonth = year / 12;
    if (perMonth >= monthly) continue;
    const pct = Math.round((1 - perMonth / monthly) * 100);
    if (pct > best) best = pct;
  }
  return best;
};
var tierAnnual = (tier, flatDiscount) => tier.annualPrice === void 0 ? flatDiscount(tier.monthlyPerSeat) : tier.annualPrice;
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  annualSavingPct,
  productsFromPlans,
  tierAnnual
});
