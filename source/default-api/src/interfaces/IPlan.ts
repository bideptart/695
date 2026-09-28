import { Optional } from "sequelize";


export interface FeatureFlagsOLD {
    plan_features: {
        phone_system: {
            EXTENSION: boolean;
            DEPARTMENT: boolean;
            IVR: boolean;
            MULTIIVR: boolean;
            VOICEMAIL: boolean;
            VOICEMAILGROUP: boolean;
            PHONE: boolean;
            QUEUE: boolean;
            AUTODIALER: boolean;
            CAMPAIGN: boolean;
            ANNOUNCEMENT: boolean;
        };
        messages: {
            IS_SHOW: boolean;
            SMS: boolean;
            FAX: boolean;
            MMS: boolean;
        };
        chat: {
            IS_SHOW: boolean;
            DIRECT_MESSAGE: boolean;
            TEAM_MESSAGE: boolean;
        };
        omni_channel: {
            IS_SHOW: boolean;
            FACEBOOK: boolean;
            INSTAGRAM: boolean;
            WHATSAPP: boolean;
        };
        video: {
            IS_SHOW: boolean;
            RECORDIND: boolean;
            TRANSCRIPTION: boolean;
            SCREEN_SHARING: boolean;
            RAISE_HAND: boolean;
            CONFERENCING: boolean;
            GRID_VIEW: boolean;
            CHAT: boolean;
            MULTI_INVITE: boolean;
            TEAM_INVITE: boolean;
        };
        integration: {
            IS_SHOW: boolean;
            ZAIPER: boolean;
            ZOHO: boolean;
            CRM: boolean;
        };
        advanced_Call_management: {
            RECORDING: boolean;
            TRANSFER: boolean;
            CONFERENCE: boolean;
            TRANSCRIPTION: boolean;
            REALTIME: boolean;
        };
        calling_rates: {
            IS_SHOW: boolean;
            OUTBOUND_RATES: boolean;
            INBOUND_RATES: boolean;
        };
        billing: {
            IS_SHOW: boolean;
            PLAN: boolean;
            PURCHASE: boolean;
            INVOICE: boolean;
        };
        reports: {
            IS_SHOW: boolean;
            CALL_LOG: boolean;
            SMS_LOG: boolean;
        };
        settings: {
            GENERAL: boolean;
            VIDEO: boolean;
            PHONE: boolean;
            NOTIFICATION: boolean;
            GREETING: boolean;
            AUTO_RECHARGE: boolean;
        };
        virtual_numbers: {
            IS_SHOW: boolean;
            BUY_VIRTUAL_NUMBER: boolean;
            LOCAL: boolean;
            TOLL_FREE: boolean;
        };
        trail_plan_settings: {
            ADD_USER: boolean;
        };
    }
};
export interface FeatureFlags {
    plan_features: {
        chat: {
            IS_SHOW: boolean;
            access: {
                TEAM_MESSAGE: boolean;
                DIRECT_MESSAGE: boolean;
            };
            action: {
                add: boolean;
                edit: boolean;
                delete: boolean;
                reply: boolean;
                reaction: boolean;
                upload_files: boolean;
            };
        };
        omni_channel: {
            access: {
                FACEBOOK: ChannelFeature;
                WHATSAPP: ChannelFeature;
                INSTAGRAM: ChannelFeature;
            };
        };
        messages: {
            IS_SHOW: boolean;
            access: {
                FAX: boolean;
                MMS: boolean;
                SMS: boolean;
            };
        };
        video: {
            IS_SHOW: boolean;
            access: {
                CHAT: boolean;
                GRID_VIEW: boolean;
                RECORDIND: boolean;
                RAISE_HAND: boolean;
                TEAM_INVITE: boolean;
                CONFERENCING: boolean;
                MULTI_INVITE: boolean;
                TRANSCRIPTION: boolean;
                SCREEN_SHARING: boolean;
            };
        };
        account_setting: {
            access: {
                USER: {
                    IS_SHOW: boolean;
                    action: {
                        add: boolean;
                        edit: boolean;
                        delete: boolean;
                        assign_number: boolean;
                        is_call: boolean;
                        is_chat: boolean;
                    };
                };
                SITE: {
                    IS_SHOW: boolean;
                    action: {
                        add: boolean;
                        edit: boolean;
                        delete: boolean;
                    };
                };
                PROFILE: {
                    IS_SHOW: boolean;
                    action: {
                        edit: boolean;
                    };
                };
            };
        };
        billing: {
            access: {
                PLAN: {
                    IS_SHOW: boolean;
                    action: {
                        change_plan: boolean;
                        request_plan: boolean;
                    };
                };
                INVOICE: { IS_SHOW: boolean };
                PURCHASE: { IS_SHOW: boolean };
                AUTO_RECHARGE: { IS_SHOW: boolean };
            };
        };
        reports: {
            access: {
                CALL_LOG: {
                    IS_SHOW: boolean;
                    action: {
                        call: boolean;
                        sms: boolean;
                        call_recording_listen: boolean;
                    };
                    call_report_permission: {
                        all: boolean;
                        himself: boolean;
                        team: boolean;
                    };
                };
                SMS_LOG: {
                    IS_SHOW: boolean;
                    sms_report_permission: {
                        all: boolean;
                    };
                };
            };
        };
        settings: {
            access: {
                PHONE: boolean;
                VIDEO: boolean;
                GENERAL: boolean;
                GREETING: boolean;
                NOTIFICATION: boolean;
                AUTO_RECHARGE: boolean;
            };
        };
        integration: {
            access: {
                CRM: boolean;
                ZOHO: boolean;
                ZAIPER: boolean;
                IS_SHOW: boolean;
            };
        };
        phone_system_services: {
            access: {
                IVR: boolean;
                PHONE: boolean;
                QUEUE: boolean;
                CAMPAIGN: boolean;
                AUTODIALER: boolean;
                DEPARTMENT: boolean;
            };
        };
        phone_system_action: {
            access: {
                IVR: PhoneAction;
                QUEUE: PhoneAction;
                DEPARTMENT: PhoneAction;
            };
        };
        auto_dialer: {
            access: {
                POWER_DIALER: DialerFeature;
                PREDICTIVE_DIALER: DialerFeature;
            };
        };
        calling_rates: {
            IS_SHOW: boolean;
            access: {
                INBOUND_RATES: boolean;
                OUTBOUND_RATES: boolean;
            };
        };
        virtual_numbers: {
            access: {
                VIRTUAL_NUMBER: {
                    IS_SHOW: boolean;
                    action: {
                        buy: boolean;
                        assign_number: boolean;
                        set_forwarding: boolean;
                        update_forwarding: boolean;
                        remove_forwarding: boolean;
                    };
                    LOCAL: boolean;
                    TOLL_FREE: boolean;
                };
            };
        };
        advance_call_management: {
            access: {
                REALTIME: boolean;
                TRANSFER: boolean;
                RECORDING: boolean;
                CONFERENCE: boolean;
                TRANSCRIPTION: boolean;
                CALL_DIALER: boolean;
            };
        };
        monitoring: {
            access: {
                ALL_CALLS: boolean;
                DEPARTMENT: boolean;
                CALL_QUEUE: boolean;
            };
            action: {
                barge: boolean;
                wishper: boolean;
                listen: boolean;
                hangup: boolean;
            };
        };
        contact: {
            IS_SHOW: boolean;
            action: {
                add: boolean;
                edit: boolean;
                delete: boolean;
            };
        };
    };
}

