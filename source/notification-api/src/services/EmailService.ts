import secret from "@/config/secret";
import { IEmailMessage, IEmailSMTPMessage, ISendgridDetails } from "@/interfaces/INotificationRequest";
import { MailService } from "@sendgrid/mail";
import handlebars from "handlebars";
import path from "path";
import fs from "fs";
import { getTransporter } from "./mailer";

export class EmailService {
    public static async sendGridEmail(to: string, subject: string, body: any, template: boolean, data: object, templateName: string, templateFolder: string = null, sendgridDetails: ISendgridDetails | null = null): Promise<any> {
        try {
            const isUcaaS = templateFolder?.trim().toLowerCase() === "ucaas";
            console.log("sendGridEmail isUcaaS==>", isUcaaS);

            const sendgridApiKey = String(((isUcaaS && sendgridDetails?.sendgrid_api_key) ? sendgridDetails.sendgrid_api_key : secret.SENDGRID_SECRET) ?? "").trim();
            const sendgridFrom = String(((isUcaaS && sendgridDetails?.sender_email) ? sendgridDetails.sender_email : secret.SENDGRID_FROM) ?? "").trim();

            if (!sendgridApiKey) {
                throw new Error(isUcaaS ? "Missing UcaaS SendGrid API key." : "Missing SendGrid API key.");
            }
            if (!sendgridFrom) {
                throw new Error(isUcaaS ? "Missing UcaaS SendGrid sender email." : "Missing SendGrid sender email.");
            }

            const sendgridClient = new MailService();
            sendgridClient.setApiKey(sendgridApiKey);

            if (template) {
                const templatePath = (templateFolder) ? path.resolve(__dirname, `../templates/${templateFolder}/${templateName}.html`) : path.resolve(__dirname, `../templates/${templateName}.html`);

                console.log("Template Path==>", templatePath);
                // Compile the template with dynamic data
                const htmlContent = await this.compileTemplate(templatePath, data);

                const emailPayload: IEmailMessage = {
                    to: to,
                    // to: 'ajay.kumar@capanicus.com',
                    from: sendgridFrom, // Sender's email
                    subject: subject,
                    text: htmlContent,
                    html: htmlContent || undefined,
                };

                const response = await sendgridClient.send(emailPayload);

                return { status: `${response[0]?.statusCode}`, body: `${response[0]?.body}` };
            } else {
                const emailPayload: IEmailMessage = {
                    to: to,
                    // to: 'ajay.kumar@capanicus.com',
                    from: sendgridFrom, // Sender's email
                    subject: subject,
                    text: body,
                    html: body || undefined,
                };

                const response = await sendgridClient.send(emailPayload);

                return { status: `${response[0]?.statusCode}`, body: `${response[0]?.body}` };
            }
        } catch (error) {
            console.error(`Error sending email: ${error?.message}`);
            return false;
        }
    };

