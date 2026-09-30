
import { createSlice } from '@reduxjs/toolkit';

const initialState = {
  user: null,
};

export const auth = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    login: (state, action) => {
      state.user = action?.payload ?? null;
    },
    updateStatus: (state:any, action) => {
      state.user.status = action?.payload ?? null;
    },
    updateKey: (state:any, action) => {
      state.user[action?.payload?.key] = action?.payload?.value ?? null;
    },
    logout: () => initialState,
  },
});

export const { login, updateStatus, logout, updateKey } = auth.actions;
export default auth.reducer;
