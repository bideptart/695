export interface IvrInterface {
    id: number;
    uuid: string;
    created_by: string;
    name: string | null;
    greetings: string | null;
    settings: string | null;
    greeting_short: string | null;
    invalid_sound: string | null;
    no_input_sound: string | null;
    max_failures: number | null;
    max_timeouts: number | null;
    timeout_limit: number | null;
    exec_on_max_failures: string | null;
    exec_on_max_timeouts: string | null;
    ivr_option: JSON | null;
    generic_keys: string | null;
    language: string | null;
    site: string | null;
    did_number: string | null;
    extension: string | null;
    created_at: Date;
    updated_at: Date;
}

export interface IvrInterfaceAttributes extends Omit<IvrInterface, "id" | "created_at" | "updated_at" | "did_number"> { }
