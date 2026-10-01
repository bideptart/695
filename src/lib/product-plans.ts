/* The four products a customer can buy, and what is in each tier.
 *
 * This is the shop window, not the billing record. `plan-catalogue.ts` holds
 * the four legacy single-product plans that Change plan and the plan
 * comparison read against a live `Plan` row; nothing here replaces those, and
 * nothing here is charged from. A price on this page is what we ASK; a price
 * on a bill is what the server WORKED OUT. Keeping them in separate files is
 * what stops a marketing edit from quietly changing somebody's invoice.
 *
 * Three rules this list follows, and the reason for each:
 *
 * 1. **A feature is `live` or it is `build`.** A tier may advertise a feature
 *    that developers are still landing, but it has to say so on the line. The
 *    alternative — listing it plainly and hoping it arrives — is how a sales
 *    team promises something the switch cannot do. Anything that is neither
 *    live nor being built is simply absent from this file; there is no third
 *    state, on purpose.
 *
 * 2. **`monthlyPerSeat: null` means we quote it, not that it is free.** Every
 *    rung of the sales dialer is quoted on volume — list size and how many
 *    agents — so this file carries no figure for any of them. The page prints
 *    "Talk to us" and shows no number rather than inventing one.
 *
 * 3. **Tiers inherit upwards and say so.** Each tier lists only what it adds,
 *    and names the tier beneath it. Repeating thirty lines on every card is
 *    how a comparison table stops being readable.
 */

export type FeatureReadiness = 'live' | 'build';

export interface PlanFeature {
  label: string;
  readiness: FeatureReadiness;
  /* Shown under the line where a feature needs a caveat — a limit, or the part
     of it that works. Better here than in a footnote nobody reads. */
  detail?: string;
}

export interface ProductTier {
  id: string;
  name: string;
  /* Per seat per month, billed monthly. `null` where the edition is quoted.
     On a conversation pool (see `poolSize`) this is the price of the whole
     pool, not of a seat. */
  monthlyPerSeat: number | null;
  /* What a year costs, when the figure comes from the plan record rather than
     from the flat discount below: per seat for a per-seat tier, for the whole
     pool otherwise. `null` means the record carries no yearly price at all;
     absent means this tier was not built from a record, and only then is the
     flat `ANNUAL_DISCOUNT` the right answer. Set by `product-plans-live.ts`. */
  annualPrice?: number | null;
  /* Conversations a month, where the tier is sold as a pool for the whole
     company instead of by the seat. Present only on a pool, so the card can
     say what it includes rather than pricing it "per seat", which a pool is
     not. `minimumSeats` means nothing on one of these. */
  poolSize?: number;
  minimumSeats: number;
  /* One sentence: who this tier is for. Not a feature summary. */
  who: string;
  /* The tier immediately beneath this one, whose features this one also has. */
  builtOn?: string;
  /* Names this rung used to go by, so a plan record still carrying an old one
     finds the prose written about it instead of falling back to its own
     record. A rename here and a rename in the database do not land on the same
     day; without this the cards go blank in the gap between them. Retired
     names only — never a second live name for the same rung, which would let
     two records claim one piece of prose. */
  alsoKnownAs?: string[];
  features: PlanFeature[];
  /* Marks the tier a customer most often wants, for the page to highlight. */
  recommended?: boolean;
}

/* A per-minute charge that sits on top of the seat fee.
 *
 * Only the dialer has these, and only because a dialer genuinely consumes
 * minutes at a rate no seat fee can absorb: twenty agents on a progressive
 * campaign burn six figures of minutes a month. Pretending that is free would
 * mean pricing the seat for the worst case and overcharging everybody else.
 *
 * Everywhere ELSE on this platform, domestic calling is included in the seat
 * and stays included — moving somebody onto a contact centre seat does not
 * start a meter. That is worth stating out loud, because the industry norm is
 * the opposite. */
export interface UsageRate {
  label: string;
  /* Dollars per minute. */
  rate: number;
  detail?: string;
}

