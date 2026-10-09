import { ESLController } from "./ESLController";
import { randomUUID } from "crypto";

const DEFAULT_CALL_OUT_TIMEOUT = 45;

/** The switch's answer to a bgapi originate: "+OK <uuid>" once the far end
 *  answered, "-ERR <cause>" when it did not (NO_ANSWER after the ring time,
 *  USER_BUSY, NORMAL_TEMPORARY_FAILURE, or a route the switch refused). */
export type OriginateSwitchReply = { ok: boolean; stage: 'switch'; cause: string; detail: string; uuid?: string };
/** What originateCall resolves with once the command was handed to the switch. */
export type OriginateSent = { sipCallId: string; carrier: string; dialString: string };

export class CampaignController {
    /**
     * Sanitize and validate phone number
     * Removes non-numeric chars, strips international prefixes (00, 0)
     * Returns null if invalid length (must be 9-15 digits)
     */
    private static sanitizeNumber(rawNumber: string): string | null {
        if (!rawNumber) return null;

        // Remove all non-numeric characters
        let number = rawNumber.replace(/\D+/g, '');

        // Remove common international prefixes: 00, leading 0
        number = number.replace(/^00/, '');
        if (number.length > 1 && number.startsWith('0')) {
            number = number.substring(1);
        }

        // Validate length (9-15 digits)
        if (number.length < 9 || number.length > 15) {
            return null;
        }

        return number;
    }

    /**
     * Calculate call timeout in seconds based on call credit and rate
     */
    private static calculateCallTimeout(sellRate: number, callCredit: number): number {
        if (callCredit <= 0 || sellRate <= 0) return 0;
        return Math.floor((callCredit / sellRate) * 60);
    }

    /**
     * Build channel variables for originate command
     */
    private static buildExports(params: any): string[] {
        const exports = [
            `username=${params.user}`,
            `sip_h_X-Outbound=1`,
            `sip_h_X-cid=${params.sipCallId || ''}`,
            `sip_call_id=${params.sipCallId || ''}`,
            `sip_h_X-Domain=${params.domain}`,
            `sip_h_X-DID=${params.callerId}`,
            `call_dialed=Y`,
            `hangup_after_bridge=true`,
            `ignore_early_media=true`,
            `bridge_early_media=false`,
            `sip_from_user=${params.user}`,
            `company_uuid=${params.companyUuid}`,
            `plan_uuid=${params.planUuid}`,
            `plan_rate_id=${params.planRateId}`,
            `sell_rate=${params.sellRate}`,
            `sell_billingblock=${params.sellBillingBlock}`,
            `sell_prog_billingblock=${params.sellProgressiveBlock}`,
            `destination=${params.sellPrefix}`,
            `destination_name=${encodeURIComponent(params.sellDestination || '')}`,
            `dial_prefix=${params.dialPrefix}`,
            `provider_rate_id=${params.providerRateId}`,
            `buy_rate=${params.buyRate}`,
            `buy_billingblock=${params.buyBillingBlock}`,
            `buy_progbillingblock=${params.buyProgressiveBlock}`,
            `provider_uuid=${params.providerUuid}`,
            `accountcode=${params.companyUuid}`,
            `site_uuid=${params.siteUuid || ''}`,
            `call_credit=${params.callCredit}`,
            `forward_type=${params.forwardType}`,
            `forward_value=${params.forwardValue}`,
            `sip_h_X-ForwardType=${params.forwardType || 'CAMPAIGN'}`,
            `sip_h_X-ForwardValue=${params.forwardValue || ''}`,
            `sip_h_X-CampaignType=${params.campaignType || ''}`,
            `sip_h_X-CampaignName=${encodeURIComponent(params.campaignName || '')}`,
            `sip_h_X-CampaignUuid=${params.campaignId || ''}`,
            `sip_h_X-CampaignNumberUuid=${params.campaignNumberId || ''}`,
            // The one skill the lead names: read by the queue script on this
            // leg (cc_selected_skill) and carried as a header for the router's
            // campaign context. Empty when the lead names none.
            `cc_selected_skill=${params.requiredSkillId || ''}`,
            `sip_h_X-RequiredSkill=${params.requiredSkillId || ''}`,
            `sip_h_X-ContactUuid=${params.contactId || ''}`,
            `sip_h_X-ContactType='LEAD'`,
            `sip_h_X-ContactName=${encodeURIComponent(params.contactName || '')}`,
            `sip_h_X-ContactNumber=${params.contactNumber || ''}`,
            `sip_h_X-AutoAnswer=${params.autoAnswer || false}`,
            // Answering-machine handling, read by campaign-amd.lua on the
            // customer's leg (router resolves the media id to a file).
            `mcm_amd_enabled=${params.amdEnabled ? 1 : 0}`,
            `mcm_amd_action=${params.amdAction || 'HANGUP'}`,
            `mcm_amd_media_uuid=${params.amdMediaUuid || ''}`,
            // Which detector campaign-amd.lua runs: basic (today's, the default)
            // or improved (beep-aware). From dialerSetting.answering_detection_machine.mode.
            `mcm_amd_mode=${params.amdMode || 'basic'}`,
            `sip_h_X-DisplayNumber=${params.contactNumber}`,
            `effective_caller_id_name=${encodeURIComponent(params.callerId || '')}`,
            `effective_caller_id_number=${params.callerId}`,
            `origination_caller_id_number=${params.callerId}`,
            `bridge_answer_timeout=${DEFAULT_CALL_OUT_TIMEOUT}`,
            // MCM_CAMPAIGN_BROWSER_CODECS_V1: browsers cannot play G729
            `absolute_codec_string=^^:PCMU:PCMA`
        ];

        // Add outbound_charge_type=FREE if this is a free destination
        if (params.outboundChargeType) {
            exports.push(`outbound_charge_type=${params.outboundChargeType}`);
        }

        return exports;
    }

