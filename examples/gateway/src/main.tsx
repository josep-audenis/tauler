import { openDashboard } from "@tauler/core";
import { createHttpProvider } from "@tauler/data";
import { DashboardEditor } from "@tauler/react/editor";
import "@tauler/react/styles.css";
import "@tauler/react/editor.css";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import stored from "./dashboard.json";

// The browser only knows the gateway's URL. Connection strings stay in the gateway's config.
const provider = createHttpProvider({ url: "http://127.0.0.1:4280" });

function App() {
  const [dashboard] = useState(() => {
    const result = openDashboard(stored);
    if (!result.ok) throw new Error(result.errors.map((e) => `${e.path} ${e.message}`).join("\n"));
    return result.value;
  });
  return (
    <DashboardEditor
      dashboard={dashboard}
      provider={provider}
      brand={<strong>Tauler · gateway</strong>}
    />
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("#root missing");
document.documentElement.style.height = document.body.style.height = root.style.height = "100%";
document.body.style.margin = "0";
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
