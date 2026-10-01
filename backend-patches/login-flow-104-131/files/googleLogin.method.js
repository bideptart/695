    async googleLogin(req, res) {
        try {
            const body = req.body || {};
            const credential = body.credential;
            const device_id = body.device_id;
            const device_type = body.device_type;
            const device_token = body.device_token;
            const device_token_voip = body.device_token_voip;
            const version = body.version;
            if (!credential) {
                return res.status(400).json({ success: false, message: "Missing Google credential" });
            }
            let gpayload;
            try {
                const ticket = await googleSsoClient.verifyIdToken({ idToken: credential, audience: GOOGLE_CLIENT_ID });
                gpayload = ticket.getPayload();
            } catch (e) {
                return res.status(401).json({ success: false, message: "Invalid Google token" });
            }
            const email = String((gpayload && gpayload.email) || "").trim().toLowerCase();
            const emailVerified = !!(gpayload && (gpayload.email_verified === true || gpayload.email_verified === "true"));
            if (!email || !emailVerified) {
                return res.status(401).json({ success: false, message: "Google email not verified" });
            }
            const clientIp = await CommonHelper_1.default.getClientIp(req);
            const userAgent = req.headers["user-agent"];
            const organizations = await this.resolvePublicWebsiteSettings(req);
            if (!organizations) {
                return res.status(400).json({ success: false, message: "Website settings not found." });
            }
            const normalizedWebsiteUuid = String((organizations && organizations.uuid) || "").trim();
            const resolvedCompanyUuid = await this.resolvePublicCompanyUuidByEmail(email, normalizedWebsiteUuid);
            if (!resolvedCompanyUuid) {
                if (!GOOGLE_SSO_AUTO_CREATE || !googleSsoDomainAllowed(email)) {
                    return res.status(404).json({ success: false, code: "SSO_NEW_USER", email: email, name: (gpayload && gpayload.name) || "", message: "No account yet - let's set one up." });
                }
                return res.status(501).json({ success: false, message: "SSO auto-provisioning is not enabled yet." });
            }
            const findUser = await User_1.default.findOne({
                where: { email, company_uuid: resolvedCompanyUuid },
                attributes: ["first_name", "last_name", "phone", "email", "uuid", "company_uuid", "password", "role", "role_uuid", "extension", "caller_id", "status"],
            });
            if (!findUser) {
                return res.status(404).json({ success: false, code: "SSO_NEW_USER", email: email, name: (gpayload && gpayload.name) || "", message: "No account yet - let's set one up." });
            }
            const findCompany = await Company_1.default.findOne({
                where: { uuid: findUser.company_uuid },
                attributes: ["uuid", "plan_uuid", "name", "db_name", "email_verified", "payment_verified", "free_did", "plan_duration", "licenses", "plan_status", "country", "state", "city", "postal_code", "address", "website_uuid"],
            });
            if (!findCompany) {
                return res.status(400).json({ success: false, message: "Company details not found." });
            }
            if ((typeof ipAllowlistFeatureFlag_1 !== "undefined" && ipAllowlistFeatureFlag_1.ipAllowlistEnforcementEnabled && ipAllowlistFeatureFlag_1.ipAllowlistEnforcementEnabled())) {
                const allowlistResult = await IpAllowlistService_1.checkIpAllowlist({ dbName: findCompany.db_name, companyUuid: findCompany.uuid, clientIp, userUuid: findUser.uuid, userRole: findUser.role, emailAttempted: email });
                if (!allowlistResult.allowed) {
                    return res.status(403).json({ success: false, message: "Sign-in is not allowed from this network. Contact your admin if this is unexpected.", error: { code: "IP_NOT_ALLOWED" } });
                }
            }
            const loginWebsiteError = await this.validateLoginWebsiteAccess(req, findCompany && findCompany.website_uuid);
            if (loginWebsiteError) {
                return res.status(400).json({ success: false, message: loginWebsiteError });
            }
            if (findCompany && findCompany.plan_status === "INACTIVE") {
                return res.status(400).json({ success: false, message: "Your company is currently inactive. Please contact your administrator." });
            }
            if (findCompany && findCompany.plan_status === "EXPIRED") {
                if (findUser.role === "ADMIN") {
                    const restrictedToken = authHelper_1.generateToken({ uuid: findUser.uuid, access_scope: "PLAN_RENEW" });
                    await saveDeviceSession({ companyUuid: findUser.company_uuid, userUuid: findUser.uuid, extension: findUser.extension, clientIp, userAgent, token: restrictedToken, deviceId: device_id, version, deviceToken: device_token, deviceType: device_type, deviceTokenVoip: device_token_voip });
                    return res.status(400).json({ success: false, message: "Your current plan is no longer active. Please renew to avoid service interruptions.", plan_payment_pending: true, restricted_access: true, token: restrictedToken });
                }
                return res.status(400).json({ success: false, message: "Your current plan is no longer active. Please renew to avoid service interruptions." });
            }
            if (findUser.status !== "ACTIVE") {
                return res.status(400).json({ success: false, message: "Your account is not active. Please contact support or activate your account to continue." });
            }
            const findRole = await Role_1.default.findOne({ where: { name: findUser.role }, attributes: ["permission"] });
            const domain = String((findCompany && findCompany.db_name) || "").replace("mcm_", "") + ".mycountrymobile.com";
            let sip_credentials = stunHelper_1.createCredentials((findUser && findUser.extension) || 0);
            sip_credentials = Object.assign(Object.assign({}, sip_credentials), { extension: (findUser && findUser.extension) || "", password: (findUser && findUser.password) || "", domain, caller_id: findUser && findUser.caller_id });
            const planInfo = await Plan_1.default.findOne({ where: { uuid: findCompany && findCompany.plan_uuid }, attributes: ["cost"] });
            const plan_start_date = utils_1.formatDate();
            const plan_expiration_date = utils_1.addDays(plan_start_date, (findCompany && findCompany.plan_duration) === 12 ? 360 : ((findCompany && findCompany.plan_duration) || 1) * 30);
            const plan_label = AuthController.getPlanLabel(Number(findCompany && findCompany.plan_duration));
            let plan_cost;
            const costList = (planInfo && planInfo.cost) || [];
            for (const cost of costList) {
                if (plan_label == (cost && cost.type)) { plan_cost = await CommonHelper_1.default.getPlanCost(cost); }
            }
            const rpd = await CommonHelper_1.default.calculateRemainingAndPlanDays(plan_expiration_date, findCompany && findCompany.plan_duration);
            const payableCost = await CommonHelper_1.default.calculateDeductCost(plan_cost, rpd.planDays, rpd.remainingDays);
            const total_cost = payableCost * ((findCompany && findCompany.licenses) || 1);
            const responsePayload = {
                auth: Object.assign(Object.assign({}, findUser && findUser.dataValues), { company_uuid: findCompany && findCompany.uuid, plan_uuid: findCompany && findCompany.plan_uuid, company_name: findCompany && findCompany.name, email_verified: findCompany && findCompany.email_verified, payment_verified: findCompany && findCompany.payment_verified, free_did: findCompany && findCompany.free_did, plan_duration: findCompany && findCompany.plan_duration, licenses: findCompany && findCompany.licenses, country: findCompany && findCompany.country, state: findCompany && findCompany.state, postal_code: findCompany && findCompany.postal_code, city: findCompany && findCompany.city, address: findCompany && findCompany.address, total_cost, rbac: (findRole && findRole.permission) || {} }),
                sip_credentials,
            };
            responsePayload.token = authHelper_1.generateToken({ uuid: findUser.uuid });
            await saveDeviceSession({ companyUuid: findUser.company_uuid, userUuid: findUser.uuid, extension: findUser.extension, clientIp, userAgent, token: responsePayload.token, deviceId: device_id, version, deviceToken: device_token, deviceType: device_type, deviceTokenVoip: device_token_voip });
            return responseHelper_1.sendSuccess(res, authResponse_1.default.LOGGED_IN, responsePayload);
        } catch (err) {
            console.error("googleLogin error", err);
            return res.status(500).json({ success: false, message: "Google sign-in failed" });
        }
    }
