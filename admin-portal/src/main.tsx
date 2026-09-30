//@ts-nocheck
import { createRoot } from "react-dom/client";
import { PersistGate } from "redux-persist/integration/react";
import { persistStore } from "redux-persist";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "react-hot-toast";
import { Provider } from "react-redux";
import "react-phone-input-2/lib/style.css";
import "react-datepicker/dist/react-datepicker.css";
import App from "./App.tsx";
import "./index.css";
import { store } from "./services/redux/store.ts";
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: false,
    },
  },
});

const persistor = persistStore(store);

createRoot(document.getElementById("root")!).render(
  <Provider store={store}>
    <PersistGate persistor={persistor}>
      <QueryClientProvider client={queryClient}>
        <Toaster reverseOrder={false} />
        <App />
      </QueryClientProvider>
    </PersistGate>
  </Provider>
);
