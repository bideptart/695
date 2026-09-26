"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const VideoController_1 = require("../controllers/VideoController");
const validator_1 = require("../middlewares/validator");
const VideoValidator_1 = require("../validators/VideoValidator");
const PrivateCallAuth_1 = require("../middlewares/PrivateCallAuth");
const RateLimit_1 = require("../middlewares/RateLimit");
const videoRoute = express_1.default.Router();
const { ongoingVideoStatus, prosodyEvents, saveRecording, saveVideoFeedback, meetingSharedVideo, meetingSharedVideoList, hashDecodeUserInfo, } = new VideoController_1.VideoController();
/** Video Routes **/
videoRoute.post("/get-event", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(ongoingVideoStatus)); // Might be not used.
videoRoute.post("/prosody/events", (0, responseHelper_1.catchErrors)(prosodyEvents));
videoRoute.post("/save-recording", (0, responseHelper_1.catchErrors)(saveRecording));
videoRoute.post("/meeting/feedback/save", RateLimit_1.RateLimit, (0, responseHelper_1.catchErrors)(saveVideoFeedback));
videoRoute.post("/meeting/shared-video", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(meetingSharedVideo));
videoRoute.get("/meeting/shared-video-list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(meetingSharedVideoList));
videoRoute.post("/meeting/hash/decode", RateLimit_1.RateLimit, (0, validator_1.validate)(VideoValidator_1.hashDecodeUserInfoValidation), (0, responseHelper_1.catchErrors)(hashDecodeUserInfo));
exports.default = videoRoute;
