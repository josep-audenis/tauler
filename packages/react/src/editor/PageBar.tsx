import type { Command, DashboardDocument } from "@tauler/core";
import { useState } from "react";

export interface PageBarProps {
  doc: DashboardDocument;
  page: string | undefined;
  onSelect: (page: string) => void;
  run: (label: string, command: Command | Command[]) => boolean;
  editable: boolean;
}

/** Adds an empty page and opens it. */
export function addPage(
  doc: DashboardDocument,
  run: PageBarProps["run"],
  onSelect: PageBarProps["onSelect"],
) {
  // The first "add" turns a single-page report into two pages: the existing one and a new one.
  const taken = (doc.pages ?? []).map((p) => p.id);
  const commands: Command[] = [];
  if (taken.length === 0) {
    commands.push({ type: "page.add", payload: { id: "page1", title: "Page 1" } });
    taken.push("page1");
  }
  let n = taken.length + 1;
  while (taken.includes(`page${n}`)) n++;
  const id = `page${n}`;
  commands.push({ type: "page.add", payload: { id, title: `Page ${taken.length + 1}` } });
  if (run("Added page", commands)) onSelect(id);
}

/** Page tabs above the canvas: switch, add, rename (double-click) and remove empty pages. */
export function PageBar({ doc, page, onSelect, run, editable }: PageBarProps) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const pages = doc.pages ?? [];

  if (pages.length === 0 && !editable) return null;
  return (
    <div className="tauler-pages tauler-editor-pages" role="tablist" aria-label="Pages">
      {pages.length === 0 && (
        <button type="button" role="tab" aria-selected="true" className="tauler-page-tab">
          Page 1
        </button>
      )}
      {pages.map((p) =>
        renaming === p.id ? (
          <input
            key={p.id}
            className="tauler-page-rename"
            aria-label="Page title"
            defaultValue={p.title}
            // biome-ignore lint/a11y/noAutofocus: the user just asked to rename this tab.
            autoFocus
            onBlur={(e) => {
              const title = e.currentTarget.value.trim();
              setRenaming(null);
              if (title && title !== p.title)
                run("Renamed page", { type: "page.update", payload: { id: p.id, title } });
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") setRenaming(null);
            }}
          />
        ) : (
          <button
            key={p.id}
            type="button"
            role="tab"
            aria-selected={p.id === page}
            className="tauler-page-tab"
            title={editable ? "Double-click to rename" : undefined}
            onClick={() => onSelect(p.id)}
            onDoubleClick={() => editable && setRenaming(p.id)}
          >
            {p.title}
          </button>
        ),
      )}
      {editable && (
        <>
          <button
            type="button"
            className="tauler-link"
            onClick={() => addPage(doc, run, onSelect)}
            aria-label="Add page"
          >
            + Page
          </button>
          {page && pages.length > 1 && (
            <button
              type="button"
              className="tauler-link tauler-danger"
              onClick={() => run("Removed page", { type: "page.remove", payload: { id: page } })}
            >
              Delete page
            </button>
          )}
        </>
      )}
    </div>
  );
}
