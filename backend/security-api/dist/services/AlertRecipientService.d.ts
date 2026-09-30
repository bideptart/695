export interface SecurityAlertRecipient {
    uuid?: string | null;
    name: string;
    email?: string | null;
    phone?: string | null;
    is_active?: boolean;
    updated_by?: string | null;
    created_at?: string | Date | null;
    updated_at?: string | Date | null;
}
export declare class AlertRecipientService {
    static list(): Promise<SecurityAlertRecipient[]>;
    static save(recipients?: SecurityAlertRecipient[], actorUuid?: string | null): Promise<SecurityAlertRecipient[]>;
    static getSeedRecipients(): SecurityAlertRecipient[];
    private static parseConfiguredRecipients;
    private static ensureSeeded;
    private static normalizeValue;
}
