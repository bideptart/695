export interface ILoginFormValueType {
  email: string;
  password: string;
  // remember_me?: boolean;
}

export const INTIAL_LOGIN_FORM_VALUES: ILoginFormValueType = {
  email: "",
  password: "",
  // remember_me: false}
};
