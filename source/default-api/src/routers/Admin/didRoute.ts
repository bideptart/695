import express from "express";
import { catchErrors } from "@/helpers/responseHelper";
import DidController from "@/controllers/Admin/DidController";
import { validate } from "@/middlewares/validator";
import { actionDidValidator, addDidValidator, didUnassignedValidator, didUploadValidator } from "@/validators/DIDValidator";
import { upload } from "@/middlewares/upload";
import adminAuth from "@/middlewares/AdminMiddleware";

const didRoute = express.Router();
const Main = new DidController()

didRoute.post("/list",adminAuth, catchErrors(Main.list));
didRoute.get("/list/:company_uuid", catchErrors(Main.companyDidList));
// didRoute.post("/upsert/:uuid?", catchErrors(Main.upsert));
didRoute.delete("/delete/:uuid", catchErrors(Main.remove));
didRoute.post("/package/add", catchErrors(Main.addPackage));
didRoute.put("/package/update/:uuid", catchErrors(Main.updatePackage));
didRoute.post("/package/list", catchErrors(Main.listPackage));
didRoute.put("/package/status/:uuid", catchErrors(Main.updatePackageStatus));
didRoute.post("/package/is_exists", catchErrors(Main.isExistDIDCost));
didRoute.post("/add-did-country", catchErrors(Main.addDidCountry));
didRoute.post("/update-did-country", catchErrors(Main.updateDidCountry));
didRoute.post("/country-list-V2", catchErrors(Main.getDidCountryV2));
didRoute.post("/countries/list", catchErrors(Main.getCountryList));
didRoute.delete("/country/remove/:uuid", catchErrors(Main.removeDidCountry));
didRoute.post("/add", adminAuth, validate(addDidValidator), catchErrors(Main.addDID));
// didRoute.post("/upload", upload.single('file'), validate(didUploadValidator), catchErrors(Main.uploadDID));
didRoute.post("/unassigned/list", validate(didUnassignedValidator), catchErrors(Main.unassignedDIDList));
didRoute.post("/action/:uuid", validate(actionDidValidator), catchErrors(Main.actionDID));
didRoute.post("/released-number-list", catchErrors(Main.releasedNumberList));

// Number stock (ucaas.in only) - see DidController.getInventoryLevels for why.
didRoute.get("/inventory/levels", adminAuth, catchErrors(Main.getInventoryLevels));
didRoute.get("/inventory/list", adminAuth, catchErrors(Main.getInventoryList));

export default didRoute;

