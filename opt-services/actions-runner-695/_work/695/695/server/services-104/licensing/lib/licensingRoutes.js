"use strict";
/* HTTP routes for licensing. Installed as dist/helpers/licensing/licensingRoutes.js
   and mounted by app.js (patch_dist.py, marker MCM_LICENSING_V1):

     app.use("/api/licensing", <AuthMiddleware> + licensingRouter)
     app.use("/api/admin/licensing", <AdminMiddleware> + adminLicensingRouter)

   docs/LICENSING-CONTRACT.md §2 is the specification of every path.

   Who the caller is comes ONLY from the session (req.auth): the company from
   auth.company_uuid, the role from RoleResolverService (users.role /
   role_uuid / custom role), the reach of a Location or Group Admin from
   AdminScopeService.callerContext (effective scope). Nothing in the body can
   name another organization or widen the reach. */

const { createLicensingService, roleFromSystem } = require("./licensingService");

const STATUS = { invalid: 422, blocked: 403, conflict: 409, short_credits: 402, declined: 402, error: 500 };

function send(res, r) {
  if (r && r.ok) return res.status(200).json(r);
  return res.status(STATUS[(r && r.code) || "error"] || 500).json({ ok: false, code: (r && r.code) || "error", message: (r && r.message) || "Something went wrong." });
}

const keyOf = (req) => (req.body && req.body.idempotencyKey) || req.get("Idempotency-Key") || undefined;

/** Fail closed: an admin whose scope cannot be read reaches nobody. */
async function resolveContextFromDist(req) {
  const auth = req.auth || {};
  const dist = (p) => { const m = require(`../../${p}`); return m.default || m; };
  const identity = await dist("services/RoleResolverService").resolveCaller(auth);
  const role = roleFromSystem(identity && identity.systemRole);
  if (!role || !auth.company_uuid || !auth.uuid) return null;
  let locationIds = null;
  let groupIds = null;
  if (role === "location_admin" || role === "group_admin") {
    locationIds = [];
    groupIds = [];
    try {
      const c = await dist("services/AdminScopeService").callerContext(auth);
      const sc = (c && c.effective_scope) || {};
      if (role === "location_admin" && sc.level === "company") locationIds = null;
      else if (sc.level === "location") locationIds = sc.location_uuids || [];
      if (sc.level === "group") groupIds = sc.group_uuids || [];
    } catch (e) {
      console.error("[licensing] scope:", e && e.message);
    }
  }
  return {
    orgId: auth.company_uuid, personId: auth.uuid, role,
    actorName: `${auth.first_name || ""} ${auth.last_name || ""}`.trim() || auth.email || auth.uuid,
    locationIds, groupIds, auth,
  };
}

/* How the person chose to pay on the screen: only these two words are taken, anything else means the company's saved setting. */
const payWithOf = (b) => (b && (b.payWith === "card" || b.payWith === "credits") ? b.payWith : undefined);

/* The saved card the person picked: only a plain Stripe payment-method id is taken, the service checks it is theirs. */
const cardIdOf = (b) => (b && typeof b.payCardId === "string" && /^[A-Za-z0-9_]{3,80}$/.test(b.payCardId) ? b.payCardId : undefined);

