// SMS compliance review (DLT entities / sender IDs / templates).
// Proxied through default-api → inbox-api internal APIs.
export const ROUTE = {
  ENTITIES: {
    LIST: { METHOD: "POST", URL: "admin/sms-compliance/entities/list" },
    APPROVE: { METHOD: "POST", URL: "admin/sms-compliance/entities" },
    REJECT: { METHOD: "POST", URL: "admin/sms-compliance/entities" },
    DOCUMENT: { METHOD: "GET", URL: "admin/sms-compliance/entities" },
  },
  SENDERS: {
    LIST: { METHOD: "POST", URL: "admin/sms-compliance/senders/list" },
    APPROVE: { METHOD: "POST", URL: "admin/sms-compliance/senders" },
    REJECT: { METHOD: "POST", URL: "admin/sms-compliance/senders" },
  },
  TEMPLATES: {
    LIST: { METHOD: "POST", URL: "admin/sms-compliance/templates/list" },
    APPROVE: { METHOD: "POST", URL: "admin/sms-compliance/templates" },
    REJECT: { METHOD: "POST", URL: "admin/sms-compliance/templates" },
  },
};
