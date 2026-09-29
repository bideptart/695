/** Location boundaries. Company-wide lifecycle changes require Company Admin. */
export interface SiteScope {
  callerRole: string | null;
  effective_scope: { level: string; location_uuids: string[] };
}

export function mayManageSite(context: SiteScope, uuid: string | null, lifecycle = false): boolean {
  if (context.callerRole === "ADMIN") return true;
  if (lifecycle || !uuid || context.callerRole !== "MANAGER") return false;
  const scope = context.effective_scope;
  return scope.level === "company" || (scope.level === "location" && scope.location_uuids.includes(uuid));
}

export function listSiteUuids(context: SiteScope, ownSite?: string): string[] | null {
  if (context.callerRole === "ADMIN") return null;
  if (context.callerRole === "MANAGER") {
    if (context.effective_scope.level === "company") return null;
    return context.effective_scope.level === "location" ? context.effective_scope.location_uuids : [];
  }
  return ownSite ? [ownSite] : [];
}

export function sitePagination(body: any = {}) {
  const integer = (raw: unknown, fallback: number, max: number) => {
    const value = Number(raw);
    return Number.isSafeInteger(value) && value > 0 ? Math.min(value, max) : fallback;
  };
  const limit = integer(body.length ?? body.limit, 25, 200);
  const page = integer(body.page, 1, 1000000);
  const sort_col = ["id", "name", "created_at", "updated_at"].includes(body.sort_col) ? body.sort_col : "id";
  const sort_dir = String(body.sort_dir).toUpperCase() === "ASC" ? "ASC" : "DESC";
  return { limit, page, offset: (page - 1) * limit, order: [[sort_col, sort_dir]] };
}

export function defaultFlag(value: unknown): boolean | undefined {
  if (value === undefined) return undefined;
  if (value === true || value === 1 || value === "1") return true;
  if (value === false || value === 0 || value === "0") return false;
  throw Object.assign(new Error("Choose a valid main-location setting."), { statusCode: 422 });
}
