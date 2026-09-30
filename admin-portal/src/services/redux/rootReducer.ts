import { combineReducers } from "@reduxjs/toolkit";
import auth from "./authSlice";
import user from "./userSlice";
import drawer from "./drawerSlice";
const rootReducer = combineReducers({
    auth,
    user,
    drawer
  });
  
  export default rootReducer;
