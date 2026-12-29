import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import { syncLanguageWithMainAsync } from "./i18n/sync-language";

// Wait for the language first so the window never flashes English before switching.
void syncLanguageWithMainAsync().then(() => {
  createRoot(document.getElementById("root") as HTMLElement).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
