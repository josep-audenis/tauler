import { fromMarkdown } from "mdast-util-from-markdown";
import type { ReactNode } from "react";

type Root = ReturnType<typeof fromMarkdown>;
type Node = Root["children"][number] | Root;
type Parent = Extract<Node, { children: unknown }>;

/** Only these link targets are followed; anything else (javascript:, data:, relative) is text. */
export function safeHref(url: string): string | undefined {
  return /^(https?:\/\/|mailto:)/i.test(url.trim()) ? url.trim() : undefined;
}

/**
 * Markdown (CommonMark) to React elements. Documents are untrusted, so nothing becomes HTML:
 * raw HTML shows as text, links must be http(s) or mailto, and images show their alt text
 * (loading them would tell a third party who opened the dashboard).
 */
export function renderMarkdown(text: string): ReactNode {
  const tree = fromMarkdown(text);
  const definitions = new Map<string, string>();
  for (const node of tree.children)
    if (node.type === "definition") definitions.set(node.identifier, node.url);

  const children = (node: Parent) => node.children.map((child, i) => render(child as Node, i));
  function link(url: string | undefined, node: Parent, key: number) {
    const href = url === undefined ? undefined : safeHref(url);
    return href ? (
      <a key={key} href={href} target="_blank" rel="noopener noreferrer nofollow">
        {children(node)}
      </a>
    ) : (
      <span key={key}>{children(node)}</span>
    );
  }

  function render(node: Node, key: number): ReactNode {
    switch (node.type) {
      case "root":
        return children(node);
      case "paragraph":
        return <p key={key}>{children(node)}</p>;
      case "heading": {
        const Tag = `h${node.depth}` as const;
        return <Tag key={key}>{children(node)}</Tag>;
      }
      case "text":
        return node.value;
      case "emphasis":
        return <em key={key}>{children(node)}</em>;
      case "strong":
        return <strong key={key}>{children(node)}</strong>;
      case "inlineCode":
        return <code key={key}>{node.value}</code>;
      case "code":
        return (
          <pre key={key}>
            <code>{node.value}</code>
          </pre>
        );
      case "blockquote":
        return <blockquote key={key}>{children(node)}</blockquote>;
      case "list":
        return node.ordered ? (
          <ol key={key} start={node.start ?? undefined}>
            {children(node)}
          </ol>
        ) : (
          <ul key={key}>{children(node)}</ul>
        );
      case "listItem":
        // Tight list items hold a single paragraph: render its content without the <p>.
        return (
          <li key={key}>
            {node.spread
              ? children(node)
              : node.children.map((c, i) =>
                  c.type === "paragraph" ? children(c) : render(c as Node, i),
                )}
          </li>
        );
      case "thematicBreak":
        return <hr key={key} />;
      case "break":
        return <br key={key} />;
      case "link":
        return link(node.url, node, key);
      case "linkReference":
        return link(definitions.get(node.identifier), node, key);
      case "image":
      case "imageReference":
        return node.alt ?? "";
      case "html":
        return node.value;
      case "definition":
        return null;
      default:
        return null;
    }
  }

  return render(tree, 0);
}
