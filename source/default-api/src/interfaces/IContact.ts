export interface FilterDate {
    from?: Date;
    to?: Date;
}
export interface IContact {
    uuid?: string;
    name: string;
    user_uuid?: string;
    email?: string;
    phone: string;
    address?: string;
    country?: string;
    state?: string;
    city?: string;
    zip?: string;
    profile?: string;
    favourite?: number;
}
export interface IContactListRequest {
    page: number;
    limit: number;
    sort: {
        key?: string;
        desc?: "ASC" | "DESC";
    };
    filter: any[];
    filter_date: FilterDate;
}

export interface IAddContactRequest {
    first_name: string;
    last_name: string;
    email: string;
    phone: string;
    gender: string;
    dob: string;
    company: string;
    address: string;
    notes: string;
    webpage: string;
    contact_pic: string;
    domain: string;
    extension: string;
    mode: string;
    mode_uuid: string;
}

export interface IUpdateContactRequest {
    contact_uuid: string;
    first_name: string;
    last_name: string;
    email: string;
    phone: string;
    gender: string;
    dob: string;
    company: string;
    address: string;
    notes: string;
    webpage: string;
    contact_pic: string;
    domain: string;
    extension: string;
    mode: string;
    mode_uuid: string;
}

export interface IDeleteContactRequest {
    contact_uuid: string;
}

export interface IContactDetailRequest {
    contact_uuid: string;
}

export interface IContactDialerPhoneInfoRequest {
    phone: string;
}

// export interface IContactActivityNoteSaveRequest {
//     contact_uuid: string;
//     campaign_number_id: string;
//     campaign_detail: object;
//     call_id: string;
//     sipcall_id: string;
//     creator_uuid: string;
//     note: string;
//     disposition: string;
// }

export interface IContactActivityListRequest {
    contact_uuid: string;
    page: number;
    limit: number;
    sort: {
        key?: string;
        desc?: "ASC" | "DESC";
    };
    filter: any[];
    filter_date: FilterDate;
}
export interface IPhoneInfoRequest {
    ext: string;
    phone: string;
}

