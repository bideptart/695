export interface IMeetLogAttributes {
    _id?: string;
    chatId: string;
    isActive: boolean;
    startAt: Date;
    endAt?: Date;
}
