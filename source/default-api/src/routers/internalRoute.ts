import express from "express";
import AlertController from "@/controllers/AlertController";
import SecurityAlertBarrier from "@/middlewares/SecurityAlertBarrier";
import { catchErrors } from "@/helpers/responseHelper";
import { validate } from "@/middlewares/validator";
import { ingestAlertEvent, operatorSecurityAlertNotification } from "@/validators/AlertValidator";
import RecordingController from "@/controllers/Recording";
import { PrivateCallAuth } from "@/middlewares/PrivateCallAuth";
import VoicemailProcessController from "@/controllers/VoicemailProcess";
import MissedCallProcessController from "@/controllers/MissedCallProcess";

const internalRoute = express.Router();
const Main = new AlertController();
const Recording = new RecordingController();

internalRoute.post("/notifications/security-alert", SecurityAlertBarrier, validate(operatorSecurityAlertNotification), catchErrors(Main.sendOperatorSecurityAlertNotification));
internalRoute.post("/alerts/ingest", SecurityAlertBarrier, validate(ingestAlertEvent), catchErrors(Main.ingest));

/* Called by the switch after a recording has been uploaded, so the call row
   knows which file is its own. PrivateCallAuth, not customer auth: the switch
   serves every tenant and has no session. */
internalRoute.post("/call-recording", PrivateCallAuth, catchErrors(Recording.attachRecording));

/* Called by the switch's uploader after a voicemail is stored and linked:
   transcribes it (when the mailbox's Voicemail to text switch says so) and
   emails the mailbox owner. Live on api2 as a dist file since 5 Sep 2026;
   in source since 10 Sep 2026. */
internalRoute.post("/voicemail-process", PrivateCallAuth, catchErrors(VoicemailProcessController.process));

/* MCM_PERSON_NOTIFY_V1: the CDR ingester on the switch posts each missed call
   to a person here; the person's own Notifications choices decide delivery.
   See controllers/MissedCallProcess. Staged 15 Sep 2026. */
internalRoute.post("/missed-call", PrivateCallAuth, catchErrors(MissedCallProcessController.process));

export default internalRoute;
