import { INoteDispositionSaveRequest, INoteListRequest } from "@/interfaces/ICallNotesRequest";
import { IUser } from "@/RequestWithUser";
import { BaseTenantRepository } from "./BaseTenantRepository";
export declare class CallNotesWithDispositionRepository extends BaseTenantRepository {
    static callNoteList(requestData: INoteListRequest, userData: IUser): Promise<any>;
    static callNoteDispositionSave(requestData: INoteDispositionSaveRequest, userData: IUser): Promise<any>;
}
