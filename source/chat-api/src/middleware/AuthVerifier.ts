import { Request, NextFunction, Response } from "express";
import { HttpException } from "@/exceptions/HttpException";
import { AuthenticationService } from "@/services/AuthenticationService";
import { RequestWithUser } from "@/RequestWithUser";

export const AuthVerifier = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<any> => {
  try {
    const requestWithUser = req as RequestWithUser;
    let requestedData: object;
    if (req?.url === "/api/v2/auth/get-user-details") {
      requestedData = { ...req.body, create_user: "YES" };
    } else {
      requestedData = { create_user: "NO" };
    }

    const originalUrl = req.originalUrl || "";
//     console.log("AuthVerifier ~ originalUrl:", originalUrl);
    const excludedRoutes = ["/api/v2/meeting/join"];

    const authenticationService =
      await AuthenticationService.callAuthenticationProcess(
        "/v2/verify-token",
        requestedData,
        req,
      );
//     console.log("AuthVerifier ~ authenticationService:", authenticationService);

    if (
      authenticationService?.data?.result?.userType === "guest" &&
      excludedRoutes.includes(originalUrl)
    ) {
      requestWithUser.user = authenticationService?.data?.result;

      next();
    } else if (authenticationService?.data?.result?.userType === "registered") {
      const user: any = {}; //await AuthRepository.getUser(authenticationService?.data?.result?.uuid);

      // If the token is valid, attach the payload to the request object
      requestWithUser.user = user;

      // If valid, pass to the next middleware
      next();
    } else {
      return HttpException.showErrorMessage(
        422,
        "You are not authorized to access this route",
        res,
      );
    }
  } catch (error: any) {
    return HttpException.showErrorMessage(401, `${error?.message}`, res);
  }
};
