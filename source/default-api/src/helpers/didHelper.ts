import { DID_WW_KEY, DID_WW_URL } from "@/config/wwConfig";
import { IOwned } from "@/interfaces/IDID";
import axios, { AxiosResponse } from "axios";
import https from "https"
import { callDidwwRequestWholeSaleApi } from "./DidwwHelper";
import { addDays, formatDate } from "@/utils";


export const WW_HEADER = {
    "Accept": "application/vnd.api+json",
    "Content-Type": "application/vnd.api+json",
    "Api-Key": DID_WW_KEY,

} as Record<string, string>

export const WW_HEADER2 = {
    "Accept": "application/json",
    "Content-Type": "application/json",
    "Api-Key": DID_WW_KEY,

} as Record<string, string>

type AVAILABILITY = {
    id: string, sku: string, number: string, setup_price?: string, monthly_price?: string
}

export const HTTP_AGENT = new https.Agent({
    rejectUnauthorized: false, // Disable SSL verification (only for debugging!)
});


export const findDID = async (_id: string): Promise<any> => {
    let url: string = `${DID_WW_URL}available_dids/${_id}?include=did_group.stock_keeping_units`;
    return axios.get(url, { headers: WW_HEADER, }).then((response: AxiosResponse<any>) => {
        let resp: AVAILABILITY = { id: '', sku: '', number: '' };
        let id = response?.data?.data?.id ?? "";
        let number = response?.data?.data?.attributes?.number ?? "";
        let included: Array<any> = response.data.included;
        resp.id = id;
        resp.number = number;

        // A 200 with no `included` array means the SKU expansion did not come
        // back, so the order cannot be composed. Name that case, instead of
        // letting `for...of` throw a bare TypeError that gets relabelled later.
        if (!Array.isArray(included)) {
            const missingInclude: any = new Error(`DIDWW GET available_dids/${_id} returned 200 but no 'included' array - cannot resolve SKU`);
            missingInclude.name = "DidLookupError";
            missingInclude.didId = _id;
            throw missingInclude;
        }
        for (let element of included) {
            if (element.type === "stock_keeping_units") {
                resp.sku = element.id;
                break;
            }
        }
        return Promise.resolve(resp);
    }).catch(async (error: any) => {
        // Reject with a real Error, never a bare string. A string primitive has
        // no `.message`, so every caller reading `error.message` silently got
        // undefined and fell back to a generic phrase - which is how the real
        // provider reason was being lost before it could be logged.
        // (Ported from the dist patches patch_did_error_unmask.py and
        // patch_did_reserved_fallback.py on 14 Sep 2026.)
        if (error instanceof Error && error.name === "DidLookupError") {
            return Promise.reject(error);
        }
        const status: number | undefined = error && error.response ? error.response.status : undefined;
        // reserved-DID fallback: a 404 here almost always means the DID is
        // currently reserved - DIDWW removes a reserved DID from available_dids.
        // The reservation carries the same SKU, so resolve it from there rather
        // than failing the order. Verified live 2026-09-07.
        if (status === 404) {
            try {
                const resUrl = `${DID_WW_URL}did_reservations?filter[available_did.id]=${_id}&include=available_did.did_group.stock_keeping_units`;
                const resRsp = await axios.get(resUrl, { headers: WW_HEADER });
                const resRows: any[] = (resRsp.data && resRsp.data.data) || [];
                const resInc: any[] = (resRsp.data && resRsp.data.included) || [];
                if (resRows.length) {
                    const skuObj = resInc.find((x: any) => x && x.type === "stock_keeping_units");
                    const didObj = resInc.find((x: any) => x && x.type === "available_dids" && x.id === _id);
                    if (skuObj && skuObj.id) {
                        console.log(`[findDID] ${_id} is reserved; SKU resolved from reservation ${resRows[0].id}`);
                        return Promise.resolve({
                            id: _id,
                            sku: skuObj.id,
                            number: (didObj && didObj.attributes && didObj.attributes.number) || "",
                            // A reserved DID is gone from available_dids, so DIDWW rejects
                            // available_did_id for it (422 "is invalid", 08-Sep, 10-Sep x2).
                            // The order must name the reservation instead.
                            // (Ported from patch_did_order_by_reservation.py.)
                            reservation_id: resRows[0].id,
                        });
                    }
                }
                console.error(`[findDID] ${_id} not in available_dids and no usable reservation found (rows=${resRows.length})`);
            } catch (resErr: any) {
                // Fall through to the error below - the 404 is still the real
                // story, and the unmasked message will now say so.
                console.error(`[findDID] reservation fallback failed for ${_id}: ${(resErr && resErr.message) ? resErr.message : String(resErr)}`);
            }
        }
        let body = "";
        try {
            if (error && error.response && error.response.data !== undefined) {
                body = JSON.stringify(error.response.data);
                if (body && body.length > 500) {
                    body = body.slice(0, 500) + "...";
                }
            }
        } catch (jsonErr) {
            body = "";
        }
        const detail = status
            ? `DIDWW GET available_dids/${_id} -> HTTP ${status}${body ? " " + body : ""}`
            : `DIDWW GET available_dids/${_id} -> ${(error && error.message) ? error.message : String(error)}`;
        const wrapped: any = new Error(detail);
        wrapped.name = "DidLookupError";
        wrapped.didId = _id;
        wrapped.didwwStatus = status;
        wrapped.didwwBody = body;
        return Promise.reject(wrapped);
    });
}


