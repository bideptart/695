export interface NoteAttributes {
    _id?: string;
    title: string;
    chatId: string;
    creatorId: string;
    receiverId: string[];
    noteData: [];
    metaData: Record<string, any>;
    isPinned: string;
}
