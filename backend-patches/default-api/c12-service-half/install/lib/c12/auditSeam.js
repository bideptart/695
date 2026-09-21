var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var auditSeam_exports = {};
__export(auditSeam_exports, {
  __resetAuditSeam: () => __resetAuditSeam,
  auditAvailable: () => auditAvailable,
  c12Actor: () => c12Actor,
  recordC12: () => recordC12
});
module.exports = __toCommonJS(auditSeam_exports);
let resolved = false;
let recorder = null;
const resolveRecorder = () => {
  if (resolved) return recorder;
  resolved = true;
  try {
    const loaded = require("../../services/AuditLogService");
    const service = loaded?.default ?? loaded;
    if (service && typeof service.record === "function") {
      recorder = (actor, event) => service.record(actor, event);
    }
  } catch (error) {
    recorder = null;
  }
  return recorder;
};
const auditAvailable = () => resolveRecorder() !== null;
async function recordC12(actor, event) {
  try {
    const record = resolveRecorder();
    if (!record) {
      if (!warned) {
        warned = true;
        console.warn(
          "[C12] no audit service in this build, so refusals are not being recorded. This is the C9 package (build/c7-c9-c14-20260921); it is not deployed on 181."
        );
      }
      return;
    }
    await record(actor, event);
  } catch (error) {
    console.error(`[C12] failed to record ${event.action}: ${error?.message ?? error}`);
  }
}
let warned = false;
const c12Actor = (auth, client_ip) => ({
  company_uuid: String(auth?.company_uuid ?? ""),
  actor_uuid: auth?.uuid ?? null,
  actor_role: auth?.role ?? null,
  client_ip: client_ip ?? null
});
const __resetAuditSeam = () => {
  resolved = false;
  recorder = null;
  warned = false;
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  __resetAuditSeam,
  auditAvailable,
  c12Actor,
  recordC12
});
