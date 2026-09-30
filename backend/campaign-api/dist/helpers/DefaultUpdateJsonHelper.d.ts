export default class DefaultUpdateJsonHelper {
    static assignCampaignDefaultDidCallForwardingAction(data: {
        campaignId: string;
        campaignName: string;
    }): Promise<{
        condition: {
            operational_hours: {
                type: string;
                value: {
                    monday: {
                        open: boolean;
                        start: string;
                        end: string;
                        is_checked: boolean;
                    };
                    tuesday: {
                        open: boolean;
                        start: string;
                        end: string;
                        is_checked: boolean;
                    };
                    wednesday: {
                        open: boolean;
                        start: string;
                        end: string;
                        is_checked: boolean;
                    };
                    thursday: {
                        open: boolean;
                        start: string;
                        end: string;
                        is_checked: boolean;
                    };
                    friday: {
                        open: boolean;
                        start: string;
                        end: string;
                        is_checked: boolean;
                    };
                    saturday: {
                        open: boolean;
                        start: string;
                        end: string;
                        is_checked: boolean;
                    };
                    sunday: {
                        open: boolean;
                        start: string;
                        end: string;
                        is_checked: boolean;
                    };
                };
                regional: {
                    timezone: {
                        label: string;
                        value: string;
                    };
                    country_code: {
                        label: string;
                        value: string;
                    };
                    country: {
                        label: string;
                        value: string;
                    };
                    time_format: string;
                };
                holidays: any[];
                closed_hour_action: {
                    type: string;
                    value: string;
                    enabled: boolean;
                    personal: boolean;
                    label: string;
                };
                holidays_action: {
                    type: string;
                    value: string;
                    enabled: boolean;
                    personal: boolean;
                    label: string;
                };
            };
            recording: {
                on_demand: {
                    enabled: boolean;
                    recording_on: string;
                    recording_Off: string;
                };
                automatic: {
                    enabled: boolean;
                    value: string;
                    label: string;
                    recording_on: string;
                };
            };
            display_number: {
                incoming: {
                    label: string;
                    value: boolean;
                };
                masking: {
                    type: string;
                    label: string;
                    value: string;
                };
            };
            caller_id: any[];
        };
        call_handling: {
            business_hours: {
                type: string;
                value: string;
                name: string;
            };
        };
        media: {
            welcome: {
                enabled: boolean;
                value: string;
                label: string;
            };
            hold: {
                enabled: boolean;
                value: string;
                label: string;
            };
            voicemail: {
                enabled: boolean;
                value: string;
                label: string;
            };
        };
        did_info: {
            did_name: any;
            site: any;
        };
    }>;
}
