import express from "express";
import { catchErrors } from "../../helpers/responseHelper";
import UserController from "@/controllers/Admin/UserController";
import { validate } from "@/middlewares/validator";
import { assignDidToUserValidator } from "@/validators/UserValidator";


const userRoute = express.Router();
const Main = new UserController()


//admin/user
userRoute.post("/add-member/:company_uuid", catchErrors(Main.addMember));
userRoute.post("/role-list", catchErrors(Main.roleList));
userRoute.post("/assign-did", validate(assignDidToUserValidator), catchErrors(Main.assignDidNumberToUser));



export default userRoute;
