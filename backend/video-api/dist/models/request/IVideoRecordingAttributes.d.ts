export interface IVideoRecordingAttributes {
    _id: string;
    meetingId: string;
    companyId: string;
    siteId: string;
    createdById: string;
    name: string;
    recordingDuration: string;
    recordingSize: string;
    videoSharedBy: object;
    sharedVideoReceiverIds: string[];
    createdAt: Date;
    updatedAt: Date;
}
