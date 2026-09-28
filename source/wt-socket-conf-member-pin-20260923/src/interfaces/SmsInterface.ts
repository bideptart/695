export interface SMSDoc {
    from: string;
    didNumber: string;
    extension: string[];
    domain: string;
    message: string;
}

export interface UpdateInboundSMSCountNew {
    from: string;
    to: string;
    domain: string;
    extension: string;
    uuid: string;
}

export interface IDeleteNotification {
    id: Array<string>;
    uuid: string;
}
