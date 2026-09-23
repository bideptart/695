"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AUTHZ_HASH_FILES = exports.AUTHZ_HASH_ALGORITHM = void 0;
__exportStar(require("./types"), exports);
__exportStar(require("./permissions"), exports);
__exportStar(require("./roles"), exports);
__exportStar(require("./decide"), exports);
var hash_manifest_1 = require("./hash-manifest");
Object.defineProperty(exports, "AUTHZ_HASH_ALGORITHM", { enumerable: true, get: function () { return hash_manifest_1.AUTHZ_HASH_ALGORITHM; } });
Object.defineProperty(exports, "AUTHZ_HASH_FILES", { enumerable: true, get: function () { return hash_manifest_1.AUTHZ_HASH_FILES; } });
