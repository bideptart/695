/* MCM_COMPANY_SETTINGS_READ_GUARD_V1
 *
 * Source twin of dist/middlewares/CompanySettingsReadGuard.js, installed on 181
 * by patch_company_settings_read_guard.py. Keep the two in step: a dist patch
 * with no source twin is how this project lost its source in the first place.
 *
 * Who may READ which company-settings section, and what everybody else is shown
 * instead.
 *
 * THE PROBLEM
 *
 * On 181 the four company-settings reads carry `AuthMiddleware` and nothing
 * else, and tenant-api's own controller header documents that as deliberate
 * ("everyone signed in"). It is not safe, because `company_security` holds:
 *
 *   provisioning.scim.token_hash   sha256 of the SCIM bearer token
 *   allowed_domains                which e-mail domains may sign in
 *   idle_timeout                   {enabled, seconds}
 *   the IP allowlist and its break-glass windows
 *
 * `list` returns every section unfiltered; `history` returns every past version
 * with the name of whoever changed it.
 *
 * WHY THE ROUTES ARE NOT SIMPLY GATED
 *
 * `list` cannot be administrators-only. `fetchCompanyDefaults` calls it and has
 * roughly sixty call sites on the website, including `useIdleTimeout()` in
 * src/layout/auth-layout.tsx, which wraps EVERY signed-in page. Gating it would
 * break the header, the idle timeout, recording access, transfer permissions
 * and messaging permissions for every non-administrator on the platform.
 *
 * So the rule is split by SHAPE, not by route name:
 *
 *   returns EVERYTHING  list, policy   -> redact, never refuse
 *   names ONE section   get, history   -> refuse when the section is sensitive
 *   writes ONE section  save           -> refuse when the section is sensitive
 *
 * `save` is included deliberately: without it, a caller who was redacted on
 * read and then saved the screen back would overwrite the token hash and the
 * allowlist with their reduced copy.
 *
 * Non-admins keep `idle_timeout` by allowlist - the hook on every page needs it,
 * it is not a secret, and the timeout is enforced server-side in AuthMiddleware
 * regardless of what a browser reads. Allowlist, not denylist, so a new
 * sensitive key added to that section later is hidden by default.
 *
 * FAILURE MODE. An unresolvable caller is not an administrator: reads are
 * redacted and the three section routes refuse. Fail closed, but never with a
 * 500, so a role-service wobble degrades what people see rather than signing
 * the platform out.
 */

import { NextFunction, Response } from "express";

import RoleResolverService from "../services/RoleResolverService";
import { decideAdminAction } from "../helpers/roleGuard";
import { IAuth, IRequest } from "../interfaces/IRequest";

/** Sections an ordinary member of the company may not read in full, get by
    name, read the history of, or overwrite. */
export const SENSITIVE_SECTIONS: string[] = ["company_security"];

/** The ONLY keys a non-administrator is shown from each sensitive section.
    Allowlist: anything not named here is dropped. */
export const NON_ADMIN_SECTION_FIELDS: Record<string, string[]> = {
  company_security: ["idle_timeout"],
};

/** Metadata dropped from a redacted envelope: who last changed the company's
    security policy is itself not an ordinary member's business. `version` and
    `updated_at` stay, because assembleFromSections on the website needs them. */
const REDACTED_ENVELOPE_FIELDS = ["updated_by", "updated_by_name"];

export const isSensitiveSection = (section: unknown): boolean =>
  SENSITIVE_SECTIONS.indexOf(String(section || "").trim()) !== -1;

/** True only for a caller whose resolved system role is an administrator
    (ADMIN, MANAGER, SUB-ADMIN). Never throws: an unresolvable caller is not an
    administrator. Same path middlewares/RoleGuard.ts uses. */
export const isAdminCaller = async (auth?: IAuth | null): Promise<boolean> => {
  if (!auth?.uuid || !auth?.company_uuid) return false;
  try {
    const caller = await RoleResolverService.resolveCaller(auth);
    const decision = decideAdminAction({ caller });
    return !!decision?.ok;
  } catch (error: any) {
    console.error(
      "CompanySettingsReadGuard: could not resolve the caller's role, treating as non-admin:",
      error?.message || error
    );
    return false;
  }
};

/* The stored value is declared JSON but has been written as a JSON string in
   places, so both shapes turn up (same note as tenant-api's
   helpers/companySettingsSections.ts). */
const asObject = (value: unknown): Record<string, any> | null => {
  if (!value) return null;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
    } catch (error) {
      return null;
    }
  }
  return typeof value === "object" && !Array.isArray(value) ? (value as Record<string, any>) : null;
};

/** One sensitive section's settings, reduced to its allowlist. Returns the
    value unchanged when the section is not sensitive. */
export const redactSectionSettings = (section: string, settings: unknown): any => {
  const allowed = NON_ADMIN_SECTION_FIELDS[String(section || "").trim()];
  if (!allowed) return settings;
  const object = asObject(settings);
  if (!object) return {};
  const kept: Record<string, any> = {};
  allowed.forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(object, key)) kept[key] = object[key];
  });
  return kept;
};

/** The `sections` map of a `list` reply, redacted for a non-administrator.
    Never throws: a reply in an unexpected shape is handed back as it came,
    because breaking every screen on the platform is worse than the leak. */
export const redactSectionsMap = (sections: any, isAdmin: boolean): any => {
  if (isAdmin) return sections;
  if (!sections || typeof sections !== "object" || Array.isArray(sections)) return sections;
  const out: Record<string, any> = {};
  Object.keys(sections).forEach((name) => {
    const envelope = sections[name];
    if (!isSensitiveSection(name) || !envelope || typeof envelope !== "object") {
      out[name] = envelope;
      return;
    }
    const reduced: Record<string, any> = {
      ...envelope,
      settings: redactSectionSettings(name, envelope.settings),
      redacted: true,
    };
    REDACTED_ENVELOPE_FIELDS.forEach((field) => {
      delete reduced[field];
    });
    out[name] = reduced;
  });
  return out;
};

/** The folded `settings` object of a `policy` reply, redacted the same way.
    Folded settings are keyed by section name, so the same rule applies. */
export const redactPolicySettings = (settings: any, isAdmin: boolean): any => {
  if (isAdmin) return settings;
  const object = asObject(settings);
  if (!object) return settings;
  const out: Record<string, any> = { ...object };
  SENSITIVE_SECTIONS.forEach((name) => {
    if (Object.prototype.hasOwnProperty.call(out, name)) {
      out[name] = redactSectionSettings(name, out[name]);
    }
  });
  return out;
};

/** Express guard for the routes that name ONE section in the body - `get`,
    `history` and `save`. A non-sensitive section passes straight through, so an
    agent still reads break reasons, the duty policy and the campaign timers,
    which their own screens need. */
export const RequireAdminForSensitiveSection =
  () =>
  async (req: IRequest, res: Response, next: NextFunction): Promise<any> => {
    const section = String((req.body as any)?.section || "").trim();
    if (!isSensitiveSection(section)) return next();

    const admin = await isAdminCaller(req.auth as IAuth);
    if (admin) return next();

    return res.status(403).json({
      success: false,
      message: "Only an administrator can see or change the company's security settings.",
      section,
    });
  };

export default RequireAdminForSensitiveSection;
