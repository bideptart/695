"use strict";
// STUB for the smoke test only - records what it was called with.
exports.calls = [];
exports.default = {
  record: async (actor, event) => {
    exports.calls.push({ actor, event });
    if (event.action === "call.record.pause" && event.entity_uuid === "fail-me") {
      return null;
    }
    return { audit_id: event.audit_uuid || "generated-" + exports.calls.length };
  },
};
