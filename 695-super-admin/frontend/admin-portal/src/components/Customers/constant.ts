export const TAB={
    CUSTOMER:"Customers",
    INVITED:"Invited"
}
export const WATCHED_FIELDS = ['name', 'phone'] as const;
export type WatchedField = typeof WATCHED_FIELDS[number];