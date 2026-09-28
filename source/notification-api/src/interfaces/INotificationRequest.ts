export interface INotificationRequest {
    title: string;
    body: string;
    domain: string;
    extension: string;
    callerId: string;
    type: string;
    user?: any;
}

export interface INormalNotificationRequest {
    title: string;
    body: string;
    device_token: string;
    user?: any;
    domain: string;
    extension: string;
    callerId: string;
    type: string;
}

export interface IVoipNotificationPayload {
    domain: string;
    callerId: string;
    extension: string;
    type: string;
};

export interface IEmailSend {
    email: string;
    subject: string;
    body: string;
    template: boolean;
    data: any;
};

export interface ISendgridDetails {
    sendgrid_api_key?: string | null;
    sender_email?: string | null;
    no_reply_email?: string | null;
};

export interface ISendEmailNotificationRequest {
    service_type: 'SENDGRID' | 'SMTP';
    data: {
        to: string;
        subject: string;
        body: any;
        template: boolean;
        data: object;
        template_folder: string;
        smtp_details: object | null;
        sendgrid_details: ISendgridDetails | null;
    };
};

export interface IEmailMessage {
    to: string;
    from: string;
    subject: string;
    text: string;
    html?: string | null; // Optional HTML body
}

export interface IEmailSMTPMessage {
    to: string;
    from: string;
    subject: string;
    html: string | null;
}