export const findDIDNew = async (_id: string): Promise<any> => {
    let url: string = `${DID_WW_URL}number/list`;
    const payload = {
        search_filters: [
            { id: _id }
        ],
        type: "active"
    };
    return axios.post(url, payload, { headers: WW_HEADER, }).then((response: AxiosResponse<any>) => {
        let resp: AVAILABILITY = { id: '', sku: '', number: '', setup_price: '', monthly_price: '' };
        let id = response?.data?.id ?? "";
        let number = response?.data?.did_number ?? "";
        let setup_price = response?.data?.setup_price ?? "";
        let monthly_price = response?.data?.monthly_price ?? "";
        resp.id = id;
        resp.number = number;
        resp.setup_price = setup_price;
        resp.monthly_price = monthly_price;


        return Promise.resolve(resp);
    }).catch(error => {
        const errorMessage = error.response
            ? `HTTP ${error.response.status}: ${error.response.data?.message || error.message}`
            : error.message;

        return Promise.reject(errorMessage);
    });
}
export const placeDidOrder = async (available_did_id: string, sku_id: string) => {
    const payload = {
        data: {
            type: "orders",
            attributes: {
                allow_back_ordering: false,
                items: [
                    {
                        type: "did_order_items",
                        attributes: {
                            available_did_id,
                            sku_id,
                        },
                    },
                ],
            },
        },
    };
    return axios.post(
        `${DID_WW_URL}orders`,
        payload,
        { headers: WW_HEADER }
    ).then((response: AxiosResponse<any>) => {
        return Promise.resolve(response.data);
    }).catch(error => {
        const errorMessage = error.response
            ? `HTTP ${error.response.status}: ${error.response.data?.message || error.message}`
            : error.message;
        return Promise.reject(errorMessage);
    });
}

export const addTrunkWholesale = async (didUniqueId: string): Promise<any> => {
    try {
        const postData = { "did_trunk_id": process.env.DIDWW_VOICE_TRUNK_WHOLESALE, "sms_trunk_id": process.env.DIDWW_SMS_TRUNK_WHOLESALE, "capacity_limit": null, "description": null, "did_id": didUniqueId }

        const responseUpdateTrunk = await callDidwwRequestWholeSaleApi(`did/manageDid`, postData);
        return responseUpdateTrunk?.data;
    } catch (error) {
        console.error(`DIDWW Wholesale add trunk error: ${error}`)
    }
}

