export declare class AuthRepository {
    static decodeJwtToken(token: string): {
        header: Record<string, any>;
        payload: Record<string, any>;
    };
    static testRoute(): Promise<any>;
    static logout(request: any, req: any): Promise<object | boolean>;
}
