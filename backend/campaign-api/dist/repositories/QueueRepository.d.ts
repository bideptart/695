import { ICallQueueList, ICreateQueue, IPaginatedQueueList, IQueueAgentStatus, IQueueDuty, IQueueDutyList, IQueueList, IQueueUuId, IRoleBasedQueue } from "@/interfaces/IQueueRequest";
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
    private static readonly ON_CALL_STATUSES;
    private static readonly ON_CALL_STATES;
    private static dutyOfRow;
    private static rowOnCall;
    private static dutySummary;
    private static companyAgentRows;
    private static applyPendingDutyAfterCall;
    private static broadcastDuty;
    private static recordDuty;
    static setDuty(request: IQueueDuty, userData: IUser): Promise<any>;
    /** The mirror write behind saveDutyIdleSettings; upsert keeps this a one-row-per-company table. */
    static saveDutyIdleSettings(request: {
        idle_signout_minutes?: number;
    }, userData: IUser): Promise<{
        idle_signout_minutes: number;
    }>;
    /**
     * Every person on the company's queues who is currently on duty or on
     * break, with the one signal the idle sweep needs about each: are they
     * connected right now, and if not, since when. Read-only; the sweep
     * itself (DutyIdleSweepRunner) decides who actually gets signed out.
     */
    static companyDutyIdleCandidates(companyId: string): Promise<Array<{
        userUuid: string;
        alreadyLoggedOut: boolean;
        onDutyOrBreak: boolean;
        online: boolean;
        lastSeenMs: number | null;
    }>>;
    /**
     * The system's own hand on the same lever setDuty gives an agent or a
     * supervisor: every one of this person's queue rows to Logged Out, the
     * history row closed and reopened with source "system", the same
     * broadcast. No permission check - nothing asked for this on the
     * person's behalf, the idle sweep decided it from their own silence.
     * A person who came back and is now mid-call is left alone: signing out
     * from under a live call is worse than the delay of catching them on the
     * next pass.
     */
    static signOutIdleAgent(companyId: string, userUuid: string, reason: string): Promise<boolean>;
    static listDuty(request: IQueueDutyList, userData: IUser): Promise<{
        rows: any[];
        now: number;
    }>;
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
