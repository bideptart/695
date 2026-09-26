import { configureStore } from '@reduxjs/toolkit';
import {
  persistReducer,
  FLUSH, PAUSE, PERSIST, PURGE, REGISTER, REHYDRATE
} from 'redux-persist';
import storage from 'redux-persist/lib/storage';
import rootReducer from './rootReducer';

const persistConfig = {
  key: 'root',
  version: 1,
  storage,
  blacklist: ['drawer'],
};

const persistedReducer = persistReducer(persistConfig, rootReducer);

export const store = configureStore({
  reducer: persistedReducer,
  middleware: (getDefaultMiddleware) =>
    getDefaultMiddleware({
      serializableCheck: {
        ignoredActions: [FLUSH, PAUSE, PERSIST, PURGE, REGISTER, REHYDRATE],
        ignoredActionPaths: ['payload.content'],
        ignoredPaths: ['drawer.content'],
      },
    }),
    devTools:import.meta.env['NODE_ENV'] !== 'production',
});


export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

// getDefaultMiddleware({
//   serializableCheck: {
//     // Ignore these action types
//     ignoredActions: ['drawer/setOpenDrawer'],
//     // Ignore these field paths in all actions
//     ignoredActionPaths: ['payload.content'],
//     // Ignore these paths in the state
//     ignoredPaths: ['drawer.content'],
//   },
// }),