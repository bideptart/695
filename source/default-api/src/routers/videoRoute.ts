import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import auth from "@/middlewares/AuthMiddleware";
import { VideoController } from "@/controllers/VideoController";
import { validate } from "@/middlewares/validator";
import { hashDecodeUserInfoValidation } from "@/validators/VideoValidator";
import { PrivateCallAuth } from "@/middlewares/PrivateCallAuth";
import { RateLimit } from "@/middlewares/RateLimit";

const videoRoute = express.Router();

const {
    ongoingVideoStatus,
    prosodyEvents,
    saveRecording,
    saveVideoFeedback,
    meetingSharedVideo,
    meetingSharedVideoList,
    hashDecodeUserInfo,
} = new VideoController();

/** Video Routes **/
videoRoute.post("/get-event", PrivateCallAuth, catchErrors(ongoingVideoStatus)); // Might be not used.
videoRoute.post("/prosody/events", catchErrors(prosodyEvents));
videoRoute.post("/save-recording", catchErrors(saveRecording));
videoRoute.post("/meeting/feedback/save", RateLimit, catchErrors(saveVideoFeedback));
videoRoute.post("/meeting/shared-video", auth, catchErrors(meetingSharedVideo));
videoRoute.get("/meeting/shared-video-list", auth, catchErrors(meetingSharedVideoList));
videoRoute.post("/meeting/hash/decode", RateLimit, validate(hashDecodeUserInfoValidation), catchErrors(hashDecodeUserInfo));

export default videoRoute;
