import Joi from "joi";
export declare const WRAPUP_MODES: readonly ["OPTIONAL", "MANDATORY", "MANDATORY_TIMEOUT", "MANDATORY_FORCED_TIMEOUT", "AGENT_REQUESTED"];
export declare const TIMER_RANGES: {
    readonly preview_time: {
        readonly min: 10;
        readonly max: 300;
    };
    readonly wrapup_time: {
        readonly min: 10;
        readonly max: 1200;
    };
    readonly wait_after_call: {
        readonly min: 0;
        readonly max: 60;
    };
};
export declare const TIMER_DEFAULTS: {
    readonly preview_time: 30;
    readonly wrapup_time: 30;
    readonly wrapup_mode: "MANDATORY_TIMEOUT";
};
export declare const campaignTimerRules: {
    preview_time: Joi.NumberSchema<number>;
    wrapup_time: Joi.NumberSchema<number>;
    wrapup_mode: Joi.StringSchema<string>;
    wait_after_call: Joi.NumberSchema<number>;
};
