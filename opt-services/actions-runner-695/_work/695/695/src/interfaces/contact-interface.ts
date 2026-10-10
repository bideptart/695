import { Dispatch, SetStateAction } from 'react';

export type ContactDataType = {
  _id: string;
  firstName: string;
  lastName?: string;
  email?: string;
  phone?: string;
  gender?: string;
  dob?: string;
  contactPic?: string;
  uuid?: string;
  first_name: string;
  last_name: string;
  avatar: File | string | null;
  company?: string;
  webpage?: string;
  street?: string;
  city?: string;
  state?: string;
  zipcode?: string;
  country?: string;
  notes?: string;
  title?: string;
  twitter?: string;
  facebook?: string;
  linkedin?: string;
  whatsapp?: string;
  instagram?: string;
  telegram?: string;
  address?: any;
  social?: any;
};
type TabDataType = Record<string, any>;

export interface CreateNewContactProps {
  contactData?: any | null;
  setTabData?: (data: TabDataType) => void;
  setDrawerState?: (open: boolean) => void;
  isDisable?: boolean;
  setIsDisable?: Dispatch<SetStateAction<boolean>>;
  keepFormDataAfterSave?: boolean;
  handleClose?: () => void;
  isLead?: boolean;
  prefillPhone?: string;
  /** Extra fields to pre-fill when creating a contact, e.g. captured by the browser extension. */
  prefill?: ContactPrefill;
  /**
   * The group the record should land in when the form opens on a new record.
   * Set when the form is opened from inside a lead list, so a lead added there
   * belongs to that list without the person having to pick it again.
   */
  defaultGroup?: { label: string; value: string } | null;
  hideCancelButton?: boolean;
  /**
   * Reports whether the form holds anything the person would mind losing, so
   * whoever owns the drawer can ask before the X or an outside click throws it
   * away. Same prop name the other "add new X" forms use.
   */
  onDirtyChange?: (dirty: boolean) => void;
}

export type ContactPrefill = Partial<
  Pick<ContactFormValues, 'first_name' | 'last_name' | 'email' | 'company' | 'title' | 'notes'>
>;

export type ContactFormValues = {
  first_name: string;
  last_name: string;
  phone: string;
  email: string;
  gender: { label: string; value: string } | null;
  dob: string;
  avatar: File | string | null;
  company?: string;
  webpage?: string;
  title?: string;
  twitter?: string;
  facebook?: string;
  linkedin?: string;
  whatsapp?: string;
  instagram?: string;
  telegram?: string;
  street?: string;
  city?: string;
  state?: string;
  zipcode?: string;
  country?: any;
  notes?: string;
  belongsTo: any;
};

export interface ContactListProps {
  setTabData: (contact: ContactDataType) => void;
  contactListData: ContactDataType[];
  isPending: boolean;
  tabData: any;
  setDrawerState: any;
  drawerState: any;
  refetch?: any;
  isFetching?: any;
  isRefetching?: any;
  isDisable?: boolean;
  setIsDisable?: any;
}

export interface ContactOutletContext {
  tabData: any;
  setTabData: any;
  totalContactList: any;
}
