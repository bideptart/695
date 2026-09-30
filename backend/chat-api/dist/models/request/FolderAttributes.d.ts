export interface FolderAttachmentAttributes {
    messageId: string;
    name: string;
    filename: string;
    type: string;
    size: number;
    isPinned: string;
}
export interface FolderAttributes {
    _id?: string;
    folderName: string;
    chatId: string;
    creatorId: string;
    receiverId: string[];
    attachments: FolderAttachmentAttributes[];
    metaData: Record<string, any>;
    isPinned: string;
}
