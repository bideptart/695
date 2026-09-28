import express from "express";
import { catchErrors } from "@/helpers/responseHelper";
import { MeetingController } from "@/controllers/Admin/MeetingController";
import { validate } from "@/middlewares/validator";
import { meetingListAdmin } from "@/validators/MeetingValidator";

const meetRoute = express.Router();
const Main = new MeetingController()

meetRoute.post("/listing", validate(meetingListAdmin), catchErrors(Main.list));
meetRoute.get("/dashboard", catchErrors(Main.dashboard));
// meetRoute.delete("/delete/:uuid", catchErrors(Main.remove));

export default meetRoute;