    /**
     * Place a campaign call. Resolves once the originate command was handed to
     * the switch (with the sip id the switch will carry as X-cid), and rejects
     * with a coded message when it never was: INVALID_INPUT, NO_CALLER_ID, a
     * rate lookup failure, IN_ACTIVE_DESTINATION, no active carrier,
     * LOW_BALANCE, ESL_NOT_CONNECTED, or all carriers failing. onSwitchReply
     * hears the switch's own answer to the command later (switchReplyOf).
     */
    public static async originateCall(data: any, onSwitchReply: ((reply: OriginateSwitchReply) => void) | null = null): Promise<OriginateSent> {
        const fsServer = data?.fsServer ?? process.env.FSSERVER;
        const sipcore = process.env.SIPCORE;
        const routeApi = process.env.ROUTE_API_URL || `http://${sipcore}:8003/v1/rates`;
        const sipCallId = data?.sipCallId || data?.sip_call_id || randomUUID();

        // Step 1: Sanitize and validate phone number
        const sanitizedNumber = this.sanitizeNumber(data.contactPhone || data.number);
        if (!sanitizedNumber) {
            throw new Error('INVALID_INPUT: Phone number must be 9-15 digits');
        }

        // Step 2: Validate caller ID
        if (!data.callerId) {
            throw new Error('NO_CALLER_ID: Caller ID is required');
        }

        // Step 3: Fetch call routes
        const requestBody = {
            type: 'number',
            number: sanitizedNumber,
            domain: data.domain || '',
            planUuid: data.planUuid || '',
            callerId: data.callerId,
            companyUuid: data.companyId || ''
        };

        let res;
        try {
            res = await fetch(routeApi, {
                method: 'POST',
                headers: { 'Accept': 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams(requestBody as any)
            });
        } catch (err) {
            console.error('originateCall: network error fetching callroutes API', err);
            throw new Error('Failed to fetch call routes (network)');
        }

        if (!res.ok) {
            const txt = await res.text().catch(() => null);
            console.warn('originateCall: callroutes API returned', res.status, txt);
            throw new Error(`Failed to fetch call routes: ${res.status} ${txt || ''}`);
        }

        const response = await res.json();
        const plan = response?.plan;

        if (!plan || !plan.rate_card) {
            throw new Error('UNKNOWN_ERR: Invalid route response');
        }

        const rateCard = plan.rate_card;

        // Step 4: Check if destination is active
        if (rateCard.status !== 'A') {
            throw new Error('IN_ACTIVE_DESTINATION: Destination is not active');
        }

        // Step 5: Get active carriers
        const carriers = (plan.call_carriers_uuid || []).filter((c: any) =>
            c.rate_card && c.rate_card.status === 'A'
        );

        if (carriers.length === 0) {
            throw new Error('No active carriers available');
        }

        // Step 6: Calculate call timeout
        const callCredit = plan.amount || 0;
        let timeout = 0;
        let outboundChargeType = null;

        if (plan.allowed_countries_flag && plan.minutes > 0) {
            // Free destination
            outboundChargeType = 'FREE';
            timeout = plan.minutes * 60; // Convert minutes to seconds
        } else {
            timeout = this.calculateCallTimeout(rateCard.rate, callCredit);
            if (timeout <= 0) {
                throw new Error('LOW_BALANCE: Insufficient credit for call');
            }
        }

        // Step 7: Process each carrier and attempt originate
        for (const carrier of carriers) {
            try {
                const carrierRC = carrier.rate_card;

                // Build channel variables
                const exportParams = {
                    user: data.extension || data.user || '1000',
                    sipCallId: sipCallId,
                    domain: data.domain,
                    callerId: data.callerId,
                    companyUuid: data.companyId || '',
                    siteUuid: data.siteId || '',
                    planUuid: plan.uuid,
                    planRateId: rateCard.rate_id,
                    sellRate: rateCard.rate,
                    sellBillingBlock: rateCard.billingblock,
                    sellProgressiveBlock: rateCard.progressiveblock,
                    sellPrefix: rateCard.prefix,
                    sellDestination: rateCard.destination,
                    dialPrefix: carrier.add_prefix || '',
                    providerRateId: carrierRC.rate_id,
                    providerUuid: carrier.value || carrier.uuid,
                    buyRate: carrierRC.rate,
                    buyBillingBlock: carrierRC.billingblock,
                    buyProgressiveBlock: carrierRC.progressiveblock,
                    callCredit: callCredit,
                    codecs: carrier.allow_codecs || 'PCMU,PCMA',
                    contactId: data.contactId,
                    contactName: data.contactName,
                    contactNumber: sanitizedNumber,
                    forwardType: 'CAMPAIGN',
                    forwardValue: data.forwardValue || '',
                    outboundChargeType: outboundChargeType,
                    campaignType: data.campaignType,
                    campaignName: data.campaignName,
                    campaignId: data.campaignId,
                    campaignNumberId: data.campaignNumberId,
                    requiredSkillId: data.requiredSkillId || data.required_skill_id || '',
                    autoAnswer: data.autoAnswer?.enable || false,
                    amdEnabled: !!(data.amd && (data.amd.enabled === true || data.amd.enable === true)),
                    amdAction: String(data.amd?.type || 'HANGUP').toUpperCase(),
                    amdMediaUuid: typeof data.amd?.value === 'string' ? data.amd.value : (data.amd?.value?.value || ''),
                    amdMode: String(data.amd?.mode || 'basic').toLowerCase(),
                };

                const exports = this.buildExports(exportParams);

                // Add scheduled hangup for timeout (timeout is already in seconds)
                exports.push(`sched_hangup=+${timeout}`);

                // Build originate destination
                const dialString = `${carrier.add_prefix || ''}${sanitizedNumber}`;
                const destination = `sofia/internal/${dialString}@${carrier.host_ip_outbound};fs_path=sip:${sipcore}`;

                // Build final originate command
                const exportsBlock = `{${exports.join(',')}}`;
                const arg = `${exportsBlock}${destination} outbound XML campaign`;

                console.log('Originating call with carrier:', carrier.value || carrier.uuid);

                const event = { command: 'originate', arg: arg, fsServer };
                const sent = await ESLController.event(event, (result) => {
                    console.log('Originate result:', result);
                    // The switch's own answer to the originate command: "+OK <uuid>"
                    // once the far end answered, "-ERR <cause>" when it did not.
                    if (typeof onSwitchReply === 'function') {
                        try {
                            onSwitchReply(CampaignController.switchReplyOf(result));
                        } catch (err) {
                            console.error('originateCall: switch reply handler failed', err);
                        }
                    }
                });
                if (sent === false) {
                    throw new Error('ESL_NOT_CONNECTED: the event manager is not connected to the switch');
                }

                // Successfully initiated originate - return (only try first active carrier)
                return { sipCallId, carrier: carrier.value || carrier.uuid, dialString };

            } catch (err) {
                if (/^ESL_NOT_CONNECTED/.test(String(err?.message || ''))) {
                    throw err;
                }
                console.error('Error with carrier', carrier.value, err);
                // Continue to next carrier
            }
        }

        throw new Error('All carriers failed to originate call');
    }

    /** The switch's reply to a bgapi originate, as one small record. */
    public static switchReplyOf(result: any): OriginateSwitchReply {
        let body = '';
        try {
            body = String((typeof result?.getBody === 'function' ? result.getBody() : result?.body) || '').trim();
        } catch (err) {
            body = '';
        }
        const words = body.split(/\s+/);
        if (body.startsWith('-ERR')) {
            return { ok: false, stage: 'switch', cause: words[1] || 'UNKNOWN', detail: body };
        }
        return { ok: true, stage: 'switch', cause: '', uuid: body.startsWith('+OK') ? (words[1] || '') : '', detail: body };
    }

    /** Why an originate never reached the switch, as one word the campaign
     *  service can act on: the code this class throws with (INVALID_INPUT,
     *  NO_CALLER_ID, IN_ACTIVE_DESTINATION, LOW_BALANCE, ESL_NOT_CONNECTED),
     *  RATE_LOOKUP_FAILED for a rate service that could not be reached or
     *  answered nonsense, NO_CARRIER, ALL_CARRIERS_FAILED, else UNKNOWN. */
    public static originateFailureReason(err: any): string {
        const message = String(err?.message || err || '');
        if (/Invalid route response/i.test(message) || /call routes/i.test(message)) {
            return 'RATE_LOOKUP_FAILED';
        }
        const coded = message.match(/^([A-Z][A-Z_]+):/);
        if (coded) {
            return coded[1];
        }
        if (/No active carriers/i.test(message)) {
            return 'NO_CARRIER';
        }
        if (/All carriers failed/i.test(message)) {
            return 'ALL_CARRIERS_FAILED';
        }
        return 'UNKNOWN';
    }

    public static async originateCallInternal(data) {
        const fsServer = data?.fsServer ?? process.env.FSSERVER;
        let event = {
            command: "originate",
            arg: `{sip_h_X-Domain=${data?.domain},hangup_after_bridge=true,ignore_early_media=true,bridge_early_media=false,originate_timeout=30,sip_from_user=${data?.extension},origination_caller_id_number=${data?.number},caller_id_number=${data?.from}}group/user_${data?.extension}@${data?.domain} ${data?.number} XML internal`,
            fsServer: fsServer,
        };
        ESLController.event(event);
    }

    public static async originateCallInternalTest(data) {
        const fsServer = data?.fsServer ?? process.env.FSSERVER;
        let event = {
            command: "originate",
            arg: `{sip_h_X-Domain=1757576519531.mycountrymobile.com,hangup_after_bridge=true,ignore_early_media=true,bridge_early_media=false,originate_timeout=30,sip_from_user=8549,origination_caller_id_number=8549,caller_id_number=8549}user/1000_web@1757576519531.mycountrymobile.com outbound XML campaign`,
            fsServer: fsServer,
        };
        ESLController.event(event);
    }
}
