export declare class Logger {
    private static logDir;
    private static getLogFile;
    private static ensureLogDir;
    private static write;
    static info(source: string, message: string): void;
    static warn(source: string, message: string): void;
    static error(source: string, message: string): void;
}
