// @vitest-environment jsdom
import { createDashboard } from "@tauler/core";
import { createDataEngine } from "@tauler/data";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { DashboardViewer } from "./index.js";
import { renderMarkdown, safeHref } from "./markdown.js";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(cleanup);

const html = (text: string) => render(<div>{renderMarkdown(text)}</div>).container.innerHTML;

describe("renderMarkdown", () => {
  it("renders CommonMark blocks and inlines", () => {
    expect(html("# Title\n\nSome **bold**, *em* and `code`.")).toBe(
      "<div><h1>Title</h1><p>Some <strong>bold</strong>, <em>em</em> and <code>code</code>.</p></div>",
    );
    expect(html("- a\n- b\n\n3. c\n4. d")).toBe(
      '<div><ul><li>a</li><li>b</li></ul><ol start="3"><li>c</li><li>d</li></ol></div>',
    );
    expect(html("> quote\n\n---\n\n```\nx < 1\n```")).toBe(
      "<div><blockquote><p>quote</p></blockquote><hr><pre><code>x &lt; 1</code></pre></div>",
    );
  });

  it("never produces HTML from the document", () => {
    const out = html('<script>alert(1)</script>\n\nhi <img src=x onerror="alert(1)">');
    expect(out).not.toContain("<script");
    expect(out).not.toContain("<img");
    expect(out).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("keeps only http(s) and mailto links, opened safely", () => {
    const out = html(
      "[ok](https://example.com) [mail](mailto:a@b.c) [bad](javascript:alert(1)) [rel](/x) [ref][r]\n\n[r]: data:text/html,hi",
    );
    expect(out).toContain(
      '<a href="https://example.com" target="_blank" rel="noopener noreferrer nofollow">ok</a>',
    );
    expect(out).toContain('href="mailto:a@b.c"');
    expect(out).not.toContain("javascript:");
    expect(out).not.toContain("data:");
    expect(out).toContain("<span>bad</span>");
    expect(out).toContain("<span>rel</span>");
    expect(safeHref(" JAVASCRIPT:x")).toBeUndefined();
  });

  it("shows images as their alt text without loading them", () => {
    expect(html("![a chart](https://tracker.example/pixel.gif)")).toBe("<div><p>a chart</p></div>");
  });
});

describe("text widget", () => {
  function show(options: Record<string, unknown>) {
    const dash = createDashboard({ title: "Text" });
    const res = dash.execute({
      type: "widget.add",
      payload: { id: "note", type: "text", options: { content: "**Hello**", ...options } },
    });
    if (!res.ok) throw new Error(JSON.stringify(res.errors));
    render(
      <DashboardViewer document={dash.document} provider={createDataEngine({ adapters: [] })} />,
    );
  }

  it("renders Markdown when asked", async () => {
    show({ markdown: true });
    expect((await screen.findByText("Hello")).tagName).toBe("STRONG");
  });

  it("stays plain text by default", () => {
    show({});
    expect(screen.getByText("**Hello**").tagName).toBe("P");
  });
});
