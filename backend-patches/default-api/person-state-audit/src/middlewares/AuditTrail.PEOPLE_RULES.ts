/* SOURCE TWIN — the PEOPLE_RULES fragment only.
 *
 * AuditTrail.ts is a long file that several lanes touch. Copying the whole of
 * it here would make this bundle the authority on code it does not own, and
 * the next lane to edit the file would silently revert to this copy. So only
 * the array this patch changes is reproduced, exactly as it must end up.
 *
 * Apply to src/middlewares/AuditTrail.ts by replacing the PEOPLE_RULES array
 * with this one. The only change is the two entries marked below.
 *
 * Why: dist/routers/personStateRoute.js mounted no audit middleware, so
 * suspend, reactivate and sign-out-everywhere left no record. The sign-out
 * rule already existed and had never fired, because it was only ever mounted
 * on userRoute, which has no such route.
 *
 * `AuditRule` and `P` are the file's own; this fragment is not a module.
 */

export const PEOPLE_RULES: AuditRule[] = [
    { method: "POST", path: P("/add-member"), action: "people.add", entity_type: "person", entity: (r) => (r.body as any)?.email, summary: (r) => `Added ${(r.body as any)?.email || "a person"}` },
    { method: "POST", path: P("/update/:uuid?"), action: "people.update", entity_type: "person", entity: (r) => (r.params as any)?.uuid || (r.auth as any)?.uuid, summary: "Edited a person" },
    { method: "DELETE", path: P("/delete/:uuid"), action: "people.remove", entity_type: "person", summary: "Removed a person (restorable 72 h)" },
    { method: "POST", path: P("/restore/:uuid"), action: "people.restore", entity_type: "person", summary: "Restored a person" },
    { method: "POST", path: P("/assign-role-bulk-users"), action: "people.role.bulk", entity_type: "person", entity: (r) => (r.body as any)?.role_uuid, summary: (r) => `Changed the role of ${Array.isArray((r.body as any)?.users) ? (r.body as any).users.length : "some"} people` },
    { method: "POST", path: P("/sign-out/:uuid"), action: "people.sign-out", entity_type: "person", summary: "Signed a person out everywhere" },
    /* Lane M, 20 Sep 2026 — the two lines this patch adds. They match routes on
       personStateRoute, which now mounts this array. */
    { method: "POST", path: P("/suspend/:uuid"), action: "people.suspend", entity_type: "person", summary: "Suspended a person" },
    { method: "POST", path: P("/reactivate/:uuid"), action: "people.reactivate", entity_type: "person", summary: "Switched a person back on" },
    { method: "POST", path: P("/update-caller-id"), action: "people.caller-id", entity_type: "person", summary: "Changed a caller ID" },
    { method: "POST", path: P("/revoke-license"), action: "people.license.revoke", entity_type: "license", summary: "Revoked a licence" },
    { method: "POST", path: P("/buy-license"), action: "people.license.buy", entity_type: "license", summary: "Bought licences" },
];
