interface keysType{
    DID_COUNTRY_LIST:string,
    DID_PACKAGE_LIST:string,
}


export const QueryKeys:keysType={
    DID_COUNTRY_LIST:'did_country_list',
    DID_PACKAGE_LIST:'did_package_list',
}


export  enum COUNTRY_DID_STATUS{
    ACTIVE=1,
    INACTIVE=0,
}