export interface Product {
  id: string;
  name: string;
  /* What this product is, in the words a customer would use. */
  summary: string;
  /* Said on the product, not per tier, where every tier shares it. */
  note?: string;
  /* Per-minute charges on top of the seat, where the product has any. */
  usage?: UsageRate[];
  /* Connected minutes every seat brings, pooled across the account. */
  includedMinutesPerSeat?: number;
  tiers: ProductTier[];
}

const live = (label: string, detail?: string): PlanFeature => ({
  label,
  readiness: 'live',
  ...(detail ? { detail } : {}),
});

const building = (label: string, detail?: string): PlanFeature => ({
  label,
  readiness: 'build',
  ...(detail ? { detail } : {}),
});

/* Annual is a flat discount rather than a second price per tier: one number to
   change, and no way for the two to drift apart.

   This is the figure for THIS file only. The screen builds its cards from the
   plan records (`product-plans-live.ts`), and each record carries its own real
   discounted yearly row; the screen prints that and works the saving out from
   it. The flat percentage below is used only when the records cannot be
   reached and the screen falls back to the static catalogue — where a flat
   percentage is exactly what this file always meant. */
export const ANNUAL_DISCOUNT = 0.15;

export const annualPerSeat = (monthly: number | null): number | null =>
  monthly === null ? null : Math.round(monthly * 12 * (1 - ANNUAL_DISCOUNT));