export const addTrunk = async (didUniqueId: string) => {
    // AG1.2 (row B2) 2026-09-07: relationships are built conditionally.
    // Previously capacity_pool and shared_capacity_group were always sent, so if
    // either env var were unset the payload carried `id: undefined` and the
    // carrier rejected the whole PATCH - losing the trunk binding too.
    // voice_in_trunk is the one that must always be present; it is the reason
    // this call exists. If DIDWW_VOICE_TRUNK is missing we fail loudly rather
    // than silently PATCHing nothing. (Ported from patch_did_bind_trunk_v3.py.)
    const voiceTrunkId = process.env.DIDWW_VOICE_TRUNK;
    if (!voiceTrunkId) {
        return Promise.reject("DIDWW_VOICE_TRUNK is not configured - refusing to bind a trunk.");
    }
    const relationships: Record<string, any> = {
        voice_in_trunk: {
            data: { type: 'voice_in_trunks', id: voiceTrunkId },
        },
    };
    if (process.env.DIDWW_CAPACITY_POOLS) {
        relationships.capacity_pool = {
            data: { type: 'capacity_pools', id: process.env.DIDWW_CAPACITY_POOLS },
        };
    }
    if (process.env.DIDWW_SHARED_CAPACITY_GROUP) {
        relationships.shared_capacity_group = {
            data: { type: 'shared_capacity_groups', id: process.env.DIDWW_SHARED_CAPACITY_GROUP },
        };
    }
    const data = {
        data: {
            id: didUniqueId,
            type: 'dids',
            relationships: relationships,
        },
    };


    return await axios.patch(
        `${DID_WW_URL}dids/${didUniqueId}`,
        data,
        { headers: WW_HEADER }
    ).then((response: AxiosResponse<any>) => {
        return Promise.resolve(response.data);
    }).catch(error => {
        const errorMessage = error.response
            ? `HTTP ${error.response.status}: ${error.response.data?.message || error.message}`
            : error.message;
        return Promise.reject(errorMessage);
    });
}

/**
 * Bind a freshly purchased number to OUR inbound trunk.
 *
 * addTrunk needs the DIDWW `did` id, which is neither the available_did id we
 * ordered nor present in the order response - so it is resolved from the number.
 * The order may still be Pending for a moment, hence the short retry: losing the
 * binding to that race leaves the number on the carrier's default trunk, where
 * inbound calls never reach us. (Ported from patch_did_bind_trunk_v3.py.)
 */
export const bindPurchasedDidToTrunk = async (purchasedNumber: unknown): Promise<string | null> => {
    const digits = String(purchasedNumber ?? "").replace(/\D/g, "");
    if (!digits) {
        console.error("[trunk-bind] no number supplied; cannot bind a trunk");
        return null;
    }
    let didUniqueId: string | null = null;
    for (let attempt = 1; attempt <= 5 && !didUniqueId; attempt++) {
        try {
            // Digits only: filter[number]=%2B1... returns zero rows.
            const lookup = await axios.get(`${DID_WW_URL}dids?filter[number]=${digits}`, { headers: WW_HEADER });
            const rows: any[] = (lookup.data && lookup.data.data) || [];
            if (rows.length && rows[0].id) {
                didUniqueId = rows[0].id;
                break;
            }
        } catch (lookupError: any) {
            console.error(`[trunk-bind] lookup attempt ${attempt} failed for ${digits}: ${(lookupError && lookupError.message) ? lookupError.message : String(lookupError)}`);
        }
        if (!didUniqueId && attempt < 5) {
            await new Promise((resolve) => setTimeout(resolve, 2000));
        }
    }
    if (!didUniqueId) {
        console.error(`[trunk-bind] FAILED: ${digits} could not be resolved to a DIDWW did after 5 attempts. The number stays on the carrier default trunk and will NOT receive inbound calls.`);
        return null;
    }
    try {
        await addTrunk(didUniqueId);
        console.log(`[trunk-bind] ${digits} -> did ${didUniqueId} bound to voice_in_trunk ${process.env.DIDWW_VOICE_TRUNK}`);
        return didUniqueId;
    } catch (bindError) {
        console.error(`[trunk-bind] FAILED to bind ${digits} (did ${didUniqueId}): ${bindError}. The number will NOT receive inbound calls.`);
        return null;
    }
}

export const callDidwwGetRequest = async (url: string) => {
    return await axios.get(
        `${DID_WW_URL}dids/${url}`,
        { headers: WW_HEADER }
    ).then((response: AxiosResponse<any>) => {
        return Promise.resolve(response.data);
    }).catch(error => {
        const errorMessage = error.response
            ? `HTTP ${error.response.status}: ${error.response.data?.message || error.message}`
            : error.message;
        return Promise.reject(errorMessage);
    });
}

