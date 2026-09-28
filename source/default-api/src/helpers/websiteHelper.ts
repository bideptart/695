import { parse } from "tldts";

export const getFrontendDomain = (req: any) => {
    const normalizeDomain = (domain: string | null): string | null => {
        const normalizedDomain = String(domain ?? "").trim().replace(/\/+$/, "");
        if (!normalizedDomain) {
            return null;
        }

        const normalizedEnvironment = String(process.env.ENVIRONMENT ?? "").trim().toLowerCase();
        const domainToParse = normalizedEnvironment === "development" && normalizedDomain === "http://localhost:5173"
            ? "https://qa.mycountrymobile.com"
            : normalizedDomain;

        const parsedDomain = parse(domainToParse);
        const parsedRegistrableDomain = String(parsedDomain?.domain ?? "").trim();

        if (!parsedRegistrableDomain) {
            return null;
        }

        return parsedRegistrableDomain;
    };

    if (req.headers.origin) {
        return normalizeDomain(req.headers.origin);
    }

    if (req.headers.referer) {
        try {
            return normalizeDomain(new URL(req.headers.referer).origin);
        } catch {
            return null;
        }
    }

    return null;
};
