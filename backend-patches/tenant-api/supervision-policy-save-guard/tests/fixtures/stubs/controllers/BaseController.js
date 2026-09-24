"use strict";
/* Minimal stand-in for tenant-api's real BaseController - only the two
   members CompanySettingsController.js actually calls. */
class BaseController {
  isNull(value) {
    return value === null || value === undefined;
  }
  handleError(apiError, error, response) {
    const status = (apiError && apiError.status) || 500;
    response.status(status).send({ success: false, error: { message: (apiError && apiError.message) || String(error) } });
  }
}
module.exports = { BaseController };
