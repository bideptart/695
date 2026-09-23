{
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.RequirePermission = void 0;
const HttpException_1 = __webpack_require__(/*! @/exceptions/HttpException */ "./src/exceptions/HttpException.ts");
const workdayPermissions_1 = __webpack_require__(/*! @/constants/workdayPermissions */ "./src/constants/workdayPermissions.ts");
const RequirePermission = (key, options = {}) => {
    if (!(0, workdayPermissions_1.isWorkdayKey)(key)) {
        /* A typo in a route file must fail at start-up, not at request time. */
        throw new Error(`RequirePermission: "${key}" is not an agent-workday permission key`);
    }
    if (options.othersKey && !(0, workdayPermissions_1.isWorkdayKey)(options.othersKey)) {
        throw new Error(`RequirePermission: "${options.othersKey}" is not an agent-workday permission key`);
    }
    return (req, res, next) => {
        const user = req.user;
        if (!user?.user_uuid || !user?.company_uuid) {
            return HttpException_1.HttpException.showErrorMessage(401, "Missing required headers", res);
        }
        const self = String(user.user_uuid).trim();
        const target = options.target ? String(options.target(req) ?? "").trim() : "";
        const isSelf = !target || target === self;
        const asked = !isSelf && options.othersKey ? options.othersKey : key;
        const decision = (0, workdayPermissions_1.resolveWorkdayPermission)({ role: user.role, key: asked });
        if (decision.ok === false) {
            return res.status(403).json({ success: false, error: { message: decision.message, permission: asked } });
        }
        return next();
    };
};
exports.RequirePermission = RequirePermission;
exports["default"] = exports.RequirePermission;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/middleware/RequirePermission.ts?
}