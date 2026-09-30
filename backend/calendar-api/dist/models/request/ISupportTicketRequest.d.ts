export interface ISupportTicketAttributes {
    _id: string;
    uid: string;
    userUuid: string;
    companyUuid: string;
    subject: string;
    priority: 'Low' | 'Medium' | 'High';
    status: 'New' | 'Open' | 'Closed' | 'Hold' | 'Reopen';
    createdAt: Date;
    updatedAt: Date;
}
