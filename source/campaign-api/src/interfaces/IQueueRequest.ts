import { FilterDate } from "./Common";

// 1. Common Utility Interfaces
interface ILabelValue<T = string> {
    label: string;
    value: T;
}

// 2. Schedule & Regional Interfaces
interface IDaySchedule {
    open: boolean;
    start: string;
    end: string;
    is_checked: boolean;
}

interface IActionSchema {
    type: string;
    label: string;
    value: string;
    enabled: boolean;
    personal: boolean;
    type_label?: string;
    value_label?: string;
}

// 3. Forward Call Actions (Settings)
interface IQueueSettings {
    operational_hours: {
        type: string;
        value: {
            monday: IDaySchedule;
            tuesday: IDaySchedule;
            wednesday: IDaySchedule;
            thursday: IDaySchedule;
            friday: IDaySchedule;
            saturday: IDaySchedule;
            sunday: IDaySchedule;
        };
        holidays: any[];
        regional: {
            timezone: ILabelValue<string>;
            time_format: 12 | 24;
            country_code: ILabelValue<string>;
            country: ILabelValue<string>;
        };
        closed_hour_action: IActionSchema;
        holidays_action: IActionSchema;
    };
    recording: {
        on_demand: {
            enabled: boolean;
            recording_on: string;
            recording_Off: string;
        };
        automatic: {
            enabled: boolean;
            label: string;
            value: string;
            recording_on: string;
        };
    };
    display_number: {
        incoming: ILabelValue<boolean>; // As per your labelValueSchema
        masking: {
            type: string;
            label: string;
            value: string;
        };
    };
    wrapup_time: number;
    ring_strategy: {
        value: string;
        leave_room_if_no_agent: boolean;
        max_wait_time: {
            callers: number;
            queue_timeout: number;
            after_max_wait_time: {
                type: string;
                value: string;
                name: string;
            };
        };
    };
    media: {
        welcome: ILabelValue<string> & { enabled: boolean };
        hold: ILabelValue<string> & { enabled: boolean };
        waiting: ILabelValue<string> & { enabled: boolean };
        ring_tone: ILabelValue<string> & { enabled: boolean };
        no_agent_available: ILabelValue<string> & { enabled: boolean };
        all_agent_busy: ILabelValue<string> & { enabled: boolean };
        /* Optional: queues saved before the delay greeting existed have no key. */
        delay?: ILabelValue<string> & { enabled: boolean; interval_seconds: number };
    };
}

// 4. User/Member Interface
interface IUser {
    extension: string;
    name: string;
    email: string;
    profile: any | null;
    role: string;
    user_uuid: string;
    skills?: string[];
}

// 5. Main Create Queue Interface
export interface ICreateQueue {
    name: string;
    extension: string;
    description?: string;
    settings: IQueueSettings;
    members: IUser[];
    systemDisposition?: [Object];
    agentDisposition: [Object];
    script: string;
    manager: IUser;
    site?: object;
    language?: string;
    uuid?: string;
}

export interface IQueueList {
    _id: string; // MongoDB unique ID
    name: string;
    extension: string;
    // settings is nested (from forward_call_actions)
    settings: IQueueSettings;
    // members is an array of objects
    members: IUser[];
    // manager is a single object
    manager: IUser;
    // site is an object (label/value)
    site?: {
        label: string;
        value: string;
    };

    created_at?: Date;
}

export interface IPaginatedQueueList {
    total: number;
    limit: number;
    page: number;
    rows: IQueueList[];
    totalPages: number;
}

export interface IQueueUuId {
    uuid: string;
}

/** POST queue/member/state - a person's seat in every queue of the company. */
export interface IMemberState {
    user_uuid: string;
    extension?: string;
    action: "suspend" | "restore" | "remove";
    reason?: string;
}

export interface IQueueAgentStatus {
    campaign_uuid: string;
    queue_uuid: string;
    status: string;
    state: string;
}

export interface ICallQueueList {
    page: number;
    limit: number;
    sort: {
        key?: string;
        desc?: "ASC" | "DESC";
    };
    filter: any[];
    filter_date: FilterDate;
    search: string;
}

export interface IRoleBasedQueue {
    filters: any[];
}