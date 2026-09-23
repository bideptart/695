"use strict";
/* Harness stub for dist/services/AdminScopeService.js. Same reason as
   QueueDutyScopeService: the live guard requires it at load time, and it
   decides about a TARGET PERSON, not about a contact centre. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = {
    decide() {
        return Promise.resolve({ allowed: true });
    },
};
