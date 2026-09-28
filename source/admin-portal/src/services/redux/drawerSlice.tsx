import { createSlice } from "@reduxjs/toolkit";

const initialState = {
  isOpen: false,
  isHeader:true,
  content:null,
  dynamicLabel:null
};

export const drawerSlice = createSlice({
  name: "drawer",
  initialState,
  reducers: {
    setOpenDrawer: (state, action) => {
      state.isOpen = true
      state.isHeader = action.payload?.header ?? true;
      state.content = action.payload?.content ?? null;
      state.dynamicLabel=action?.payload?.dynamicLabel ??null;
    },
    setCloseDrawer: (state) => {
        state.isOpen = false
        state.isHeader = true;
        state.content = null;
        state.dynamicLabel=null;
    },
    setDynamicLabel: (state,action) => {
        state.dynamicLabel = action.payload ||null
    },
  },
});

export const { setOpenDrawer,setCloseDrawer,setDynamicLabel } = drawerSlice.actions;
export default drawerSlice.reducer;
