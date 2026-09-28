import express from "express";
import { catchErrors } from "@/helpers/responseHelper";
import CustomersController from "@/controllers/Admin/CustomersController";

const customersRoute = express.Router();
const Main = new CustomersController()

customersRoute.post("/list", catchErrors(Main.list));
customersRoute.get("/info/:uuid", catchErrors(Main.info));
customersRoute.post("/upsert", catchErrors(Main.upsert));
customersRoute.post("/invited", catchErrors(Main.invited));
customersRoute.delete("/delete/:uuid", catchErrors(Main.remove));
customersRoute.delete("/delete/invited/:uuid", catchErrors(Main.removeInvited));

export default customersRoute;