    public static async smtpEmail(to: string, subject: string, body: any, template: boolean, data: object, templateName: string, templateFolder: string = null, smtpDetails: any = null): Promise<any> {
        try {
            // EMAIL_PROVIDER=SENDGRID routes SMTP requests through SendGrid.
            if (process.env.EMAIL_PROVIDER === 'SENDGRID') {
                return await this.sendGridEmail(to, subject, body, template, data, templateName, templateFolder, null);
            }
            // console.log('[smtpEmail] Starting SMTP email send...');
            // console.log('Email details:', {
            //     to,
            //     subject,
            //     template,
            //     templateName,
            //     templateFolder,
            // });

            // Log SMTP config (hide sensitive info if needed)
            // console.log('SMTP Configuration:', {
            //     host: secret.SMTP_HOST,
            //     port: Number(secret.SMTP_PORT),
            //     user: secret.SMTP_USERNAME,
            //     pass: secret.SMTP_PASSWORD ? secret.SMTP_PASSWORD : 'MISSING',
            //     from: secret.SMTP_FROM,
            // });

            const isUcaaS = templateFolder?.trim().toLowerCase() === "ucaas";
            console.log("isUcaaS==>", isUcaaS);

            // Create transporter
            // const transporter = nodemailer.createTransport({
            //     host: secret.SMTP_HOST,
            //     port: Number(secret.SMTP_PORT),
            //     secure: false,
            //     auth: {
            //         user: isUcaaS
            //             ? secret.SMTP_USERNAME_UCASS
            //             : secret.SMTP_USERNAME,
            //         pass: isUcaaS
            //             ? secret.SMTP_PASSWORD_UCASS
            //             : secret.SMTP_PASSWORD,
            //     },
            //     // tls: {
            //     //     rejectUnauthorized: false,
            //     // }
            // } as SMTPTransport.Options);

            console.log("🚀 ~ EmailService ~ smtpEmail ~ isUcaaS:", isUcaaS)
            // console.log("🚀 ~ EmailService ~ smtpEmail ~ smtpDetails:", smtpDetails)
            const transporter = getTransporter(isUcaaS, smtpDetails);
            // console.log("🚀 ~ EmailService ~ smtpEmail ~ transporter:", transporter)

            // console.log('[smtpEmail] Transporter created successfully.');

            // Verify transporter connection
            try {
                console.log('Verifying SMTP connection...');
                //  await transporter.verify();
                // console.log('SMTP connection verified.');
            } catch (verifyErr: any) {
                // console.error('SMTP connection verification failed:', verifyErr.message);
                throw new Error(`SMTP connection failed: ${verifyErr.message}`);
            }

            // Handle templated emails
            if (template) {
                // console.log('[smtpEmail] Using template...');
                const templatePath = templateFolder
                    ? path.resolve(__dirname, `../templates/${templateFolder}/${templateName}.html`)
                    : path.resolve(__dirname, `../templates/${templateName}.html`);

                // console.log('Template path resolved to:', templatePath);

                const htmlContent = await this.compileTemplate(templatePath, data);

                let finalHtml = htmlContent;
                // 👉 Attach header & footer ONLY if NOT ucass
                if (!isUcaaS) {
                    const headerPath = path.resolve(__dirname, `../templates/layouts/header.html`);
                    const footerPath = path.resolve(__dirname, `../templates/layouts/footer.html`);

                    const headerHtml = await this.compileTemplate(headerPath, data);
                    const footerHtml = await this.compileTemplate(footerPath, data);

                    finalHtml = `${headerHtml}${htmlContent}${footerHtml}`;
                }
                try {
                    const emailPayload: IEmailSMTPMessage = {
                        to,
                        /* from: isUcaaS ? secret.SMTP_FROM_UCASS : secret.SMTP_FROM, */
                        from: isUcaaS ? smtpDetails?.sender_email : secret.SMTP_FROM,
                        subject,
                        html: finalHtml || undefined,
                    };

                    // console.log('Sending templated email with payload:', {
                    //     to: emailPayload.to,
                    //     subject: emailPayload.subject,
                    // });

                    const response = await transporter.sendMail(emailPayload);
                    // console.log('Email sent successfully:', response);
                    return { status: 200, body: `${response?.response}` };
                } catch (error: any) {
                    console.error(`Error sending templated email: ${error?.message}`);
                    return false;
                }
            } else {
                // Handle plain body emails
                // console.log('[smtpEmail] Sending plain (non-template) email...');
                try {
                    const emailPayload: IEmailSMTPMessage = {
                        to,
                        /* from: isUcaaS ? secret.SMTP_FROM_UCASS : secret.SMTP_FROM, */
                        from: isUcaaS ? smtpDetails?.sender_email : secret.SMTP_FROM,
                        subject,
                        html: body || undefined,
                    };

                    // console.log('Sending email with payload:', {
                    //     to: emailPayload.to,
                    //     subject: emailPayload.subject,
                    // });

                    const response = await transporter.sendMail(emailPayload);
                    console.log('Email sent successfully:', response);
                    return { status: 200, body: `${response?.response}` };
                } catch (error: any) {
                    console.error(`Error sending plain email: ${error?.message}`);
                    return false;
                }
            }
        } catch (error: any) {
            console.error('[smtpEmail] Fatal error:', error.message);
            console.error('Stack trace:', error.stack);
            return false;
        }
    }


    public static async compileTemplate(templatePath: string, data: any): Promise<string> {
        if (!fs.existsSync(templatePath)) {
            throw new Error(`Email template not found: ${templatePath}`);
        }

        const templateSource = fs.readFileSync(templatePath, "utf-8");
        const template = handlebars.compile(templateSource);
        return template(data);
    };
}
