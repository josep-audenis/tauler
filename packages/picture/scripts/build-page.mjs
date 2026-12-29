// Bundles the viewer into dist/page.html: one file that needs nothing else and may load nothing.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build, defaultClientConditions } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));

process.env.NODE_ENV = "production"; // whatever runs this: it decides which React is bundled

const [{ output }] = await build({
  root,
  configFile: false,
  logLevel: "warn",
  resolve: { conditions: ["@tauler/source", ...defaultClientConditions] },
  define: { "process.env.NODE_ENV": '"production"' },
  build: {
    write: false,
    target: "es2022",
    minify: true,
    license: { fileName: "licenses.md" },
    lib: { entry: "page/main.tsx", formats: ["iife"], name: "tauler", cssFileName: "page" },
  },
});
const named = (test) => output.find((file) => test(file.fileName));
const text = (file) => String(file?.code ?? file?.source ?? "");
// Nothing in a script may look like the end of it, or like a comment, to the HTML parser.
const js = text(named((n) => n.endsWith(".js"))).replaceAll(/<(?=!--|\/?script)/gi, "\\x3C");
const css = text(named((n) => n.endsWith(".css")));
const licenses = text(named((n) => n.endsWith("licenses.md")));
if (!js || !css || css.includes("</style") || !licenses.includes("echarts"))
  throw new Error("The page was not built as expected.");
const hash = createHash("sha256").update(js).digest("base64");
const policy = `default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'`;
const notice = await readFile(
  createRequire(new URL("../../react/package.json", import.meta.url)).resolve("echarts/NOTICE"),
  "utf8",
);
await mkdir(`${root}/dist`, { recursive: true });
await writeFile(
  `${root}/dist/page.html`,
  `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><title>Tauler</title><style>${css}</style><body><script>${js}</script>\n`,
);
// Not named after licenses: pnpm would take it for the package's own and leave out LICENSE.
await writeFile(
  `${root}/dist/THIRD_PARTY_NOTICES.md`,
  `dist/page.html contains the software below.\n\n${licenses}\n\n## echarts NOTICE\n\n${notice}\n`,
);
