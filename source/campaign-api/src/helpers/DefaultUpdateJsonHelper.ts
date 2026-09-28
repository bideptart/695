
export default class DefaultUpdateJsonHelper {

    public static async assignCampaignDefaultDidCallForwardingAction(data: { campaignId: string, campaignName: string }) {
        return {
            //forward_call_actions: {
            condition: {
                operational_hours: {
                    type: "24_hours",
                    value: {
                        monday: { open: true, start: "10:00", end: "23:00", is_checked: false },
                        tuesday: { open: true, start: "10:00", end: "23:00", is_checked: false },
                        wednesday: { open: true, start: "10:00", end: "23:00", is_checked: false },
                        thursday: { open: true, start: "02:00", end: "23:00", is_checked: false },
                        friday: { open: true, start: "10:00", end: "23:00", is_checked: false },
                        saturday: { open: false, start: "", end: "", is_checked: false },
                        sunday: { open: false, start: "", end: "", is_checked: false }
                    },
                    regional: {
                        timezone: { label: "America/Adak", value: "America/Adak" },
                        country_code: { label: "United States (+1)", value: "US" },
                        country: { label: "United States", value: "United States" },
                        time_format: "12"
                    },
                    holidays: [],
                    closed_hour_action: {
                        type: "HANGUP",
                        value: "HANGUP",
                        enabled: false,
                        personal: false,
                        label: "HANGUP"
                    },
                    holidays_action: {
                        type: "HANGUP",
                        value: "HANGUP",
                        enabled: false,
                        personal: false,
                        label: "HANGUP"
                    }
                },
                recording: {
                    on_demand: {
                        enabled: false,
                        recording_on: "ad98d65d-fcf8-4d4d-bc77-ee1426c34331.mp3",
                        recording_Off: "ad98d65d-fcf8-4d4d-bc77-ee1426c34332.mp3"
                    },
                    automatic: {
                        enabled: true,
                        value: "all",
                        label: "All",
                        recording_on: "ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3"
                    }
                },
                display_number: {
                    incoming: { label: "Yes", value: true },
                    masking: { type: "N", label: "None", value: "" }
                },
                caller_id: []
            },
            call_handling: {
                business_hours: {
                    type: "CAMPAIGN",
                    value: String(data?.campaignId),
                    name: String(data?.campaignName)
                }
            },
            media: {
                welcome: {
                    enabled: false,
                    value: "",
                    label: ""
                },
                hold: {
                    enabled: false,
                    value: "",
                    label: ""
                },
                voicemail: {
                    enabled: false,
                    value: "",
                    label: ""
                }
            },
            did_info: {
                did_name: null,
                site: null
            }
            //}
        };
    }
}