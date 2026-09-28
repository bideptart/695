export const PACKAGE_TYPES = [
    'NORMAL_DID',
    'USA_SPACIAL_OFFERS_DID',
    'SOCIAL_MEDIA_DID',
    'MOBILE_DID',
    'LOCAL_DID',
    'TOLLFREE_DID',
    'ALL_DID'
] as const;

export type PackageType = typeof PACKAGE_TYPES[number];
