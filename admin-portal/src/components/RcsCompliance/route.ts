// RCS sender compliance review (rcs-sender-super-admin-only.md).
// Proxied through default-api → inbox-api's Api::Internal::RcsSendersController.
export const ROUTE = {
  SENDERS: {
    LIST: { METHOD: "POST", URL: "admin/rcs-compliance/senders/list" },
    APPROVE: { METHOD: "POST", URL: "admin/rcs-compliance/senders" },
    REJECT: { METHOD: "POST", URL: "admin/rcs-compliance/senders" },
  },
};
