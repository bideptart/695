{
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.SkillController = void 0;
const BaseController_1 = __webpack_require__(/*! @/base/BaseController */ "./src/base/BaseController.ts");
const ResponseModel_1 = __webpack_require__(/*! @/base/ResponseModel */ "./src/base/ResponseModel.ts");
const SkillRepository_1 = __webpack_require__(/*! @/repositories/SkillRepository */ "./src/repositories/SkillRepository.ts");
class SkillController extends BaseController_1.BaseController {
    upsert = async (request, response) => {
        try {
            const result = await SkillRepository_1.SkillRepository.upsert(request.body, request?.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: result }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    delete = async (request, response) => {
        try {
            const result = await SkillRepository_1.SkillRepository.delete(request.body, request?.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: result }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    list = async (request, response) => {
        try {
            const result = await SkillRepository_1.SkillRepository.list(request.body, request.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: "Skill List",
                    result, // rows, total, page, limit, totalPages
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    userGet = async (request, response) => {
        try {
            const result = await SkillRepository_1.SkillRepository.getUserSkills(request.body, request.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: result }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    usersGet = async (request, response) => {
        try {
            const result = await SkillRepository_1.SkillRepository.getUsersSkills(request.body, request.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: result }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    /* Categories: the headings skills sit under. */
    categoriesList = async (request, response) => {
        try {
            const result = await SkillRepository_1.SkillRepository.listCategories(request.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: result }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    categoryUpsert = async (request, response) => {
        try {
            const result = await SkillRepository_1.SkillRepository.upsertCategory(request.body, request.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: result }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    categoryDelete = async (request, response) => {
        try {
            const result = await SkillRepository_1.SkillRepository.deleteCategory(request.body, request.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: result }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    /* The roster of one skill, edited from the catalogue page. */
    peopleGet = async (request, response) => {
        try {
            const result = await SkillRepository_1.SkillRepository.getSkillPeople(request.body, request.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: result }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    peopleSet = async (request, response) => {
        try {
            const result = await SkillRepository_1.SkillRepository.setSkillPeople(request.body, request.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: result }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    userSet = async (request, response) => {
        try {
            const result = await SkillRepository_1.SkillRepository.setUserSkills(request.body, request.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: result }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
}
exports.SkillController = SkillController;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/controllers/SkillController.ts?
}