import { ICallQueueList, ICreateQueue, IPaginatedQueueList, IQueueAgentStatus, IQueueList, IQueueUuId, IRoleBasedQueue } from "@/interfaces/IQueueRequest";
import { IMemberState } from "@/interfaces/IQueueRequest";
import { IUser } from "@/RequestWithUser";
export declare class QueueRepository {
    private static getMainQueueModels;
    static templateUpsert(requestData: ICreateQueue, userData: IUser): Promise<object>;
    static upsert(requestData: ICreateQueue, userData: IUser): Promise<object>;
    static templateList(requestData: any, userData: IUser): Promise<IPaginatedQueueList>;
    static list(requestData: any, userData: IUser): Promise<IPaginatedQueueList>;
    static templateDelete(requestData: IQueueUuId, userData: IUser): Promise<object>;
    static delete(requestData: IQueueUuId, userData: IUser): Promise<object>;
    static templateInfo(requestData: IQueueUuId, userData: IUser): Promise<IQueueList>;
    static info(requestData: IQueueUuId, userData: IUser): Promise<IQueueList>;
    static publicInfo(requestData: {
        queue_uuid: string;
    }): Promise<object>;
    static setAgentQueueStatus(request: IQueueAgentStatus, userData: IUser): Promise<any>;
    /**
     * A person's seat in every queue of the company: mark it suspended, restore
     * it exactly, or remove it. Called by default-api when a person is
     * suspended / reactivated / removed / restored / purged. See
     * services/queueMembership.ts for what each action does to the queue
     * record, the agent row and the tier row. Queues are read one by one and
     * each one is finished before the next, so a failure part-way leaves
     * whole queues either done or untouched.
     */
    static setMemberState(request: IMemberState, userData: IUser): Promise<object>;
    static queueAgentStatus(request: {
        user_uuid?: unknown;
        webOnline?: unknown;
    }): Promise<object>;
    static getQueueInvolvement(request: ICallQueueList, userData: IUser): Promise<object[]>;
    static getRoleBasedQueue(request: IRoleBasedQueue, userData: IUser): Promise<object | Array<object>>;
}
