#!/usr/bin/env python3
"""default-api gateway: forward the voicemail workflow routes to tenant-api.

The website calls /api/tenant/voicemail/action (POST + GET /:call_uuid) and
/api/tenant/voicemail/actions (POST). The gateway's tenantRoute never had them,
so the tenant-api half (VoicemailController, live since 10 Sep) was unreachable.
Applies to the DEPLOYED dist (routers/tenantRoute.js + controllers/Tenant/
TenantController.js); mirrors src/routers/tenantRoute.ts + TenantController.ts.
Anchors must match exactly once; idempotent; backs up; node --check.
    python3 patch_gateway_voicemail_actions.py --check [DIST_DIR]
"""
import sys, time, subprocess, os
args = [a for a in sys.argv[1:] if not a.startswith("--")]
DIST = args[0] if args else "/var/www/prod/default-api/dist"
CHECK = "--check" in sys.argv
ROUTE = os.path.join(DIST, "routers/tenantRoute.js")
CTRL = os.path.join(DIST, "controllers/Tenant/TenantController.js")
r = open(ROUTE).read(); c = open(CTRL).read()
if "voicemailActionUpsert" in r and "voicemailActionUpsert(req, res)" in c:
    print("already applied, no-op"); sys.exit(0)
R_LIST = "callContactActivity, xmlBasedCallLogs"
R_ROUTE = 'tenantRoute.post("/calls/contact/activity", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callContactActivity));\n'
C_ANCHOR = "\n}\nexports.default = TenantController;"
for name, src, a in (("route list", r, R_LIST), ("route line", r, R_ROUTE), ("controller end", c, C_ANCHOR)):
    n = src.count(a)
    if n != 1:
        print(f"ABORT: {name} anchor matched {n} times"); sys.exit(1)
r2 = r.replace(R_LIST, "callContactActivity, voicemailActionUpsert, voicemailActionGet, voicemailActionList, xmlBasedCallLogs")
r2 = r2.replace(R_ROUTE, R_ROUTE +
    '// Voicemail workflow (assign / resolve / note) - forwarded to tenant-api\n'
    'tenantRoute.post("/voicemail/action", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(voicemailActionUpsert));\n'
    'tenantRoute.get("/voicemail/action/:call_uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(voicemailActionGet));\n'
    'tenantRoute.post("/voicemail/actions", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(voicemailActionList));\n')
def method(name, endpoint_expr, verb, data_expr):
    return f'''
    /* Voicemail workflow: pass-through to tenant-api ({verb} {endpoint_expr}). */
    {name}(req, res) {{
        return __awaiter(this, void 0, void 0, function* () {{
            const {{ db_name }} = req.auth;
            try {{
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, {endpoint_expr}, "{verb}", {data_expr}, req === null || req === void 0 ? void 0 : req.auth);
                return res.status(200).json(tenantApiResponse.data);
            }}
            catch (error) {{
                if (error instanceof TenantApiService_1.TenantApiError) {{
                    return res.status(error.statusCode).json({{ message: error.message, service: error === null || error === void 0 ? void 0 : error.service }});
                }}
                return res.status(500).json({{ message: "Something went wrong" }});
            }}
        }});
    }}'''
c2 = c.replace(C_ANCHOR,
    method("voicemailActionUpsert", '"voicemail/action"', "POST", "req.body") +
    method("voicemailActionGet", '`voicemail/action/${encodeURIComponent(String(req.params.call_uuid || ""))}`', "GET", "undefined") +
    method("voicemailActionList", '"voicemail/actions"', "POST", "req.body") +
    C_ANCHOR)
if CHECK:
    print("check ok: 3 anchors matched once, patch would apply"); sys.exit(0)
stamp = time.strftime("%Y%m%d-%H%M%S")
for p, old, new in ((ROUTE, r, r2), (CTRL, c, c2)):
    open(p + f".bak-vmgateway-{stamp}", "w").write(old); open(p, "w").write(new)
    if subprocess.run(["node", "--check", p]).returncode != 0:
        open(p, "w").write(old); print(f"node --check FAILED on {p}, restored"); sys.exit(1)
print(f"applied. backups *.bak-vmgateway-{stamp}; pm2 reload default-api")
