import { ISendgridDetails } from "@/interfaces/INotificationRequest";
export declare class EmailService {
    static sendGridEmail(to: string, subject: string, body: any, template: boolean, data: object, templateName: string, templateFolder?: string, sendgridDetails?: ISendgridDetails | null): Promise<any>;
    static smtpEmail(to: string, subject: string, body: any, template: boolean, data: object, templateName: string, templateFolder?: string, smtpDetails?: any): Promise<any>;
    static compileTemplate(templatePath: string, data: any): Promise<string>;
}
