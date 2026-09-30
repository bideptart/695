export declare const dbConnection: {
    url: string;
    options: {
        dbName: string;
    };
};
export declare function initializeDB(): Promise<void>;
