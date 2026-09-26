/* Countries, states and cities - fetched only when a screen actually asks.
 *
 * `country-state-city` ships a 7.7 MB city list. Three screens use it, and
 * because all three imported it at the top of the file it was linked into the
 * main bundle: every operator downloaded the cities of the world before they
 * could see the login form, which was three quarters of the whole payload.
 *
 * Importing it dynamically moves it into its own chunk that is fetched the first
 * time one of those screens opens, and never on any other page. The module cache
 * makes the second call free, so opening the drawer again is instant.
 *
 * Callers get `null` until it lands, which is the honest state: on a cold load
 * the country list appears a moment after the rest of the form. `loading` is
 * there so a screen can say so rather than look empty.
 */

import { useEffect, useState } from "react";

export interface GeoApi {
    Country: typeof import("country-state-city")["Country"];
    State: typeof import("country-state-city")["State"];
    City: typeof import("country-state-city")["City"];
}

/* Held outside the hook so a second component mounting in the same session gets
   the already-resolved module rather than starting a second import. */
let cached: GeoApi | null = null;
let inflight: Promise<GeoApi> | null = null;

const load = (): Promise<GeoApi> => {
    if (cached) return Promise.resolve(cached);
    if (!inflight) {
        inflight = import("country-state-city").then(({ Country, State, City }) => {
            cached = { Country, State, City };
            return cached;
        });
    }
    return inflight;
};

export const useGeo = (): { geo: GeoApi | null; loading: boolean } => {
    const [geo, setGeo] = useState<GeoApi | null>(cached);

    useEffect(() => {
        if (geo) return;
        let alive = true;
        load()
            .then((api) => {
                if (alive) setGeo(api);
            })
            .catch(() => {
                /* A failed chunk must not take the form down with it - the rest
                   of the drawer still works, the country list is simply empty
                   until the page is reloaded. */
                if (alive) setGeo(null);
            });
        return () => {
            alive = false;
        };
    }, [geo]);

    return { geo, loading: !geo };
};