interface ChannelFeature {
    IS_SHOW: boolean;
    action: {
        add_team: boolean;
        edit: boolean;
        delete: boolean;
        reply: boolean;
        reaction: boolean;
        upload_files: boolean;
    };
}

interface PhoneAction {
    IS_SHOW: boolean;
    action: {
        add: boolean;
        edit: boolean;
        delete: boolean;
    };
}

interface DialerFeature {
    IS_SHOW: boolean;
    action: {
        add: boolean;
        edit: boolean;
        delete: boolean;
        pause: boolean;
        summery: boolean;
    };
}


export interface ICountryDetail {
    country_name: string;
    country_prefix: string;
    country_code_iso3: string;
    country_code_iso2: string;
}
export interface IPlan {
    id: number;
    uuid: string;
    plan_name: string | null;
    description: string | null;
    is_default: 0 | 1; // 'A' = Active, 'D' = Deleted
    is_trial: 0 | 1 | null;
    trial_period: number | null;
    number_of_agents: number | null;
    free_storage: number;
    per_gb_price: number;
    tollfree_rates: number | 0;
    did_count: number | null;
    tollfree_did_count: number;
    inbound_ratecard_uuid: string | null;
    outbound_ratecard_uuid: string | null;
    sms_rate_card_uuid: string | null;
    mms_rate_card_uuid: string | null;
    fax_rate_card_uuid: string | null;
    call_countries: Array<ICountryDetail> | null;
    sms_countries: Array<ICountryDetail> | [] | null;
    did_countries: Array<ICountryDetail> | [] | null;
    did_number_type: Array<"Local" | "Mobile" | "Toll Free">;
    credits: number;
    cost: string | null;
    free_calls: number;
    free_sms: number;
    licenses: number | null;
    ai_message_rate: number;
    ai_call_rate: number;
    ai_message_free_reply: number | null;
    ai_call_free_minutes: number | null;
    free_outbound_mms: number;
    fax_countries: Array<string> | null;
    free_outbound_fax: number;
    features: FeatureFlags;
    custom_plan: string | null;
    show_on_pricing?: 0 | 1;
    sort_order?: number;
    is_popular?: 0 | 1;
    trial_requires_card?: "Y" | "N";
    pricing_bullets?: string[] | null;
    product_line?: "BUSINESS" | "SUPPORT" | "SELL" | "AI";
    tier?: string | null;
    tier_rank?: number;
    billing_model?: "PER_SEAT" | "POOL" | "QUOTE";
    pool_size?: number | null;
    min_seats?: number;
    status: 'A' | 'D'; // 'A' = Active, 'D' = Deleted
    created_at: Date;
    updated_at: Date;
    deleted_at: Date | null;
}

export interface PlanCreationAttributes extends Optional<IPlan, 'id' | 'uuid' | 'deleted_at' | 'created_at' | 'updated_at' | 'deleted_at'> { }