export const findDidNumber = async (number: string): Promise<any> => {
    let url: string = `${DID_WW_URL}dids`;

    const params = {
        "filter[number]": number,
    } as any;

    return axios.get(url, { headers: WW_HEADER, params }).then((response: AxiosResponse<any>) => {
        return Promise.resolve(response.data?.data?.[0]?.id);
    }).catch(error => {
        const errorMessage = error.response
            ? `HTTP ${error.response.status}: ${error.response.data?.message || error.message}`
            : error.message;
        return Promise.reject(errorMessage);
    });
}

export const releaseDidNumber = async (did_id: string): Promise<any> => {
    let url: string = `${DID_WW_URL}dids/${did_id}`;

    const params = {
        data: {
            attributes: {
                terminated: true
            },
            id: did_id,
            type: "dids"
        }
    }

    return axios.patch(url, params, { headers: WW_HEADER }).then((response: AxiosResponse<any>) => {
        return Promise.resolve(true);
    }).catch(error => {
        const errorMessage = error.response
            ? `HTTP ${error.response.status}: ${error.response.data?.message || error.message}`
            : error.message;
        return Promise.reject(errorMessage);
    });
}

interface BuildDidPayloadInput {
    company_uuid: string;
    site_uuid: string;
    auth_user_uuid: string;
    currentDid: any;
    data: any;
    didNumber: string;
}

export function buildDidPayload(input: BuildDidPayloadInput) {
    const {
        company_uuid,
        site_uuid,
        auth_user_uuid,
        currentDid,
        data,
        didNumber,
    } = input;

    return {
        company_uuid,
        user_uuid: currentDid.user_uuid,
        created_by: auth_user_uuid,
        site_uuid,
        did_name: currentDid.id,
        did_number: didNumber,
        did_country: "US", // ALWAYS ISO
        did_city: data?.city ?? "",
        did_state: data?.state ?? "",
        buy_date: formatDate(),
        renewal_date: addDays(formatDate(), 30),
        did_type: "L",
        type: "F",
        did_order_id: data?.order_id,
        forward_call_actions: JSON.stringify(
            buildDefaultForwardActions(currentDid)
        )
    };
}

function buildDefaultForwardActions(currentDid: any) {
    return {
        condition: {
            operational_hours: {
                regional: {
                    timezone: {
                        label: "America/Adak",
                        value: "America/Adak"
                    },
                    time_format: "24",
                    country_code: {
                        label: "United States (+1)",
                        value: "US",
                        name: "United States"
                    },
                    country: {
                        label: "United States",
                        value: "United States",
                        name: "United States"
                    }
                },
                type: "24_hours",
                value: buildWeeklyHours(),
                holidays: []
            },
            recording: buildRecordingConfig(),
            display_number: {
                incoming: { label: "Yes", value: true },
                masking: { type: "N", label: "None", value: "" }
            },
            caller_id: [""]
        },
        call_handling: {
            business_hours: {
                type: "EXTENSION",
                value: currentDid.extension,
                label: currentDid.name
            }
        },
        media: {
            welcome: { enabled: false, value: "" },
            hold: { enabled: false, value: "" },
            voicemail: { enabled: true, value: "" }
        }
    };
}
function buildWeeklyHours() {
    const openDay = { open: true, start: "10:00", end: "23:00", is_checked: false };
    const closedDay = { open: false, start: "", end: "", is_checked: false };

    return {
        monday: openDay,
        tuesday: openDay,
        wednesday: openDay,
        thursday: openDay,
        friday: openDay,
        saturday: closedDay,
        sunday: closedDay
    };
}

function buildRecordingConfig() {
    return {
        on_demand: {
            enabled: true,
            recording_on: "ad98d65d-fcf8-4d4d-bc77-ee1426c34331.mp3",
            recording_Off: "ad98d65d-fcf8-4d4d-bc77-ee1426c34332.mp3"
        },
        automatic: {
            enabled: true,
            value: "all",
            label: "All",
            recording_on: "ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3"
        }
    };
}