export const PRODUCTS: Product[] = [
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
    id: 'business-phone',
    name: 'Business phone',
    summary: 'The phone system itself — numbers, calls, texts, menus and meetings.',
    tiers: [
      {
        id: 'phone-standard',
        name: 'Standard',
        monthlyPerSeat: 20,
        minimumSeats: 1,
        who: 'A small team that needs a proper phone number and a menu.',
        features: [
          live('Unlimited domestic calling'),
          live('100 text messages a month', '50 picture messages too. Extra texts are charged from your balance.'),
          live('One local number for every person'),
          live('5 GB of recording storage', 'About 85 hours. More at $0.50 a GB.'),
          live('IVR and auto attendant', 'Multi-level menus, opening hours and holidays.'),
          live('Voicemail and greetings'),
          live('Call recording', 'Record by hand on any call.'),
          live('AI call summaries', 'A written recap after the call ends.'),
          live('Video meetings'),
          live('Desk phones', 'Five brands set themselves up from the portal.'),
          live('Company directory'),
          live('Up to 3 departments'),
          live('Call reports'),
          live('Google Contacts and Sheets'),
          building('Voicemail transcription', 'Read a voicemail instead of playing it.'),
        ],
      },
      {
        id: 'phone-pro',
        name: 'Pro',
        monthlyPerSeat: 32,
        minimumSeats: 3,
        who: 'A growing business with more than one office or team.',
        builtOn: 'Standard',
        recommended: true,
        features: [
          live('500 text messages a month'),
          live('Extra local and international numbers'),
          live('Number stock', 'Pick a number from ready inventory and use it in seconds.'),
          live('Extensions and dial by name'),
          live('Hold queues'),
          live('Up to 25 departments'),
          live('Always-on call recording'),
          live('Call quality reports', 'Measured from the switch, not estimated.'),
          live('CRM integrations', 'HubSpot, Salesforce, Zoho, Pipedrive, Monday, EspoCRM, Odoo.'),
          live('Microsoft Teams'),
          live('Zapier'),
          live('Multiple sites'),
          building('Live call transcription'),
          building('Zendesk'),
          building('Slack'),
          building('Microsoft 365'),
        ],
      },
      {
        id: 'phone-enterprise',
        name: 'Enterprise',
        /* Quoted, not free. The plan record behind this rung carries a
           zero-cost row, and zero is the one number that must never reach the
           card: a company that reads "$0" on the enterprise tier does not ring
           sales, it signs up and then finds out. `null` is what makes the
           screen print "Talk to us" and no figure at all. */
        monthlyPerSeat: null,
        minimumSeats: 25,
        who: 'A company whose identity provider, retention rules and paperwork decide how it is allowed to buy software.',
        builtOn: 'Pro',
        features: [
          live('Priced on a quote, not from this list', 'What a quote settles is the seat floor, the retention rules, the paperwork and who runs the onboarding — not which features the switch has. You get the same phone system Pro does, with everything below added to it.'),
          live('Invoicing and a signed agreement', 'Annual terms, a purchase order and a security review, rather than a card.'),
          live('Single sign-on', 'SAML with Okta, Entra ID or Google. We set it up with you.'),
          live('Directory provisioning', 'SCIM 2.0, so your provider creates, updates and deactivates people rather than an admin doing it twice. The owner role can never be provisioned.'),
          live('Enforced multi-factor sign-in', 'Required of everyone, with a named exception list for the few who genuinely cannot.'),
          live('Sign-in restricted to your own networks', 'An IP allowlist, and a record of every decision it made.'),
          live('Allowed e-mail domains', 'A new person has to be on a domain you own.'),
          live('Trusted device sign-in', 'A device that passed a code skips it for 30 days.'),
          live('Idle sign-out enforced at the gateway', 'Checked on every request, not a browser script somebody can switch off.'),
          live('Unlimited departments and sites'),
          live('Roles, permissions and admin scope'),
          live('Priority routing'),
          live('Custom data retention', 'Recordings and voicemail kept for exactly as long as your rules say, then swept.'),
          live('Change log', 'Every settings save, who made it, and the value before and after it.'),
          live('Uptime commitment and a named manager'),
        ],
      },
    ],
  },

  {
    id: 'contact-centre',
    name: 'Contact centre',
    summary: 'For teams whose job is answering — queues, supervisors and AI on chat.',
    note: 'Every contact centre seat includes a Business phone Pro seat.',
    tiers: [
      {
        id: 'cc-essentials',
        name: 'Essentials',
        monthlyPerSeat: 65,
        minimumSeats: 3,
        who: 'A support desk that has outgrown a ring group.',
        builtOn: 'Business phone Pro',
        features: [
          live('Domestic calling stays included', 'Moving somebody onto a contact centre seat does not start a per-minute meter.'),
          live('Automatic call distribution'),
          live('Blended agents', 'The same people take queue calls between outbound campaign calls.'),
          live('Skills-based queues', 'Skills with star ratings, widening when nobody is free.'),
          live('Queue reports and wallboards'),
          live('Monitor, whisper and barge'),
          live('Call takeover', 'A supervisor can take the call over completely.'),
          live('Coaching teams'),
          live('Blocked numbers', 'Block a number, a whole prefix, or anonymous callers.'),
          building('Call transcription'),
        ],
      },
      {
        id: 'cc-advanced',
        name: 'Advanced',
        monthlyPerSeat: 95,
        minimumSeats: 3,
        who: 'A contact centre that wants AI answering the easy questions.',
        builtOn: 'Essentials',
        recommended: true,
        features: [
          live('AI chat agent', 'Answers on its own and hands over with the transcript.'),
          live('Chat widget builder'),
          live('AI sentiment'),
          live('In-queue callback', 'Keep your place, we ring you back.'),
          live('Post-call surveys'),
          live('Agent duty, breaks and wrap-up timers'),
          live('Screen capture', "The agent's screen recorded alongside the call."),
          live('Call park, pickup and call waiting'),
        ],
      },
      {
        id: 'cc-premium',
        name: 'Premium',
        monthlyPerSeat: 125,
        minimumSeats: 5,
        who: 'A centre answering on more than one channel, with rosters to run.',
        builtOn: 'Advanced',
        features: [
          live('Web chat and Telegram together'),
          live('Callback scheduling'),
          live('Routing by number, hours and skill'),
          live('Coverage, adherence, rosters and time off'),
          live('Custom data retention'),
          live('Priority support'),
        ],
      },
    ],
  },

  {
    id: 'dialer',
    name: 'Sell',
    summary: 'Outbound campaigns — work a list, keep the talking time, log every outcome.',
    note: 'Every dialer seat includes a Business phone Pro seat and 2,000 connected minutes, pooled across your account. Answering inbound is a Contact centre seat, not a dialer one — the two sit side by side and share the same agents. Preview, progressive and predictive are settings on a campaign rather than plans of their own: a rung decides which pacing you may switch on, and you switch it on campaign by campaign. The seat price is quoted on your volume: tell us your list size and how many agents.',
    includedMinutesPerSeat: 2000,
    usage: [
      {
        label: 'Outbound connected minutes, beyond the pool',
        rate: 0.012,
        detail: 'Charged on connected time only. A ring that nobody answers costs nothing.',
      },
      {
        label: 'Inbound connected minutes, beyond the pool',
        rate: 0.008,
      },
    ],
    tiers: [
      {
        id: 'dialer-essentials',
        name: 'Essentials',
        /* Named for the dialling mode until Sep 2026. The rung is the same
           rung; a record still saying "Preview" keeps these words. */
        alsoKnownAs: ['Preview'],
        monthlyPerSeat: null,
        minimumSeats: 3,
        who: 'A small team working one list at a time, where the agent reads before calling.',
        builtOn: 'Business phone Pro',
        features: [
          live('2,000 connected minutes a seat', 'Pooled across the account, so a quiet agent funds a busy one.'),
          live('Preview campaigns', 'The lead is shown first, and the agent calls it or skips it.'),
          live('Preview and wrap-up timers', 'How long to read, and how long to finish afterwards. Set per campaign.'),
          live('Lead lists, groups and imports'),
          live('Call scripts'),
          live('Dispositions', 'An outcome recorded on every call, and a report of them.'),
          live('Campaign reports and call logs'),
        ],
      },
      {
        id: 'dialer-advanced',
        name: 'Advanced',
        alsoKnownAs: ['Progressive'],
        monthlyPerSeat: null,
        minimumSeats: 3,
        who: 'A sales floor that wants no dead air between calls, dialling inside the rules.',
        builtOn: 'Essentials',
        recommended: true,
        features: [
          live('Progressive campaigns', 'One call placed for each free agent, so nobody sits waiting.'),
          live('Answering machine detection'),
          live('Calling-hour compliance', 'Legal calling windows per country.'),
          live('Do-not-call and blocked lists'),
          live('Attempt limits and retry rules'),
          live('Consent-only dialling', 'A contact with no consent recorded is never offered to an agent.'),
          building('Voicemail drop', 'Leave a recorded message without waiting out the beep.'),
        ],
      },
      {
        id: 'dialer-premium',
        name: 'Premium',
        alsoKnownAs: ['Predictive'],
        monthlyPerSeat: null,
        minimumSeats: 5,
        who: 'A large floor that needs every agent talking, with a supervisor watching it happen.',
        builtOn: 'Advanced',
        features: [
          live('Predictive campaigns', 'Dials ahead of the floor and paces itself to the answer rate.'),
          live('Abandon-rate control'),
          live('A floor predictive will not run below', 'Under five agents on duty it paces one call per agent instead. Predicting an answer rate needs a crowd to predict from.'),
          live('Live campaign monitor', 'Who is on a call, who is waiting, and how the list is going down.'),
          live('Screen capture', "The agent's screen recorded alongside the call."),
          live('Dedicated onboarding'),
        ],
      },
    ],
  },

  {
    id: 'ai-agent',
    name: 'AI agent',
    summary: 'An AI that answers calls and chats on its own, and hands over when it should.',
    note: 'No seat fee for the agent itself. Every plan already carries free AI minutes and replies — charging starts only after those run out.',
    tiers: [
      {
        id: 'ai-voice',
        name: 'AI voice agent',
        monthlyPerSeat: 45,
        minimumSeats: 1,
        who: 'Callers who should be answered the moment they ring.',
        features: [
          live('100 voice minutes included', 'Then $0.25 a minute.'),
          live('Answers, speaks and takes action'),
          live('Handoff to a person with the transcript'),
          live('Recording and transcript on every AI call'),
          live('Guardrails', 'Rules for what the agent may and may not say or do.'),
          live('Test it before you launch it'),
        ],
      },
      {
        id: 'ai-chat',
        name: 'AI chat agent',
        monthlyPerSeat: 25,
        minimumSeats: 1,
        who: 'A website that gets the same twenty questions all day.',
        recommended: true,
        features: [
          live('1,000 replies included', 'Then $0.02 a reply.'),
          live('Web chat and Telegram'),
          live('Answers from your own documents and FAQs'),
          live('No-code builder', 'Build an agent without a developer.'),
        ],
      },
    ],
  },
];

