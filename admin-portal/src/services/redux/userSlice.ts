import { createSlice } from "@reduxjs/toolkit";

interface UserState {
  user: {
    token: string | null;
  } | null;
  userInfo?:any,
  showMessagePreview?:boolean,
}

const initialState: UserState = {
  user: null,
  userInfo:null,
  showMessagePreview : false
};

export const userSlice = createSlice({
  name: "user",
  initialState,
  reducers: {
    setUser: (state, action) => {
      state.user = action?.payload ?? null;
    },
    setUserInfo: (state, action) => {
      state.userInfo = action?.payload ?? null;
    },
    resetUser: (state) => {
      state.user = null;
      state.userInfo = null;
      state.showMessagePreview = false;
      window.localStorage.clear();
      window.sessionStorage.clear();
    },
    setShowMessagePreview: (state, action) => {
      state.showMessagePreview = action?.payload ??  false;
    },
  },
});

export const { setUser, resetUser,setUserInfo ,setShowMessagePreview} = userSlice.actions;
export default userSlice.reducer;
