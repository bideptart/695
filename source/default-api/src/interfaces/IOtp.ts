import { Optional } from "sequelize";

export interface IOtp {
    id: number;
    otp_receiver: string;
    device_id: string;
    otp: string;
    verified: number;
    login_attempt: number;
    expiry_time: Date;
    blocked_until: Date | null;
    last_attempt_at: Date | null;

}

// Define the optional attributes for creating records
export interface IOtpCreationAttributes extends Optional<IOtp, "id" | "otp"> { }
