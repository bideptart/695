/* @/services/api, answered from memory.

   Every call the three editors make is recorded, so a test can assert the
   SHAPE a save really sends rather than the one the screen once proposed.
   Anything not named below answers with an empty envelope of the shape axios
   returns, which is what these screens unwrap. */

const sent = [];
const envelope = (result) => ({ data: { data: { result, message: 'ok' } } });

const SITE = {
  uuid: 'site-1',
  name: 'Head office',
  timezone: 'Asia/Kolkata',
};

const overrides = {
  siteList: async () => envelope([SITE]),
  getSite: async () => envelope([SITE]),
  allNumbersList: async () => envelope({ rows: [], count: 0 }),
  callQueueList: async () => envelope({ rows: [], count: 0 }),
  callQueueInfo: async () => envelope(null),
  getCallScript: async () => envelope({ rows: [] }),
  callForwarding: async () => envelope([]),
  getIVR: async () => envelope({ rows: [] }),
  ivrList: async () => envelope({ rows: [] }),
  userList: async () => envelope({ rows: [], count: 0 }),
  companyDetails: async () => envelope({}),
};

const record = (name) => async (...args) => {
  sent.push({ fn: name, body: args[0], args });
  const override = overrides[name];
  if (override) return override(...args);
  return envelope(null);
};

const cache = new Map();

module.exports = new Proxy(
  {
    __sent: sent,
    __lastSent: (fn) => [...sent].reverse().find((call) => call.fn === fn) || null,
    __clearSent: () => {
      sent.length = 0;
    },
    __SITE: SITE,
  },
  {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (typeof prop !== 'string') return undefined;
      if (!cache.has(prop)) cache.set(prop, record(prop));
      return cache.get(prop);
    },
    has: () => true,
  },
);
