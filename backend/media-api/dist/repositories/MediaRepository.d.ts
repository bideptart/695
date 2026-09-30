export declare class MediaRepository {
    static getUploadSignedUrl(requestData: any): Promise<object>;
    static getPresignedUrl(requestData: any): Promise<any>;
    static getDefaultPresignedUrl(requestData: any): Promise<any>;
    static deleteFile(requestedData: any): Promise<object>;
    static getBucketSize(requestedData: any): Promise<object>;
}
