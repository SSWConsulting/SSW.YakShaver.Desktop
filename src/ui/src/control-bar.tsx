import { createRoot } from "react-dom/client";
import RecordingControlBar from "./components/recording/RecordingControlBar.tsx";
import { syncLanguageWithMainAsync } from "./i18n/sync-language";

import "./App.css";

const rootElement = document.getElementById("root");
if (rootElement) {
  void syncLanguageWithMainAsync().then(() => {
    createRoot(rootElement).render(<RecordingControlBar />);
  });
}
