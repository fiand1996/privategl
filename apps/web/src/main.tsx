import { createRoot } from "react-dom/client";
import { AuthProvider } from "./context/AuthContext";
import { SpaceProvider } from "./context/SpaceContext";
import { ToastProvider } from "./common/context/ToastContext";
import { AppearanceProvider } from "./common/context/AppearanceContext";
import { App } from "./App";
import "./style.css";

createRoot(document.getElementById("app")!).render(
  <AppearanceProvider>
    <ToastProvider>
      <AuthProvider>
        <SpaceProvider>
          <App />
        </SpaceProvider>
      </AuthProvider>
    </ToastProvider>
  </AppearanceProvider>
);
