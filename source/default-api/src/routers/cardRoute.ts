import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import auth from "../middlewares/AuthMiddleware";
import CardController from "@/controllers/Card/CardController";
import { addCardValidation, cardListValidation, deleteCardValidation, setCardDefaultValidation } from "@/validators/CardValidator";
import { validate } from "@/middlewares/validator";
import {
    authenticatedUserScope,
    createSecurityActionGuard,
} from "@/middlewares/SecurityActionGuard";
const CardRoute = express.Router();

const Main = new CardController();

const paymentActionGuard = createSecurityActionGuard({
    ruleKey: "payment_action_velocity",
    message: "Too many payment actions.",
    contextBuilder: authenticatedUserScope,
});

CardRoute.post("/list", auth, validate(cardListValidation), catchErrors(Main.cardList));
CardRoute.post("/add", auth, paymentActionGuard, validate(addCardValidation), catchErrors(Main.addCardDetail));
CardRoute.post("/set-default", auth, paymentActionGuard, validate(setCardDefaultValidation), catchErrors(Main.setDefaultCard));
CardRoute.post("/delete", auth, paymentActionGuard, validate(deleteCardValidation), catchErrors(Main.deleteCard));

export default CardRoute;
