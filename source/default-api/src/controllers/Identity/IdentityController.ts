import { Request, Response } from "express";
import BaseController from "../BaseController";
import axios, { AxiosResponse } from "axios";
import { findDID, findDidNumber, HTTP_AGENT, placeDidOrder, addTrunk, releaseDidNumber, WW_HEADER2, callDidwwGetRequest } from "../../helpers/didHelper";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import { DID_WW_URL } from "@/config/wwConfig";
import { Logger } from "@/utils/logger";
import Identity from "@/models/Identity/IdentityModel";
import { request } from "http";
import * as path from "path";
import * as fs from "fs";
import CommonHelper from "@/helpers/CommonHelper";
import FormData from "form-data";
import IdentityProof from "@/models/Identity/IdentityProofModel";
import DIDNumber from "@/models/DIDNumber";
import { paginate } from "@/utils/paginate";
import { IQuery } from "@/interfaces/IQuery";
import { literal, Op } from "sequelize";
import IdentityAddress from "@/models/Identity/IdentityAddressModel";
import DidAddressVerification from "@/models/Identity/didAdressVerificationModel";
import { callDidwwRequestWholeSaleApi } from "@/helpers/DidwwHelper";
import { valid } from "joi";
import WholesaleApiLog from "@/models/WholesaleApiLog";
import { getString } from "@/utils/request";
interface DIDGroup {
    id: string;
    type: string;
    attributes: {
        country_name: string;
        area_code: string;
        setup_price: string;
        monthly_price: string;
    };
}

interface DIDResponse {
    data: DIDGroup[];
}

const identityProofStorageDir = path.resolve(process.cwd(), "storage");

const appendIdentityProofFiles = (
    formData: FormData,
    fieldName: string,
    files: any[],
): void => {
    for (const file of files) {
        formData.append(fieldName, fs.createReadStream(file.path), {
            filename: file.originalname,
            contentType: file.mimetype,
            knownLength: file.size,
        });
    }
};

const persistIdentityProofFile = async (file: any): Promise<string> => {
    await fs.promises.mkdir(identityProofStorageDir, { recursive: true });

    const fileExtension = path.extname(
        String(file?.filename || file?.path || "").toLowerCase(),
    );
    const fileName = `${await CommonHelper.generateUUID()}${fileExtension}`;
    const destinationPath = path.join(identityProofStorageDir, fileName);

    await fs.promises.rename(file.path, destinationPath);
    return fileName;
};

const cleanupTemporaryIdentityProofFiles = async (files: any[]): Promise<void> => {
    await Promise.allSettled(
        files.map(async (file) => {
            const temporaryPath = String(file?.path || "");
            if (!temporaryPath) {
                return;
            }

            try {
                await fs.promises.unlink(temporaryPath);
            } catch (error: any) {
                if (error?.code !== "ENOENT") {
                    console.error(
                        `Failed to remove temporary identity proof ${temporaryPath}:`,
                        error?.message,
                    );
                }
            }
        }),
    );
};

