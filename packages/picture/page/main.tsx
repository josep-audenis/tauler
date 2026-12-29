import type { PictureRequest } from "@tauler/agent";
import type { DatasetProvider } from "@tauler/data";
import { DashboardViewer } from "@tauler/react";
import { createRoot } from "react-dom/client";
import "@tauler/react/styles.css";

/** Resolves once nothing has changed for a moment and nothing says it is loading. */
function settled(root: Element): Promise<void> {
  return new Promise((resolve) => {
    let timer = 0;
    const wait = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (root.childElementCount === 0 || root.querySelector('[aria-busy="true"]')) return wait();
        observer.disconnect();
        resolve();
      }, 150);
    };
    const observer = new MutationObserver(wait);
    observer.observe(root, { subtree: true, childList: true, attributes: true });
    wait();
  });
}

/** Draws a `PictureRequest` (as JSON) and resolves to the part of the page to picture. */
export async function draw(json: string) {
  const request = JSON.parse(json) as PictureRequest;
  const provider: DatasetProvider = {
    async runDataset(_document, id, options) {
      const values = JSON.stringify(options?.variables);
      const run = request.results.find(
        (r) => r.dataset === id && JSON.stringify(r.variables) === values,
      );
      // Only widgets outside the picture have no run.
      return run?.result ?? { ok: false, errors: [] };
    },
  };
  const root = document.createElement("div");
  document.body.style.margin = "0";
  document.body.append(root);
  createRoot(root).render(
    <DashboardViewer
      document={request.document}
      provider={provider}
      variables={request.variables}
      enableFocus={false}
      {...(request.page ? { page: request.page } : {})}
      {...(request.theme ? { theme: request.theme } : {})}
    />,
  );
  await settled(root);
  const target = request.widget
    ? root.querySelector(`[data-widget-id="${CSS.escape(request.widget)}"]`)
    : root;
  if (!target) throw new Error(`Widget "${request.widget}" is not on the page.`);
  const { x, y, width, height } = target.getBoundingClientRect();
  return { x, y, width, height };
}
