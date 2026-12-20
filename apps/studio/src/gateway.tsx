import { type Dashboard, issue } from "@tauler/core";
import { createHttpProvider, type DatasetProvider } from "@tauler/data";
import { friendlyId } from "@tauler/react/editor";
import { useEffect, useId, useState } from "react";
import { Icon } from "./StudioControls.js";

const URL_KEY = "tauler-studio:gateway-url";
// The token stays in this tab only (sessionStorage) and never goes into the document.
const TOKEN_KEY = "tauler-studio:gateway-token";

export interface GatewayConnection {
  url: string;
  provider: Required<DatasetProvider>;
  connections: { ref: string; adapter: string }[];
}

/** Files live in the browser; every other connection ref belongs to the gateway. */
export const isFileRef = (ref: string | undefined) => ref?.startsWith("file:") ?? false;

/** Stands in for the gateway until one is connected, so datasets say what to do. */
export const disconnected: DatasetProvider = {
  async runDataset(document, datasetId) {
    const source = document.sources[document.datasets[datasetId]?.source ?? ""];
    return {
      ok: false,
      errors: [
        issue(
          "GATEWAY_NOT_CONNECTED",
          `Connection "${source?.connectionRef ?? "?"}" is served by a Tauler gateway: connect one with the Gateway button.`,
          "",
        ),
      ],
    };
  },
};

async function connect(url: string, token: string): Promise<GatewayConnection> {
  const base = url.replace(/\/+$/, "");
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  let response: Response;
  try {
    response = await fetch(`${base}/v1/capabilities`, { headers });
  } catch {
    throw new Error(
      `Cannot reach ${base}. Is the gateway running, and does its corsOrigins allow ${location.origin}?`,
    );
  }
  const body = (await response.json().catch(() => null)) as {
    ok?: boolean;
    connections?: { ref: string; adapter: string }[];
    errors?: { message: string }[];
  } | null;
  if (!body?.ok)
    throw new Error(body?.errors?.[0]?.message ?? `The gateway answered HTTP ${response.status}.`);
  return {
    url: base,
    provider: createHttpProvider({ url: base, headers }),
    connections: body.connections ?? [],
  };
}

/** Toolbar button and panel: connect to a gateway, then add its connections as sources. */
export function GatewayControl({
  dashboard,
  gateway,
  onChange,
  setNotice,
}: {
  dashboard: Dashboard;
  gateway: GatewayConnection | null;
  onChange: (gateway: GatewayConnection | null) => void;
  setNotice: (text: string) => void;
}) {
  const uid = useId();
  const [url, setUrl] = useState(() => localStorage.getItem(URL_KEY) ?? "http://localhost:4280");
  const [token, setToken] = useState(() => sessionStorage.getItem(TOKEN_KEY) ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError("");
    try {
      const connected = await connect(url, token);
      localStorage.setItem(URL_KEY, connected.url);
      if (token) sessionStorage.setItem(TOKEN_KEY, token);
      else sessionStorage.removeItem(TOKEN_KEY);
      onChange(connected);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // Reconnect on load when this browser was connected before.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, on mount.
  useEffect(() => {
    if (localStorage.getItem(URL_KEY)) void connect(url, token).then(onChange, () => {});
  }, []);

  function addSource(ref: string, adapter: string) {
    const doc = dashboard.document;
    const id = friendlyId(ref, Object.keys(doc.sources));
    const result = dashboard.execute({
      type: "source.add",
      payload: { id, adapter, connectionRef: ref },
    });
    setNotice(
      result.ok
        ? `Added source ${id}: browse it under Sources`
        : (result.errors[0]?.message ?? "Could not add the source"),
    );
  }

  const used = new Set(Object.values(dashboard.document.sources).map((s) => s.connectionRef));
  return (
    <div className="studio-gateway">
      <button
        type="button"
        popoverTarget={uid}
        aria-label={gateway ? "Gateway connected" : "Gateway"}
        title={gateway ? "Gateway connected" : "Gateway"}
      >
        <Icon name="gateway" />
        <span>Gateway</span>
        {gateway && <i aria-hidden="true" />}
      </button>
      <div id={uid} popover="auto" className="studio-popover" role="dialog" aria-label="Gateway">
        <header>
          <strong>Gateway</strong>
          <button
            type="button"
            aria-label="Close gateway"
            popoverTarget={uid}
            popoverTargetAction="hide"
          >
            <Icon name="close" />
          </button>
        </header>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <label htmlFor={`${uid}-url`}>Gateway URL</label>
          <input
            id={`${uid}-url`}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="http://localhost:4280"
          />
          <label htmlFor={`${uid}-token`}>Token (optional)</label>
          <input
            id={`${uid}-token`}
            type="password"
            autoComplete="off"
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
          <div className="studio-popover-actions">
            <button className="studio-primary" type="submit" disabled={busy || url.trim() === ""}>
              {busy ? "Connecting…" : gateway ? "Reconnect" : "Connect"}
            </button>
            {gateway && (
              <button
                type="button"
                onClick={() => {
                  localStorage.removeItem(URL_KEY);
                  sessionStorage.removeItem(TOKEN_KEY);
                  onChange(null);
                }}
              >
                Disconnect
              </button>
            )}
          </div>
        </form>
        {error && (
          <p className="studio-error" role="alert">
            {error}
          </p>
        )}
        {gateway && (
          <>
            <p className="studio-muted">Connections on {gateway.url}</p>
            {gateway.connections.length === 0 && (
              <p className="studio-muted">This gateway has no connections you may use.</p>
            )}
            <ul className="studio-connections">
              {gateway.connections.map((c) => (
                <li key={c.ref}>
                  <span>
                    {c.ref} <em>{c.adapter}</em>
                  </span>
                  <button
                    type="button"
                    disabled={used.has(c.ref)}
                    onClick={() => addSource(c.ref, c.adapter)}
                  >
                    {used.has(c.ref) ? "Added" : "+ Source"}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
