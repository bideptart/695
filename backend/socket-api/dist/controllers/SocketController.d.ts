export declare class SocketController {
    private static isNatsEventAllowed;
    private static applyNatsRateLimit;
    private static sanitizeNatsPayload;
    private static handleNatsEvent;
    static connection(socket: any): void;
    static connectionTranscribe(socket: any): void;
    static connectionAiBot(socket: any): void;
    static connectionGuest(socket: any): void;
    static connectionRegister(socket: any): void;
    static emitSocket(socket: any, emitter: any, data: any): void;
    /** Rows for the live dashboard from esl-manager's tracked calls (see above). */
    static emitSwitchLiveCalls(socket: any, doc: any, campaignResp: any): Promise<void>;
    static emitRoom(room: any, emitter: any, data: any): void;
    static emitSocketId(socketId: any, emitter: any, data: any): void;
    static emitAdminNotification(role: string, deliveries: any[], data: any): void;
    static authenticateConnection(doc: any): Promise<any>;
    static validateActiveConnection(): Promise<any>;
    static handleQueueTask(): Promise<any>;
}
