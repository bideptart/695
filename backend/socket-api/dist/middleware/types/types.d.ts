interface Payload {
    iss: string;
    exp: number;
    iat: number;
    scope: string;
    jti: string;
    sub: string;
    tenantid: string;
    unique_name: string;
    userType: string;
    FirstNameClaim: string;
    LastNameClaim: string;
    FMOIdClaim: string;
    FMOUserTypeClaim: string;
    InvitationUserTypeClaim: string;
    InvitedAgencyIdClaim: string;
    AgencyIdClaim: string;
    AgentIdClaim: string;
    oi_prst: string;
    oi_au_id: string;
    preferred_username: string;
    given_name: string;
    family_name: string;
    role: string;
    email: string;
    email_verified: string;
    phone_number: string;
    phone_number_verified: string;
    client_id: string;
    oi_tkn_id: string;
}
export interface ErrorAuthObject {
    code: string;
    name: string;
    claim: string;
    reason: string;
    payload: Payload;
}
export {};
