
export interface ICreateBrandRequest {
   entityType: "PRIVATE_PROFIT" | "PUBLIC_PROFIT" | "NON_PROFIT" | "GOVERNMENT" | "SOLE_PROPRIETOR" | string;

   firstName: string;
   lastName: string;
   displayName: string;
   companyName: string;

   ein: string;
   einIssuingCountry: string;

   phone: string;
   mobilePhone?: string;

   street: string;
   city: string;
   state: string;
   postalCode: string;
   country: string;

   email: string;
   businessContactEmail?: string;

   stockSymbol?: string;
   stockExchange?: string;

   ipAddress?: string;
   website: string;

   brandRelationship:
   | "BASIC_ACCOUNT"
   | "DIRECT"
   | "AGGREGATOR"
   | "SMALL_BUSINESS"
   | string;

   vertical:
   | "RETAIL"
   | "TECHNOLOGY"
   | "HEALTHCARE"
   | "FINANCIAL"
   | "INSURANCE"
   | string;

   altBusinessId?: string;
   altBusinessIdType?: string;

   referenceId?: string;

   //   mock?: boolean;

   //   tag?: string[];
}

export interface ICreateCampaignBrandRequest {

   brandId: string;
   usecase: string;
   subUsecases?: any;
   resellerId: string;
   description: string;
   messageFlow: string;
   sample1?: string;
   mnoIds?: any;
   referenceId?: string,
   autoRenewal?: boolean,
   amount: number;
   cnp: string;
   ip_address: string;
   user_agent: string;
}

export interface IAddResellerBrandRequest {
   companyName: string;
   phone: string;
   email?: any;
}
export interface IDeleteBrandRequest {
   brandId: string;
}
export interface IDeleteCampaignBrandRequest {
   campaignId: string;
}
export interface IDeleteResellerBrandRequest {
   resellerId: string;
}

export interface ISetIdentityStatusRequest {
   cspId: string;
   brandName: string;
   brandReferenceId: string;
   brandId: string;
   description: string;
   mock: boolean;
   brandIdentityStatus: string;
   eventType: string;
   cspName: string;
}
export interface IMnoCampaignBrandUsecaseRequest {
   brandId: string;
   usecase: string;
}







