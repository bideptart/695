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

// src/lib/product-plans.ts
var product_plans_exports = {};
__export(product_plans_exports, {
  ANNUAL_DISCOUNT: () => ANNUAL_DISCOUNT,
  CATALOGUE_ADD_ONS: () => CATALOGUE_ADD_ONS,
  PRODUCTS: () => PRODUCTS,
  annualPerSeat: () => annualPerSeat,
  productById: () => productById
});
module.exports = __toCommonJS(product_plans_exports);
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
var ANNUAL_DISCOUNT = 0.15;
var annualPerSeat = (monthly) => monthly === null ? null : Math.round(monthly * 12 * (1 - ANNUAL_DISCOUNT));
var PRODUCTS = [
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
        monthlyPerSeat: null,
        minimumSeats: 25,
        who: "A company with its own identity provider and retention rules.",
        builtOn: "Pro",
        features: [
          live("Single sign-on", "SAML with Okta, Azure or Google. We set it up with you."),
          live("Unlimited departments and sites"),
          live("Roles, permissions and admin scope"),
          live("Priority routing"),
          live("Custom data retention"),
          live("Trusted device sign-in", "A device that passed a code skips it for 30 days."),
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
    name: "Sales dialer",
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
var productById = (id) => PRODUCTS.find((product) => product.id === id);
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
    summary: "Send and receive fax from the portal. Not built yet.",
    price: null,
    per: "seat a month",
    available: false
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
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  ANNUAL_DISCOUNT,
  CATALOGUE_ADD_ONS,
  PRODUCTS,
  annualPerSeat,
  productById
});
