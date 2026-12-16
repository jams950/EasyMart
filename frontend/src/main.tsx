import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import App from "./App";
import { AuthProvider } from "./contexts/AuthContext";
import "./index.css";
import { applyA11y, useA11y } from "./hooks/a11y";
import { CartToastHost } from "./components/CartFeedback";

applyA11y();

function ThemedToaster() {
  const { darkMode } = useA11y();
  return <Toaster position="top-right" theme={darkMode ? "dark" : "light"} richColors closeButton />;
}

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 20_000, refetchOnWindowFocus: false, retry: (n, err: unknown) => n < 1 && (err as { response?: { status: number } })?.response?.status !== 403 } },
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <App />
          <ThemedToaster />
          <CartToastHost />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>,
);
