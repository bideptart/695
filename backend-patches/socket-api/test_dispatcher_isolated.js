// Isolated proof harness for the socket-api in-call dispatcher.
// Loads the real extracted for-loop body (unmodified except by the patch
// itself) with fake socket/Nats stand-ins, fires each of the 7 in-call
// verbs plus presence, and reports what NatsController actually received.

const fs = require('fs');
const variant = process.argv[2]; // "original" or "patched"
const path = `/tmp/dispatcher-${variant}.js`;
const body = fs.readFileSync(path, 'utf8');

const EVENTS = [
  'add-call-conf', 'remove-call-conf', 'call-seperate', 'merge-call',
  'presence', 'call-hangup', 'park-call', 'call-transfer',
];

async function run() {
  const captured = {};
  const NatsController_1 = {
    NatsController: {
      eslPublishConfernceEvents: (data) => { captured[data.type] = { ...data }; },
    },
  };
  const handlers = {};
  const socket = {
    id: 'test-socket',
    user: { uuid: 'user-abc-123', domain: 'acme.mycountrymobile.com', extension: '2001' },
    on(event, handler) { handlers[event] = handler; },
  };

  // Execute the extracted for-loop body in a function scope with the two
  // names it references (`socket`, `NatsController_1`) provided as
  // parameters — nothing else from the real module is needed to test this
  // logic in isolation.
  const fn = new Function('socket', 'NatsController_1', body);
  fn(socket, NatsController_1);

  for (const event of EVENTS) {
    // call-transfer needs data.value/domain to survive its own guard —
    // socket.user already supplies those, so a bare payload is enough.
    await handlers[event]({ data: { uuid: `${event}-call-uuid` } });
  }

  console.log(`=== ${variant} ===`);
  for (const event of EVENTS) {
    const d = captured[event];
    if (!d) { console.log(`${event.padEnd(16)} -> NOT PUBLISHED (guard returned early)`); continue; }
    const hasIdentity = Boolean(d.domain) && Boolean(d.requested_by);
    console.log(`${event.padEnd(16)} -> domain=${JSON.stringify(d.domain)} requested_by=${JSON.stringify(d.requested_by)}  [${hasIdentity ? 'HAS IDENTITY' : 'NO IDENTITY'}]`);
  }
}

run();