export default class IdentityController extends BaseController {
    constructor() {
        super();
        /* Routers hand these methods to Express unbound, so anything reaching
           `this` throws at request time. Bind once here. */
        const proto = Object.getPrototypeOf(this);
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === "constructor") continue;
            const fn = (this as any)[name];
            if (typeof fn === "function") (this as any)[name] = fn.bind(this);
        }
    }


    public async didRequirements(req: IRequest, res: Response): Promise<any> {
        try {


            const response = await callDidwwRequestWholeSaleApi(
                `did/requirements`,
                { type: "registration" },
            );
            // const data = [];
            // data.push({
            //     data: response?.data?.data,
            //     CountryData: response?.data?.countryData,
            //     groupTypeData: response?.data?.groupTypeData
            // });
            const rows = { data: response?.data, CountryData: response?.countryData, groupTypeData: response?.groupTypeData }
            return super.sendSuccess(res, "DID Requirements fetched successfully", { rows });


        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message || 'Unknown Axios error';
                console.error("Axios Error (didRequirements):", status, data);
                return super.sendError(res, `Axios Error: ${JSON.stringify(data)}`);
            }

            console.error("Unhandled Error (didRequirements):", error);
            return super.sendError(res, error.message || "Unhandled error occurred while didRequirements.");
        }
    }
    public async getProofTypes(req: IRequest, res: Response): Promise<any> {
        try {
            const requestData = req.body;

            const response = await callDidwwRequestWholeSaleApi(
                `did/proof/types`,
                { type: requestData?.type },
            );
            return super.sendSuccess(res, "Proof types fetched successfully", { rows: response?.data });


        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message || 'Unknown Axios error';
                console.error("Axios Error (list):", status, data);
                return super.sendError(res, `Axios Error: ${JSON.stringify(data)}`);
            }

            console.error("Unhandled Error (getProofTypes):", error);
            return super.sendError(res, error.message || "Unhandled error occurred while getProofTypes.");
        }
    }


    public async identityList(req: IRequest, res: Response): Promise<any> {
        try {
            const requestData = req.body;
            const { uuid: user_uuid } = req.auth as IAuth;
            const { search, search_filters, sort, sort_col = "id", sort_dir = "DESC", length = "10", page = "1", } = requestData;
            const limit = parseInt(length, 10) || 10;
            const currentPage = parseInt(page, 10) || 1;
            const offset = (parseInt(page, 25) - 1) * limit;


            let filterUUID = null;
            if (Array.isArray(search_filters) && search_filters.length > 0) {
                filterUUID = search_filters[0]?.uuid || null;
            }
            const queryOptions = {
                where: {
                    user_uuid,
                    ...(filterUUID && { uuid: filterUUID }),
                    ...(search && { name: { [Op.like]: `%${search}%` } }),
                },
                attributes: {
                    exclude: ["id", "updated_at", "user_id"],
                    include: [
                        [
                            literal(
                                `(SELECT COUNT(*) FROM identity_address ia WHERE ia.identity_id = Identity.identity_id)`
                            ),
                            "address_count",
                        ],
                        [
                            literal(
                                `(SELECT COUNT(*) FROM identity_proofs ip WHERE ip.identity_id = Identity.identity_id)`
                            ),
                            "proof_count",
                        ],
                    ],

                },
                include: [
                    {
                        model: IdentityProof,
                        as: "identity_proof",
                        attributes: {
                            exclude: [
                                "id",
                                "updated_at",
                                "user_id",
                                "identity_id",
                                "type",
                            ],
                        },
                        where: { proof_of: "identity" },
                        required: false,
                    },
                    {
                        model: IdentityProof,
                        as: "identity_supporting_document",
                        attributes: {
                            exclude: ["id", "updated_at", "user_id", "identity_id"],
                        },
                        where: { proof_of: "supporting_document" },
                        required: false,
                    },
                ],
                limit,
                offset,
                order: sort_col ? [[sort_col, sort_dir]] : [],
            } as IQuery;

            const identityList = await Identity.findAndCountAll(queryOptions)
            return super.sendSuccess(
                res,
                "Success",
                await paginate(req, identityList, { limit, page: currentPage }),
                200
            );




        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message || 'Unknown Axios error';
                console.error("Axios Error (list):", status, data);
                return super.sendError(res, `Axios Error: ${JSON.stringify(data)}`);
            }

            console.error("Unhandled Error (identityList):", error);
            return super.sendError(res, error.message || "Unhandled error occurred while identityList.");
        }
    }
    public async identityAddressList(req: IRequest, res: Response): Promise<any> {
        try {
            const requestData = req.body;
            const { uuid: user_uuid } = req.auth as IAuth;
            const { search, search_filters, sort, sort_col = "id", sort_dir = "DESC", length = "10", page = "1", } = requestData;
            const limit = parseInt(length, 10) || 10;
            const currentPage = parseInt(page, 10) || 1;
            const offset = (parseInt(page, 25) - 1) * limit;


            let filterUUID = null;
            if (Array.isArray(search_filters) && search_filters.length > 0) {
                filterUUID = search_filters[0]?.uuid || null;
            }
            const queryOptions = {
                where: {
                    user_uuid,
                    ...(filterUUID && { uuid: filterUUID }),
                    ...(search && { name: { [Op.like]: `%${search}%` } }),
                },
                attributes: [
                    "uuid",
                    "user_uuid",
                    "address_id",
                    "address",
                    "identity_id"
                ],
                include: [
                    {
                        model: IdentityProof,
                        as: "address_proof",
                        attributes: [
                            "uuid",
                            "created_at",
                            "proof_type_id",
                            "proof_id",
                            "encrypted_file_id",
                            "proof_name",
                            "filename",
                        ],
                        where: { proof_of: 'address' },
                        required: false
                    },
                ],
                limit,
                offset,
                order: sort_col ? [[sort_col, sort_dir]] : [],
            } as IQuery;

            const identityAddressList = await IdentityAddress.findAndCountAll(queryOptions)
            return super.sendSuccess(
                res,
                "Success",
                await paginate(req, identityAddressList, { limit, page: currentPage }),
                200
            );

        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message || 'Unknown Axios error';
                console.error("Axios Error (list):", status, data);
                return super.sendError(res, `Axios Error: ${JSON.stringify(data)}`);
            }

            console.error("Unhandled Error (identityAddressList):", error);
            return super.sendError(res, error.message || "Unhandled error occurred while identityAddressList.");
        }
    }


    //firstone
    public async identityCreate(req: IRequest, res: Response): Promise<any> {
        try {
            const requestData = req.body;

            const { uuid: user_uuid } = req.auth as IAuth;

            const response = await callDidwwRequestWholeSaleApi(
                `identity/add`,
                { ...requestData },
            );

            const result = response?.data[0];

            const IdentityCreate = await Identity.create({
                identity: requestData, user_uuid: user_uuid, identity_id: result?.uuid, identity_type: requestData?.type
            });

            return super.sendSuccess(res, "identity created successfully", { rows: IdentityCreate });
        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message || 'Unknown Axios error';
                console.error("Axios Error (identity create):", status, data);
                //return super.sendError(res, `Axios Error: ${JSON.stringify(data)}`);
                return super.sendError(res, `Axios Error Wholesale: ${error.response?.data?.data[0].msg}`);
            }

            console.error("Unhandled Error (identityCreate):", error);
            return super.sendError(res, error.message || "Unhandled error occurred while identityCreate.");
        }
    }
    public async identityUpdate(req: IRequest, res: Response): Promise<any> {
        try {
            const requestData = req.body;

            const { uuid, ...restpayload } = requestData;

            const { uuid: user_uuid } = req.auth as IAuth;

            if (!uuid) {
                return super.sendError(res, "Please provide uuid")
            }
            const identityExist = await Identity.findOne({ where: { identity_id: uuid } });
            if (!identityExist) {
                return super.sendError(res, "The provided identity ID does not exist.");
            }

            const response = await callDidwwRequestWholeSaleApi(
                `identity/update`,
                { ...requestData },
            );

            const updateResponse = await identityExist.update({ identity: restpayload });

            return super.sendSuccess(res, "identity updated successfully", { rows: updateResponse });
        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message || 'Unknown Axios error';
                console.error("Axios Error (identityUpdate):", status, data);
                // return super.sendError(res, `Axios Error: ${JSON.stringify(data)}`);
                return super.sendError(res, `Axios Error Wholesale: ${error.response?.data?.data[0].msg}`);
            }

            console.error("Unhandled Error (identityUpdate):", error);
            return super.sendError(res, error.message || "Unhandled error occurred while identityUpdate.");
        }
    }

    public async identityDelete(req: IRequest, res: Response): Promise<any> {
        try {

            const { identity_id } = req.params;
            const result = await Identity.findOne({
                where: { identity_id },
            });

            if (result) {
                const linkedDidCount = await DIDNumber.count({
                    where: {
                        identity_id
                    },
                });

                if (!linkedDidCount) {
                    let responseStatus = 200;
                    if (result.identity_id) {
                        const response = await callDidwwRequestWholeSaleApi(`identity/delete`, { identity_id });
                        responseStatus = response.status;
                    }
                    if (responseStatus == 200) {
                        await result.destroy();//identity delete

                        await IdentityAddress.destroy({
                            where: { identity_id }
                        });


                        const getIdentityProof = await IdentityProof.findAll({
                            where: { identity_id },
                        });

                        for (const proof of getIdentityProof) {
                            let FileName = `storage/${proof.filename}`;

                            fs.unlink(FileName, (err) => {
                                if (err) {
                                    console.error("Error deleting file:", err);
                                    return;
                                }
                            });

                            await proof.destroy();
                        }

                        return super.sendSuccess(res, "Identity deleted successfully")
                    } else {
                        return super.sendError(res, "something went wrong")
                    }

                } else {
                    return super.sendError(res, "This identity is currently linked to DID number and therefore cannot be deleted")
                }
            } else {
                return super.sendError(res, "Invalid identity_id")
            }
        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message || 'Unknown Axios error';
                console.error("Axios Error (identityDelete):", status, data);
                return super.sendError(res, `Axios Error Wholesale: ${error.response?.data?.data[0].msg}`);
            }

            console.error("Unhandled Error (identityDelete):", error);
            return super.sendError(res, error.message || "Unhandled error occurred while identityDelete.");
        }
    }
    public async identityAddressDelete(req: IRequest, res: Response): Promise<any> {
        try {

            const { address_id } = req.params;
            const result = await IdentityAddress.findOne({
                where: { address_id },
            });

            if (result) {
                const linkedDidCount = await DIDNumber.count({
                    where: {
                        identity_address_id: address_id
                    },
                });

                if (!linkedDidCount) {


                    let responseStatus = 200;
                    if (result.identity_id) {



                        const response = await callDidwwRequestWholeSaleApi(
                            `identity/address/delete`,
                            { uuid: address_id },
                        );


                        responseStatus = response.status;
                    }
                    if (responseStatus == 200) {
                        await result.destroy();


                        const getIdentityProof = await IdentityProof.findAll({
                            where: { address_id, proof_of: "address" },
                        });

                        for (const proof of getIdentityProof) {
                            let FileName = `storage/${proof.filename}`;

                            fs.unlink(FileName, (err) => {
                                if (err) {
                                    console.error("Error deleting file:", err);
                                    return;
                                }
                            });

                            await proof.destroy();
                        }

                        return super.sendSuccess(res, "Identity deleted successfully")
                    } else {
                        return super.sendError(res, "Error in deleting remote api")
                    }

                } else {
                    return super.sendError(res, "This identity is currently linked to DID number and therefore cannot be deleted")
                }
            } else {
                return super.sendError(res, "Invalid identity_id")
            }
        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message || 'Unknown Axios error';
                console.error("Axios Error (identityUpdate):", status, data);
                return super.sendError(res, `Axios Error: ${JSON.stringify(data)}`);
            }

            console.error("Unhandled Error (identityUpdate):", error);
            return super.sendError(res, error.message || "Unhandled error occurred while identityUpdate.");
        }
    }
    public async identityAddressCreate(req: IRequest, res: Response): Promise<any> {
        try {
            const { identity_id, ...addressData } = req.body;
            const { uuid: user_uuid } = req.auth as IAuth;

            if (!identity_id) {
                return super.sendError(res, "Plese provide identity id.");
            }

            const identityExist = await Identity.findOne({ where: { identity_id } });
            if (!identityExist) {
                return super.sendError(res, "The provided identity ID does not exist.");
            }



            const response = await callDidwwRequestWholeSaleApi(
                `identity/address/add`,
                { ...req.body },
            );


            // ----------------------------------------------------
            // Create in local DB ONLY IF STATUS == 200
            // ----------------------------------------------------
            if (response.status === 200) {
                // Extract UUID safely (response is NOT an array)
                const responseObj = response.data[0];

                const addressCreate = await IdentityAddress.create({
                    identity_id,
                    address_id: responseObj.uuid,
                    user_uuid,
                    address: addressData
                });

                return super.sendSuccess(res, "Address created successfully", { rows: addressCreate });
            }
            return super.sendError(res, "Address creation failed on remote API.");

        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message || 'Unknown Axios error';
                console.error("Axios Error:", status, data);
                return super.sendError(res, `Axios Error: ${JSON.stringify(data)}`);
            }

            console.error("Unhandled Error:", error);
            return super.sendError(res, error.message || "Unhandled error occurred while identityAddressCreate.");
        }
    }
    public async identityAddressUpdate(req: IRequest, res: Response): Promise<any> {
        try {
            const { identity_id, address_id, ...addressData } = req.body;
            const { uuid: user_uuid } = req.auth as IAuth;

            if (!identity_id || !address_id) {
                return super.sendError(res, "Please provide identity_id and address_id.");
            }

            // Check identity exists
            const identityExist = await Identity.findOne({ where: { identity_id } });
            if (!identityExist) {
                return super.sendError(res, "The provided identity ID does not exist.");
            }

            // Check address exists locally
            const identityAddressExist = await IdentityAddress.findOne({ where: { address_id } });
            if (!identityAddressExist) {
                return super.sendError(res, "The provided address ID does not exist.");
            }

            // Payload expected by API
            const payload = {
                uuid: address_id,
                identity_id,
                ...addressData
            };

            // Call Remote UPDATE API
            const response = await callDidwwRequestWholeSaleApi(
                `identity/address/update`,
                payload
            );


            // Update ONLY if success
            if (response.status === 200) {
                const updatedEntity = await identityAddressExist.update({
                    address: addressData
                });

                //assign address again
                const adress_verifications = await DidAddressVerification.findOne({ where: { identity_address_id: identityAddressExist.address_id } });
                // if (adress_verifications) {
                //     const idController = new IdentityController();
                //     const result = await idController.assignDidToIdentityCommon({
                //         did_id: adress_verifications.did_id,
                //         did_number: adress_verifications.did_number,
                //         identity_id: adress_verifications.identity_id,
                //         address_id: adress_verifications.identity_address_id,
                //         user_uuid,
                //     });
                //     return super.sendSuccess(res, "Identity assigned successfully", {
                //         rows: result
                //     });
                // }

                return super.sendSuccess(res, "Address updated successfully", {
                    rows: updatedEntity
                });
            }

            return super.sendError(res, "Remote API update failed.");

        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message;
                console.error("Axios Error:", status, data);
                // return super.sendError(res, `Axios Error: ${JSON.stringify(data)}`);
                return super.sendError(res, `Axios Error Wholesale: ${error.response?.data?.data[0].msg}`);
            }

            console.error("Unhandled Error:", error);
            return super.sendError(res, error.message || "Unhandled error occurred while identityAddressUpdate.");
        }
    }


    public async uploadDidIdentityProof(req: IRequest, res: Response): Promise<any> {
        const files: any[] = Array.isArray((req as any).files)
            ? (req as any).files
            : [];

        try {

            const { uuid: user_uuid } = req.auth as IAuth;
            const { identity_id, proof_type_id, type } = req.body;

            if (!Array.isArray(proof_type_id)) {
                return super.sendError(res, "proof_type_id must be an array.");
            }
            if (!files || files.length === 0) {
                return super.sendError(res, "Please upload identity proof");
            }
            if (proof_type_id.length !== files.length) {
                return super.sendError(res, "Each identity proof requires one proof_type_id.");
            }
            if (!type) {
                return super.sendError(res, "Please provide type ");
            }
            const statusValue = getString(type);
            const validTypes = ['identity', 'address'];
            if (!validTypes.includes(statusValue)) {
                return super.sendError(res, `Invalid type. Please select 'identity' or 'address'.`);
            }

            const identity = await Identity.findOne({ where: { identity_id } });
            if (!identity) {
                return super.sendError(res, `The provided identity ID does not exist.`);
            }
            // ✅ Build multipart form
            const formData = new FormData();
            formData.append("identity_id", identity_id);
            // ✅ Append proof_type_id[] correctly
            proof_type_id.forEach((idVal: any) => {
                formData.append("proof_type_id[]", idVal);
            });

            appendIdentityProofFiles(formData, "identity_proof", files);



            const addressProofResponse = await callDidwwRequestWholeSaleApi(
                `identity/upload/proof`,
                formData,
                'post',
                formData.getHeaders()
            );

            const uploadedProofs = addressProofResponse?.data[1]?.documents ?? [];
            for (const [counter, typeVal] of proof_type_id.entries()) {
                const proofFile = files[counter];
                const proof_name = proofFile.originalname;
                const fileName = await persistIdentityProofFile(proofFile);

                // ✅ extract proof_id safely
                const proofIdFromAPI = uploadedProofs[counter]?.uuid ?? null;

                await IdentityProof.create({
                    user_uuid: user_uuid,
                    identity_id: identity_id,
                    proof_type_id: typeVal,
                    proof_name: proof_name,
                    filename: fileName,
                    proof_of: type,
                    proof_id: proofIdFromAPI
                });

            }
            return super.sendSuccess(res, "Proof Identity uploaded successfully", { rows: addressProofResponse?.data?.data });


        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message || 'Unknown Axios error';
                console.error("Axios Error (uploadDidIdentityProof):", status, data);
                return super.sendError(res, `Axios Error (uploadDidIdentityProof): ${JSON.stringify(data)}`);
            }

            console.error("Unhandled Error (uploadDidIdentityProof):", error);
            return super.sendError(res, error.message || "Unhandled error occurred while uploadDidIdentityProof.");
        } finally {
            await cleanupTemporaryIdentityProofFiles(files);
        }
    }
    public async identityAddressUploadProof(req: IRequest, res: Response): Promise<any> {
        const files: any[] = Array.isArray((req as any).files)
            ? (req as any).files
            : [];

        try {

            const { uuid: user_uuid } = req.auth as IAuth;
            const { identity_id, address_id, proof_type_id, type } = req.body;

            if (!Array.isArray(proof_type_id)) {
                return super.sendError(res, "proof_type_id must be an array.");
            }
            if (!files || files.length === 0) {
                return super.sendError(res, "Please upload address proof");
            }
            if (proof_type_id.length !== files.length) {
                return super.sendError(res, "Each address proof requires one proof_type_id.");
            }
            if (!type) {
                return super.sendError(res, "Please provide type ");
            }
            const validTypes = ['identity', 'address', 'supporting_document'];
            if (!validTypes.includes(type)) {
                return super.sendError(res, `Invalid type. Please select ${validTypes}.`);
            }

            const identity = await Identity.findOne({ where: { identity_id } });
            if (!identity) {
                return super.sendError(res, `The provided identity ID does not exist.`);
            }
            const address = await IdentityAddress.findOne({ where: { address_id } });
            if (!address) {
                return super.sendError(res, `The provided address ID does not exist.`);
            }
            // ✅ Build multipart form
            const formData = new FormData();
            formData.append("identity_id", identity_id);
            formData.append("address_id", address_id);

            // ✅ Append proof_type_id[] correctly
            proof_type_id.forEach((idVal: any) => {
                formData.append("proof_type_id[]", idVal);
            });

            appendIdentityProofFiles(formData, "identity_address_proof", files);


            const addressProofResponse = await callDidwwRequestWholeSaleApi(
                `identity/upload/address/proof`,
                formData,
                'post',
                formData.getHeaders()
            );

            const uploadedProofs = addressProofResponse?.data[1]?.documents ?? [];
            for (const [counter, typeVal] of proof_type_id.entries()) {
                const proofFile = files[counter];
                const proof_name = proofFile.originalname;
                const fileName = await persistIdentityProofFile(proofFile);

                // ✅ extract proof_id safely
                const proofIdFromAPI = uploadedProofs[counter]?.uuid ?? null;

                await IdentityProof.create({
                    user_uuid: user_uuid,
                    identity_id,
                    address_id,
                    proof_type_id: typeVal,
                    proof_name: proof_name,
                    filename: fileName,
                    proof_of: type,
                    proof_id: proofIdFromAPI
                });

            }
            return super.sendSuccess(res, "Proof Address uploaded successfully", { rows: addressProofResponse?.data?.data });


        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message || 'Unknown Axios error';
                console.error("Axios Error (identityAddressUploadProof):", status, data);
                return super.sendError(res, `Axios Error (identityAddressUploadProof): ${JSON.stringify(data)}`);
            }

            console.error("Unhandled Error (identityAddressUploadProof):", error);
            return super.sendError(res, error.message || "Unhandled error occurred while identityAddressUploadProof.");
        } finally {
            await cleanupTemporaryIdentityProofFiles(files);
        }
    }

    //for both identity and address proof delete
    public async identityAddressProofDelete(req: IRequest, res: Response): Promise<any> {
        try {
            const { proof_id, type } = req.params;

            const validTypes = ['identity', 'address', 'supporting_document'];
            if (!validTypes.includes(getString(type))) {
                return super.sendError(res, `Invalid type. Please select ${validTypes}.`);
            }

            const proof = await IdentityProof.findOne({
                where: {
                    [Op.or]: [
                        { proof_id },   // match proof_id
                        { uuid: proof_id } // OR match uuid with same incoming value
                    ]
                }
            });
            if (!proof) {
                return super.sendError(res, `The provided proof ID does not exist.`);
            }

            let url = "";
            if (type === 'address') {
                url = "identity/delete/address/proof";
            } else if (type === 'identity') {
                url = "identity/delete/proof"
            } else if (type == 'supporting_document') {
                url = "identity/delete/supporting/document"
            }

            const addressProofResponse = await callDidwwRequestWholeSaleApi(
                url,
                { uuid: proof.proof_id },
                'post',
            );
            let FileName = `storage/${proof.filename}`;

            fs.unlink(FileName, (err) => {
                if (err) {
                    console.error("Error deleting file:", err);
                    return;
                }
            });

            /** Deleting Identity Proof  */
            proof.destroy();
            return super.sendSuccess(res, "Proof deleted successfully");

        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message || 'Unknown Axios error';
                console.error("Axios Error (identityAddressProofDelete):", status, data);
                return super.sendError(res, `Axios Error (identityAddressProofDelete): ${JSON.stringify(data)}`);
            }

            console.error("Unhandled Error (identityAddressProofDelete):", error);
            return super.sendError(res, error.message || "Unhandled error occurred while identityAddressProofDelete.");
        }
    }

    public async commonUploadFunction(req: IRequest, res: Response): Promise<any> {

    }
    public async getSupportingDocumentTemplates(req: IRequest, res: Response): Promise<any> {
        try {
            const response = await callDidwwRequestWholeSaleApi(
                `did/supporting/document/templates`,
                {},
            );

            return super.sendSuccess(res, "Supporting document templates fetched successfully", { rows: response?.data?.data });
        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message || 'Unknown Axios error';
                console.error("Axios Error (list):", status, data);
                return super.sendError(res, `Axios Error: ${JSON.stringify(data)}`);
            }

            console.error("Unhandled Error (getSupportingDocumentTemplates):", error);
            return super.sendError(res, error.message || "Unhandled error occurred while getSupportingDocumentTemplates.");
        }
    }

    public async uploadSupportingDocument(req: IRequest, res: Response): Promise<any> {
        const files: any[] = Array.isArray((req as any).files)
            ? (req as any).files
            : [];

        try {

            const { uuid: user_uuid } = req.auth as IAuth;
            const { identity_id, supporting_document_template_id, type } = req.body;

            if (!Array.isArray(supporting_document_template_id)) {
                return super.sendError(res, "proof_type_id must be an array.");
            }
            if (!files || files.length === 0) {
                return super.sendError(res, "Please upload supporting_document proof");
            }
            if (supporting_document_template_id.length !== files.length) {
                return super.sendError(
                    res,
                    "Each supporting document requires one supporting_document_template_id.",
                );
            }
            if (!type) {
                return super.sendError(res, "Please provide type ");
            }
            const validTypes = ['supporting_document'];
            if (!validTypes.includes(type)) {
                return super.sendError(res, `Invalid type. Please select ${validTypes}`);
            }

            const identity = await Identity.findOne({ where: { identity_id } });
            if (!identity) {
                return super.sendError(res, `The provided identity ID does not exist.`);
            }
            // ✅ Build multipart form
            const formData = new FormData();
            formData.append("identity_id", identity_id);
            // ✅ Append proof_type_id[] correctly
            supporting_document_template_id.forEach((idVal: any) => {
                formData.append("supporting_document_template_id[]", idVal);
            });

            appendIdentityProofFiles(
                formData,
                "identity_supporting_document",
                files,
            );


            const addressProofResponse = await callDidwwRequestWholeSaleApi(
                `identity/upload/supporting/document`,
                formData,
                'post',
                formData.getHeaders()
            );

            const uploadedProofs = addressProofResponse?.data[1]?.documents ?? [];
            for (const [counter, typeVal] of supporting_document_template_id.entries()) {
                const proofFile = files[counter];
                const proof_name = proofFile.originalname;
                const fileName = await persistIdentityProofFile(proofFile);

                // ✅ extract proof_id safely
                const proofIdFromAPI = uploadedProofs[counter]?.uuid ?? null;

                await IdentityProof.create({
                    user_uuid: user_uuid,
                    identity_id: identity_id,
                    proof_type_id: typeVal,
                    proof_name: proof_name,
                    filename: fileName,
                    proof_of: type,
                    proof_id: proofIdFromAPI
                });

            }
            return super.sendSuccess(res, "Proof uploaded successfully", { rows: addressProofResponse?.data?.data });


        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message || 'Unknown Axios error';
                console.error("Axios Error (uploadSupportingDocument):", status, data);
                return super.sendError(res, `Axios Error (uploadSupportingDocument): ${JSON.stringify(data)}`);
            }

            console.error("Unhandled Error (uploadSupportingDocument):", error);
            return super.sendError(res, error.message || "Unhandled error occurred while uploadSupportingDocument.");
        } finally {
            await cleanupTemporaryIdentityProofFiles(files);
        }
    }

    //from whoelsale returnd data
    // "data": [
    //     {
    //         "msg": "Identity assigned successfully.",
    //         "verification": {
    //             "address_verification_id": 19,
    //             "address_verification_data": {
    //                 "status": "Pending",
    //                 "reject_reasons": null
    //             }
    //         }
    //     }
    // ]

    //last step
    public async assignDidToIdentity(req: IRequest, res: Response): Promise<any> {
        try {

            const { did_id, identity_id, address_id, did_number, callBack_url } = req.body;
            const { uuid: user_uuid } = req.auth as IAuth;

            const didResult = await DIDNumber.findOne({
                where: { did_number },
            });
            if (!didResult) {
                return super.sendError(res, "Didnumber not found")
            }

            // return super.sendSuccess(res, "Did identity assigned successfully");

            const orderstatus = await callDidwwRequestWholeSaleApi(
                `did/order/status`,
                { order_id: didResult?.did_order_id },
            );
            if (orderstatus.status !== 200) {
                return super.sendError(res, "Didnumber order not found")
            }

            const order_id = orderstatus?.data?.uuid; //uuid of did numbers table form wholesale


            // return super.sendSuccess(res, "Didnumber order  found", orderstatus?.data?.uuid)

            const addressVerificationsPostResp = await callDidwwRequestWholeSaleApi(
                `did/assign/identity/address`,
                {
                    ...req.body,
                    did_id: order_id,

                }
            );
            //return super.sendSuccess(res, "Didnumber order  found", addressVerificationsPostResp)
            if (addressVerificationsPostResp.status === 200) {
                const addressVerificationsPostData = addressVerificationsPostResp?.data[0];
                // const {  id, attributes: { status } } = addressVerificationsPostData;

                const verificationResult = await DidAddressVerification.create(
                    {
                        user_uuid,
                        did_id: did_id,
                        did_number,
                        identity_id,
                        identity_address_id: address_id,
                        address_verification_id: addressVerificationsPostData.verification.address_verification_id,
                        address_verification_data: addressVerificationsPostData.verification,
                    }
                );

                // if (verificationResult) {
                //     await didResult.update({
                //address_verification_id: verificationResult.id,
                //         verification_status: status,
                //     });

                // }
                return super.sendSuccess(res, "Did identity assigned successfully", verificationResult);
            } else {
                console.error("DidController ~ didAssignIdentityAddress ~ err-3");
                return super.sendError(res, addressVerificationsPostResp.data)

            }


        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message || 'Unknown Axios error';
                console.error("Axios Error (assignDidToIdentity):", status, data);
                //return super.sendError(res, `Axios Error: ${JSON.stringify(data)}`);
                return super.sendError(res, `Axios Error Wholesale: ${error.response?.data?.data[0].msg}`);
            }

            console.error("Unhandled Error (assignDidToIdentity):", error);
            return super.sendError(res, error.message || "Unhandled error occurred while assignDidToIdentity.");
        }
    }

    public async assignDidToIdentityCallBack(req: IRequest, res: Response): Promise<any> {
        try {
            const requestData = req.body
            const address_verification_id = requestData.address_verification_id;
            const status = requestData?.status;
            const reject_reasons = requestData.reject_reason;

            const result = await DidAddressVerification.findOne({
                where: { address_verification_id },
            });

            if (result) {
                const addressVerifcationData = {
                    address_verification_id,
                    status,
                    reject_reasons
                }


                const didResult = await DIDNumber.findOne({
                    where: {
                        did_number: result.did_number
                    },
                });

                if (didResult) {
                    await didResult.update({
                        verification_status: status.toLowerCase() === "rejected" ? "awaiting" : status.toLowerCase(),
                    });
                }

                await result.update({
                    address_verification_data: addressVerifcationData,
                    // did_id: status.toLowerCase() === "rejected" ? 0 : result.did_id,
                });
            }

            await WholesaleApiLog.create({
                action: "Assign did CallBack",
                response_payload: requestData,
                success: true,
            });

            return super.sendSuccess(res, "callback recived")
        } catch (error: any) {

            await WholesaleApiLog.create({
                action: "Assign did CallBack",
                response_payload: req.body,
                success: false,
                error_message: error.message || error.toString(),
            });
            console.error(
                "DidController ~ didwwAddressVerificationCallback ~ err:",
                error
            );
            return super.sendError(res, error.message || "Unhandled error occurred while assignDidToIdentityCallBack.");
        }
    }

    public async didIdentityVerificationList(req: IRequest, res: Response): Promise<any> {
        try {
            const requestData = req.body;
            const { uuid: user_uuid } = req.auth as IAuth;
            const { search, search_filters, sort, sort_col = "id", sort_dir = "DESC", length = "10", page = "1", } = requestData;
            const limit = parseInt(length, 10) || 10;
            const currentPage = parseInt(page, 10) || 1;
            const offset = (parseInt(page, 25) - 1) * limit;





            let filterUUID = null;
            if (Array.isArray(search_filters) && search_filters.length > 0) {
                filterUUID = search_filters[0]?.uuid || null;
            }
            const queryOptions = {
                where: {
                    user_uuid,
                    ...(filterUUID && { uuid: filterUUID }),
                    ...(search && { name: { [Op.like]: `%${search}%` } }),
                },
                attributes: {
                    exclude: ["id", "updated_at", "user_id"],
                    include: [
                        [
                            literal(
                                `(SELECT did_id FROM did_numbers dn WHERE dn.did_id = DidAddressVerification.did_id)`
                            ),
                            "did_id",
                        ],
                        [
                            literal(
                                `(SELECT did_number FROM did_numbers dn WHERE dn.did_id = DidAddressVerification.did_id)`
                            ),
                            "did_number",
                        ],
                        [
                            literal(
                                `(SELECT identity_id FROM identities i WHERE i.id = DidAddressVerification.identity_id)`
                            ),
                            "identity_id",
                        ],
                        [
                            literal(
                                `(SELECT TRIM(  CONCAT_WS(
                                    ' ',
                                    JSON_UNQUOTE(JSON_EXTRACT(i.identity, '$.firstname')),
                                    JSON_UNQUOTE(JSON_EXTRACT(i.identity, '$.lastname'))
                                    )) as identity FROM identities i WHERE i.id = DidAddressVerification.identity_id)`
                            ),
                            "identity",
                        ],
                        [
                            literal(`
                                (SELECT JSON_UNQUOTE(JSON_EXTRACT(i.identity, '$.type'))
                                FROM identities i 
                                WHERE i.id = DidAddressVerification.identity_id)
                            `),
                            "type"
                        ],
                        [
                            literal(
                                `(SELECT address_id FROM identity_address ia WHERE ia.address_id = DidAddressVerification.identity_address_id)`
                            ),
                            "identity_address_id",
                        ],
                        [
                            literal(
                                `(SELECT TRIM(CONCAT_WS(', ',
                                    JSON_UNQUOTE(JSON_EXTRACT(ia.address, '$.address')),
                                    JSON_UNQUOTE(JSON_EXTRACT(ia.address, '$.city')),
                                    JSON_UNQUOTE(JSON_EXTRACT(ia.address, '$.state')),
                                    JSON_UNQUOTE(JSON_EXTRACT(ia.address, '$.zipcode')),
                                    JSON_UNQUOTE(JSON_EXTRACT(ia.address, '$.country'))
                                )) 
                                FROM identity_address ia 
                                WHERE ia.address_id = DidAddressVerification.identity_address_id)`
                            ),
                            "identity_address"
                        ]
                    ],

                },
                limit,
                offset,
                order: sort_col ? [[sort_col, sort_dir]] : [],
            } as IQuery;

            const identityList = await DidAddressVerification.findAndCountAll(queryOptions)
            return super.sendSuccess(
                res,
                "Success",
                await paginate(req, identityList, { limit, page: currentPage }),
                200
            );
        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message || 'Unknown Axios error';
                console.error("Axios Error (didIdentityVerificationList):", status, data);
                return super.sendError(res, `Axios Error: ${JSON.stringify(data)}`);
            }

            console.error("Unhandled Error (didIdentityVerificationList):", error);
            return super.sendError(res, error.message || "Unhandled error occurred while didIdentityVerificationList.");
        }
    }

    public async assignDidToIdentityCommon(data: {
        did_id: string | null;
        did_number: string | null;
        identity_id: string | null;
        address_id: string | null;
        user_uuid: string;
    }) {
        try {
            const { did_id, did_number, identity_id, address_id, user_uuid } = data;

            const didResult = await DIDNumber.findOne({
                where: { did_number },
            });

            if (!didResult) {
                return { status: false, message: "Didnumber not found" };
            }

            //get did_id from wholesale
            const orderstatus = await callDidwwRequestWholeSaleApi(
                `did/order/status`,
                { order_id: didResult?.did_order_id },
            );

            if (orderstatus.status !== 200) {
                return { status: false, message: "Didnumber order not found" };
            }

            const order_id = orderstatus?.data?.uuid;

            const addressVerificationsPostResp = await callDidwwRequestWholeSaleApi(
                `did/assign/identity/address`,
                { did_id: order_id, identity_id, address_id }
            );

            if (addressVerificationsPostResp.status === 200) {
                const addressVerificationsPostData = addressVerificationsPostResp?.data[0];

                const verificationResult = await DidAddressVerification.create(
                    {
                        user_uuid,
                        did_id: did_id,
                        did_number,
                        identity_id,
                        identity_address_id: address_id,
                        address_verification_id: addressVerificationsPostData.verification.address_verification_id,
                        address_verification_data: addressVerificationsPostData.verification,
                    }
                );

                return { status: true, data: verificationResult };
            }


            return { status: false, message: addressVerificationsPostResp.data };

        } catch (error: any) {
            return { status: false, message: error.message };
        }
    }


}
