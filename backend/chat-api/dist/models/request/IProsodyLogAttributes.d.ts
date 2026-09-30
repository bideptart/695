export interface IProsodyLogAttributes {
    _id?: string;
    event_type: string;
    room: string;
    jid: string;
    body: Record<string, any> | any[];
    createdAt: Date;
    updatedAt: Date;
}
