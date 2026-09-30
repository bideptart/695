/* Harness: the gate's decision, lifted verbatim from the patched dist, with the
   two I/O calls stubbed. Proves the decision table, not just that it parses. */
function makeGate({ resolveCallerImpl, findUserImpl }) {
  return async function gate(authUser, user_uuid) {
    const refusals = [];
    const _super = { sendError: { call: (_t, _res, msg, _d, code) => ({ refused: true, code, msg }) } };
    const res = null;
    const User_1 = { default: { findOne: findUserImpl } };
    const require2 = () => ({ default: { resolveCaller: resolveCallerImpl } });

    const mcmRequestedUuid = String(user_uuid === null || user_uuid === void 0 ? "" : user_uuid).trim();
    const mcmCallerUuid = String((authUser && authUser.uuid) || "").trim();
    if (mcmRequestedUuid && mcmRequestedUuid !== mcmCallerUuid) {
      let mcmSystemRole = null;
      try {
        const mcmCaller = await require2("../services/RoleResolverService").default.resolveCaller(authUser || {});
        mcmSystemRole = (mcmCaller && mcmCaller.systemRole) || null;
      } catch (e) {
        return _super.sendError.call(this, res, "Your role could not be checked, so nobody was signed out. Please try again.", null, 403);
      }
      const mcmIsGlobal = String((authUser && authUser.role) || "").trim().toUpperCase() === "GLOBAL";
      if (mcmSystemRole !== "ADMIN" && !mcmIsGlobal) {
        return _super.sendError.call(this, res, "You can only sign out your own sessions.", null, 403);
      }
      if (!mcmIsGlobal) {
        const mcmTarget = await User_1.default.findOne({ where: { uuid: mcmRequestedUuid }, attributes: ["uuid","company_uuid"], raw: true });
        const mcmCallerCompany = String((authUser && authUser.company_uuid) || "").trim();
        const mcmTargetCompany = String((mcmTarget && mcmTarget.company_uuid) || "").trim();
        if (!mcmTarget || !mcmCallerCompany || mcmCallerCompany !== mcmTargetCompany) {
          return _super.sendError.call(this, res, "You can only sign out people in your own company.", null, 403);
        }
      }
    }
    return { refused: false };
  };
}

const CO_A = "company-A", CO_B = "company-B";
const DIRECTORY = {
  "agent-1":  { uuid: "agent-1",  company_uuid: CO_A },
  "agent-2":  { uuid: "agent-2",  company_uuid: CO_A },
  "admin-A":  { uuid: "admin-A",  company_uuid: CO_A },
  "victim-B": { uuid: "victim-B", company_uuid: CO_B },
};
const ROLES = { "agent-1":"AGENT", "agent-2":"AGENT", "admin-A":"ADMIN", "victim-B":"AGENT" };

const gate = makeGate({
  resolveCallerImpl: async (auth) => ({ systemRole: ROLES[auth && auth.uuid] || null }),
  findUserImpl: async (q) => DIRECTORY[q.where.uuid] || null,
});
const gateResolverDown = makeGate({
  resolveCallerImpl: async () => { throw new Error("db away"); },
  findUserImpl: async (q) => DIRECTORY[q.where.uuid] || null,
});

const A = (uuid, role, co) => ({ uuid, role, company_uuid: co });
const cases = [
  // [label, gate, authUser, body user_uuid, expect refused?]
  ["CONTROL  agent signs out own other devices (own uuid)",      gate, A("agent-1","AGENT",CO_A), "agent-1",  false],
  ["CONTROL  plain logout, no user_uuid in body",                gate, A("agent-1","AGENT",CO_A), undefined,  false],
  ["CONTROL  plain logout, null user_uuid",                      gate, A("agent-1","AGENT",CO_A), null,       false],
  ["CONTROL  admin signs out own devices",                       gate, A("admin-A","ADMIN",CO_A), "admin-A",  false],
  ["CONTROL  admin signs out colleague in OWN company",          gate, A("admin-A","ADMIN",CO_A), "agent-2",  false],
  ["ATTACK   agent signs out a colleague",                       gate, A("agent-1","AGENT",CO_A), "agent-2",  true ],
  ["ATTACK   agent signs out someone in another company",        gate, A("agent-1","AGENT",CO_A), "victim-B", true ],
  ["ATTACK   admin signs out someone in ANOTHER company",        gate, A("admin-A","ADMIN",CO_A), "victim-B", true ],
  ["ATTACK   admin names a uuid that does not exist",            gate, A("admin-A","ADMIN",CO_A), "ghost",    true ],
  ["ATTACK   free-text role says ADMIN but resolver says AGENT", gate, A("agent-1","ADMIN",CO_A), "agent-2",  true ],
  ["ATTACK   whitespace-padded colleague uuid",                  gate, A("agent-1","AGENT",CO_A), "  agent-2  ", true ],
  ["FAILCLOSED resolver unavailable, acting on another",         gateResolverDown, A("admin-A","ADMIN",CO_A), "agent-2", true ],
  ["CONTROL  resolver unavailable but acting on SELF",           gateResolverDown, A("agent-1","AGENT",CO_A), "agent-1", false],
];

(async () => {
  let pass = 0, fail = 0;
  for (const [label, g, auth, uuid, expectRefused] of cases) {
    const r = await g(auth, uuid);
    const ok = !!r.refused === expectRefused;
    ok ? pass++ : fail++;
    console.log(`${ok ? "PASS" : "FAIL"}  ${label.padEnd(56)} -> ${r.refused ? `${r.code} ${r.msg}` : "allowed"}`);
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
