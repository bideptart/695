type RedisJsonValue = Record<string, any> | null;
export declare class RedisService {
    private static client;
    private static initialized;
    static isEnabled(): boolean;
    static isRequired(): boolean;
    static getKeyPrefix(): string;
    static buildKey(...parts: Array<string | number | null | undefined>): string;
    static initialize(): Promise<void>;
    static disconnect(): Promise<void>;
    static incrementCounter(key: string, ttlSeconds: number, incrementBy?: number): Promise<number>;
    static setJson(key: string, value: Record<string, any>, ttlSeconds?: number): Promise<void>;
    static getJson<T extends RedisJsonValue>(key: string): Promise<T>;
    static deleteKey(key: string): Promise<void>;
    private static getClient;
    private static getClientOptions;
}
export {};