function buildRouters(deps = {}) {
  const express = deps.express || require("express");
  let service = deps.service || null;
  const svc = () => {
    if (!service) {
      const { createSequelizeStore } = require("./store.sequelize");
      const { getGateway } = require("./gateway");
      const gateway = getGateway();
      /* Real gateway: tax from Stripe Tax, as today's flows. Simulated: settings.taxRate. */
      const taxProvider = !gateway.simulated && String(process.env.LICENSING_TAX || "").toLowerCase() === "stripe" ? require("./tax.stripe").stripeTaxFor : null;
      service = createLicensingService({ store: createSequelizeStore(), gateway, taxProvider });
    }
    return service;
  };
  const resolveContext = deps.resolveContext || resolveContextFromDist;

  const wrap = (fn) => async (req, res) => {
    try {
      const ctx = await resolveContext(req);
      if (!ctx) return send(res, { ok: false, code: "blocked", message: "Your role could not be read." });
      return send(res, await fn(svc(), ctx, req.body || {}, req));
    } catch (e) {
      console.error("[licensing]", req.method, req.originalUrl, e && e.stack);
      return send(res, { ok: false, code: "error", message: "Licensing could not complete this. Nothing was charged twice; try again with the same key." });
    }
  };

  const r = express.Router();
  r.use(express.json({ limit: "100kb" }));
  r.get("/snapshot", wrap((s, ctx) => s.load(ctx)));
  r.post("/quote", wrap((s, ctx, b) => s.quote(ctx, b)));

  r.post("/invite", wrap((s, ctx, b, req) => s.invite(ctx, Object.assign({}, b, { idempotencyKey: keyOf(req) }))));
  r.post("/invite/:seatId/resend", wrap((s, ctx, b, req) => s.resendInvite(ctx, req.params.seatId)));
  r.post("/invite/:seatId/revoke", wrap((s, ctx, b, req) => s.revokeInvite(ctx, req.params.seatId)));
  r.post("/invite/:seatId/accept", wrap((s, ctx, b, req) => s.acceptInvite(ctx, req.params.seatId)));

  r.post("/seats/buy", wrap((s, ctx, b, req) => s.buySeats(ctx, { planUuid: b.planUuid, qty: Number(b.qty), idempotencyKey: keyOf(req), payWith: payWithOf(b), payCardId: cardIdOf(b) })));
  r.post("/seats/:seatId/assign", wrap((s, ctx, b, req) => s.assignSeat(ctx, req.params.seatId, b.personId)));
  r.post("/seats/:seatId/revoke", wrap((s, ctx, b, req) => s.revokeSeat(ctx, req.params.seatId)));
  r.post("/seats/:seatId/reassign", wrap((s, ctx, b, req) => s.reassignSeat(ctx, req.params.seatId, b.toPersonId)));
  r.post("/seats/:seatId/status", wrap((s, ctx, b, req) => s.setSeatStatus(ctx, req.params.seatId, b.status)));
  r.post("/people/:personId/role", wrap((s, ctx, b, req) => s.setPersonRole(ctx, req.params.personId, b.role)));
  r.post("/seats/:seatId/change-plan", wrap((s, ctx, b, req) => s.changePersonPlan(ctx, { seatId: req.params.seatId, toPlanUuid: b.toPlanUuid, when: b.when, idempotencyKey: keyOf(req), payWith: payWithOf(b), payCardId: cardIdOf(b) })));
  r.post("/seats/:seatId/cancel-scheduled", wrap((s, ctx, b, req) => s.cancelScheduledChange(ctx, req.params.seatId)));

  r.post("/own-plan", wrap((s, ctx, b, req) => s.changeOwnPlan(ctx, { toPlanUuid: b.toPlanUuid, when: b.when, cycle: b.cycle, idempotencyKey: keyOf(req), payWith: payWithOf(b), payCardId: cardIdOf(b) })));
  r.post("/sales-requests", wrap((s, ctx, b) => s.talkToSales(ctx, b.planUuid, b.note)));

  /* qty = the new TOTAL held, not "add N" (contract §2.3). */
  r.post("/addons/buy", wrap((s, ctx, b, req) => s.buyAddon(ctx, { addonId: b.addonId, qty: Number(b.qty), idempotencyKey: keyOf(req), payWith: payWithOf(b), payCardId: cardIdOf(b) })));
  r.post("/addons/assign", wrap((s, ctx, b) => s.assignAddon(ctx, { addonId: b.addonId, personIds: b.personIds })));

  r.post("/wallet/top-up", wrap((s, ctx, b, req) => s.topUp(ctx, { amountCents: Number(b.amountCents), idempotencyKey: keyOf(req) })));
  r.post("/wallet/auto-top-up", wrap((s, ctx, b) => s.setAutoTopUp(ctx, !!b.on, Number(b.belowCents), Number(b.addCents))));
  r.post("/settings/pay", wrap((s, ctx, b) => s.setPaySettings(ctx, b.pay)));

  r.post("/locations", wrap((s, ctx, b) => s.createLocation(ctx, b)));
  r.patch("/locations/:id", wrap((s, ctx, b, req) => s.updateLocation(ctx, req.params.id, b)));
  r.post("/locations/:id/active", wrap((s, ctx, b, req) => s.setLocationActive(ctx, req.params.id, !!b.active)));

  r.post("/renewal/simulate", wrap((s, ctx) => s.simulateRenewal(ctx)));
  r.post("/subscription/cancel", wrap((s, ctx, b) => s.cancelSubscription(ctx, !!b.cancel)));
  r.post("/sign-up", wrap((s, ctx, b, req) => s.signUp(ctx, Object.assign({}, b, { seats: Number(b.seats), idempotencyKey: keyOf(req) }))));

  /* Super Admin: read only. Mounted behind AdminMiddleware; every write of the
     service refuses role super_admin anyway. */
  const admin = express.Router();
  const saCtx = (req) => ({ orgId: null, personId: (req.auth && req.auth.uuid) || "super-admin", role: "super_admin", actorName: "Super Admin" });
  const saWrap = (fn) => async (req, res) => {
    try { return send(res, await fn(svc(), saCtx(req), req)); } catch (e) {
      console.error("[licensing admin]", e && e.stack);
      return send(res, { ok: false, code: "error", message: "Could not read licensing." });
    }
  };
  admin.get("/organizations", saWrap((s, ctx, req) => s.organizations(ctx, { offset: req.query.offset, limit: req.query.limit })));
  admin.get("/organizations/:orgId", saWrap((s, ctx, req) => s.load(ctx, req.params.orgId)));
  /* The one super-admin write (owner decision 28 Oct 2026): grace extension,
     exempt (invoice-billed), undo of the last lifecycle move. */
  admin.post("/organizations/:orgId/lifecycle", express.json({ limit: "10kb" }), saWrap((s, ctx, req) => s.lifecycleAdmin(ctx, req.params.orgId, { extendGraceDays: req.body && req.body.extendGraceDays, exempt: req.body && req.body.exempt, undo: !!(req.body && req.body.undo) })));

  return { router: r, adminRouter: admin, service: svc };
}

let built = null;
const routers = () => (built = built || buildRouters());

module.exports = {
  buildRouters,
  resolveContextFromDist,
  /* What app.js mounts. Built on first request so a missing table answers 500
     on /api/licensing only, never at start-up. */
  licensingRouter: (req, res, next) => routers().router(req, res, next),
  adminLicensingRouter: (req, res, next) => routers().adminRouter(req, res, next),
  service: () => routers().service(),
};
