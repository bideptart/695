export interface IUserRequest {
    phone: string;
}

export interface IAuthVerifyOtpRequest {
    phone: string;
    otp: string;
    country: string;
}

export interface IAuthSignUpRequest {
    name: string;
    email: string;
    phone: string;
    country: string;
    otp: string;
}

export interface ICallForwardSettingRequest {
    type: string;
    value: string;
    dnd: boolean;
}

export interface IVoicemailSettingRequest {
    enable: boolean;
    value: string;
}

export interface ISetDefaultCallerIdRequest {
    caller_id: string;
}