export const productById = (id: string): Product | undefined =>
  PRODUCTS.find((product) => product.id === id);

/* ------------------------------------------------------------------ */

export interface CatalogueAddOn {
  id: string;
  name: string;
  summary: string;
  price: number | null;
  /* What the price is charged against. Printed beside the figure, because
     "$12" means three different things across this list. */
  per: string;
  /* False where the add-on is designed but not yet built. The page says so
     rather than letting somebody order it. */
  available: boolean;
  /* Set where the thing IS built but is not bought from the add-ons screen -
     fax, which is sold as a number in Numbers. Without it the screens say "Not
     built yet", which stopped being true once the fax flow shipped and is
     exactly the kind of billing-screen untruth this file exists to avoid. */
  soldElsewhere?: string;
}

export const CATALOGUE_ADD_ONS: CatalogueAddOn[] = [
  {
    id: 'toll-free',
    name: 'Toll-free number',
    summary: 'A free-to-call number, plus $0.02 a minute for calls in.',
    price: 12,
    per: 'number a month',
    available: true,
  },
  {
    id: 'extra-number',
    name: 'Extra local number',
    summary: 'Another number on the same account.',
    price: 3,
    per: 'number a month',
    available: true,
  },
  {
    id: 'international',
    name: 'Extra international minutes',
    summary: '2,000 more landline minutes across the same 20 countries your plan covers.',
    price: 20,
    per: 'seat a month',
    available: true,
  },
  {
    id: 'storage',
    name: 'Extra recording storage',
    summary: 'More room for recordings beyond what the plan includes.',
    price: 0.5,
    per: 'GB a month',
    available: true,
  },
  {
    id: 'ai-copilot',
    name: 'AI copilot',
    summary: 'Transcripts, summaries and sentiment on your own calls.',
    price: 10,
    per: 'seat a month',
    available: true,
  },
  {
    id: 'screen-capture',
    name: 'Screen capture',
    summary: "Record the agent's screen alongside the call.",
    price: 6,
    per: 'seat a month',
    available: true,
  },
  {
    id: 'spam-watch',
    name: 'Spam monitoring',
    summary: 'Watch whether your numbers get flagged, and get them cleared.',
    price: 15,
    per: 'number a month',
    available: true,
  },
  {
    id: 'compliance',
    name: 'Messaging compliance pack',
    summary: 'Brand and campaign registration so your texts get delivered.',
    price: 10,
    per: 'brand a month, plus $25 to register',
    available: true,
  },
  {
    id: 'room-device',
    name: 'Conference room device',
    summary: 'A licence for a phone in a meeting room.',
    price: 8,
    per: 'device a month',
    available: true,
  },
  {
    id: 'large-meeting',
    name: 'Large meeting',
    summary: 'Up to 300 people in one meeting.',
    price: 25,
    per: 'host a month',
    available: true,
  },
  {
    id: 'fax',
    name: 'Internet fax',
    summary: 'Send and receive fax from the portal, on its own fax number.',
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
    per: 'number a month',
    available: false,
    soldElsewhere:
      'Bought per fax number, one number for one person. Its monthly price is the number\'s own, shown where the number is chosen, before you pay.',
  },
  {
    id: 'porting',
    name: 'Number porting',
    summary: 'Bring an existing number across from another provider. Not built yet.',
    price: null,
    per: 'number',
    available: false,
  },
];
