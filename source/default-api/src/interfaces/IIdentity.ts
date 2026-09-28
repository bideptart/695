export interface IIdentity {
    identityList: Function;
    identityCreate: Function;
    identityUpdate: Function;
    identityDelete: Function;
    identityAddressList: Function;
    identityAddressCreate: Function;
    identityAddressUpdate: Function;
    identityAddressDelete: Function;
    uploadDidIdentityProof: Function;
    didRequirements: Function;
    getProofTypes: Function;
    getSupportingDocumentTemplates: Function;
    uploadSupportingDocument: Function;
    assignDidToIdentity: Function;
    assignDidToIdentityCallBack: Function;
    identityAddressUploadProof: Function;
    identityAddressProofDelete: Function;
    didIdentityVerificationList: Function;

}