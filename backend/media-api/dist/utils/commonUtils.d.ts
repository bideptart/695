export declare const sleep: (ms: number) => Promise<void>;
export declare const base64Encode: (text: any) => Promise<string>;
export declare const base64Decode: (encodedText: string) => Promise<string>;
export declare function getContentTypeByFileName(fileName: string): string;
export declare function getMimeType(ext: string): string;
