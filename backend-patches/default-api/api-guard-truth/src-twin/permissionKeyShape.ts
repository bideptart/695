// Two spellings of the same permission exist in real data, so the lookup tolerates both.
// The seeded role_features trees, the custom_roles trees and the website all use
//   <module>.action.<verb>
// while roles.permission - the fallback for a company whose plan has no role_features row -
// uses only
//   <module>.access.<AREA>.action.<verb>
// Asking for one shape alone refuses somebody, whichever one is chosen.
// The canonical string in the routers is the <module>.action.<verb> form; this is the bridge.
// Retiring the old shape is a data change (add the new shape to the four predefined
// roles.permission rows) and belongs to the C1 migration lane, not to the guard.

export interface ShapeFamily {
    module: string;
    area: string;
}

export const SHAPE_FAMILIES: readonly ShapeFamily[] = [
    { module: "virtual_numbers", area: "VIRTUAL_NUMBER" },
    { module: "phone_system_action", area: "QUEUE" },
];

// The other spelling of the same permission, or null when the key is in neither family.
export const alternateKeyShape = (key: string, families: readonly ShapeFamily[] = SHAPE_FAMILIES): string | null => {
    const clean = String(key ?? "").trim();
    if (!clean) return null;
    for (const { module, area } of families) {
        const short = `${module}.action.`;
        const long = `${module}.access.${area}.action.`;
        if (clean.startsWith(short)) return long + clean.slice(short.length);
        if (clean.startsWith(long)) return short + clean.slice(long.length);
    }
    return null;
};

const announced = new Set<string>();

// One line the first time a key is answered by the other shape, so the data fix can be scheduled.
export const announceShapeFallback = (
    canonical: string,
    alternate: string,
    treeSource: string,
    log: (message: string) => void = console.warn,
): boolean => {
    const token = `${canonical}->${alternate}`;
    if (announced.has(token)) return false;
    announced.add(token);
    log(
        `permissionGuard: key shape fallback, ${JSON.stringify({
            asked: canonical,
            answered_by: alternate,
            tree_source: treeSource,
            note: "old shape still in use; retire it by adding the new shape to this tree",
        })}`,
    );
    return true;
};

// Test seam only.
export const resetShapeFallbackLog = (): void => announced.clear();
