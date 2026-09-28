import dotenv from "dotenv";
import { Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { IRequest } from "../interfaces/IRequest";
import Admin from "@/models/Admin/Admin";

dotenv.config();

const adminAuth = async (req: IRequest, res: Response, next: NextFunction): Promise<any> => {
    const jwtSecret = process.env.JWT_SECRET as string;
    try {
        const authHeader = req.headers.authorization;
        const orgHeader = (req.headers['x-org-id']) ? (req.headers['x-org-id']) as string | undefined : null;

        if (authHeader == null) {
            return res.status(401).json({ message: "Authorization header missing" });
        }

        const parts = authHeader.split(" ");
        if (parts.length !== 2 || parts[0] !== "Bearer") {
            return res.status(401).json({ message: "Token format is Bearer <token>" });
        }

        const token = parts[1];

        // Verify the token
        jwt.verify(token, jwtSecret, async (err: any, decoded: any) => {
            if (err) {
                return res.status(401).json({ message: `Unauthorized #1: ${err?.message}` });
            }
            try {
                const { uuid } = decoded;
                const response: any = await Admin.findOne({
                    where: { uuid }
                });
                if (!response) {
                    return res.status(401).json({ message: `Unauthorized #2: Un-authenticate or deleted User` });
                }
                req.auth = orgHeader ? { ...response.toJSON(), org_id: orgHeader } : response
                next();
            } catch (dbErr: any) {
                console.error("Database error:", dbErr);
                return res.status(500).json({ message: `Unauthorized #4: ${dbErr?.message}` });
            }
        });
    } catch (err: any) {
        return res.status(401).json({ message: `Unauthorized #3: ${err?.message}` });
    }
};
export default adminAuth;
