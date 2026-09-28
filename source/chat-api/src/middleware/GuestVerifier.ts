import { Request, NextFunction, Response } from "express";
import { HttpException } from "@/exceptions/HttpException";
import { AuthenticationService } from "@/services/AuthenticationService";
import { RequestWithUser } from "@/RequestWithUser";
import { AuthRepository } from "@/repositories/AuthRepository";

export const GuestVerifier = async (req: Request, res: Response, next: NextFunction): Promise<any> => {
    try {
        const requestWithUser: any = req as RequestWithUser;

        // Check if the user is a guest
        if (requestWithUser.user?.userType === 'guest') {
            // If it's a guest, let them through
            return next();
        }

        // If it's not a guest, send an error message
        return HttpException.showErrorMessage(403, 'Only guest users can join this meeting', res);
    } catch (error) {
        return HttpException.showErrorMessage(401, `${error?.message}`, res);
    }
};
