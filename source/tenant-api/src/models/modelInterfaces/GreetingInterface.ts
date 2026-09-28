export interface GreetingInterface {
    id: number;
    uuid: string;
    user_uuid: string | null;
    name: string | null;
    filename: string | null;
    duration: number | null;
    size: number | null;
    type: string | null;
    is_default: boolean;
    created_at: Date;
    updated_at: Date;
}

export interface GreetingInterfaceAttributes extends Omit<GreetingInterface, "id" | "created_at" | "updated_at"> { }
