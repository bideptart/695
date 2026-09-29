{
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.RequireAdmin = void 0;
const HttpException_1 = __webpack_require__(/*! @/exceptions/HttpException */ "./src/exceptions/HttpException.ts");
/* "The account owner only." Reads req.user.role, which Auth set from the
   gateway's header, and nothing else. It used to fall back to the raw
   X-User-role header when req.user was missing - a header the caller writes,
   so anyone who reached this service without going through Auth could have
   typed ADMIN into it. Without Auth in front there is no user, and no user
   is refused. */
const RequireAdmin = (req, res, next) => {
    const role = req.user?.role;
    if (role !== "ADMIN") {
        return HttpException_1.HttpException.showErrorMessage(403, "ADMIN role required", res);
    }
    next();
};
exports.RequireAdmin = RequireAdmin;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/middleware/RequireAdmin.ts?
}