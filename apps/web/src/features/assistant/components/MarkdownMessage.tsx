import React from "react";

interface MarkdownMessageProps {
  content: string;
}

function isSafeHref(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith("/")) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const INLINE_TOKEN_PATTERN =
  "(`[^`\\n]+`|\\*\\*\\*[^*\\n]+?\\*\\*\\*|\\*\\*[^*\\n]+?\\*\\*|__[^_\\n]+?__|~~[^~\\n]+?~~|\\*[^*\\n]+?\\*|(?<![A-Za-z0-9])_[^_\\n]+?_(?![A-Za-z0-9])|\\[[^\\]\\n]+\\]\\([^)\\n]+\\))";

function renderInline(
  text: string,
  keyPrefix: string,
  depth = 0
): React.ReactNode[] {
  if (!text || depth > 8) return [text];

  const nodes: React.ReactNode[] = [];
  const regex = new RegExp(INLINE_TOKEN_PATTERN, "g");
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let partIdx = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match[0].length === 0) {
      regex.lastIndex++;
      continue;
    }
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${partIdx++}`;

    if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={key}
          className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[12px] text-content-primary"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("***") && token.endsWith("***")) {
      nodes.push(
        <strong key={key} className="font-semibold italic">
          {renderInline(token.slice(3, -3), key, depth + 1)}
        </strong>
      );
    } else if (
      (token.startsWith("**") && token.endsWith("**")) ||
      (token.startsWith("__") && token.endsWith("__"))
    ) {
      nodes.push(
        <strong key={key} className="font-semibold text-content-primary">
          {renderInline(token.slice(2, -2), key, depth + 1)}
        </strong>
      );
    } else if (token.startsWith("~~") && token.endsWith("~~")) {
      nodes.push(
        <del key={key} className="opacity-75">
          {renderInline(token.slice(2, -2), key, depth + 1)}
        </del>
      );
    } else if (
      (token.startsWith("*") && token.endsWith("*")) ||
      (token.startsWith("_") && token.endsWith("_"))
    ) {
      nodes.push(
        <em key={key} className="italic">
          {renderInline(token.slice(1, -1), key, depth + 1)}
        </em>
      );
    } else if (token.startsWith("[")) {
      const sepIdx = token.indexOf("](");
      const label = token.slice(1, sepIdx);
      const href = token.slice(sepIdx + 2, -1);
      if (isSafeHref(href)) {
        const isExternal = href.startsWith("http");
        nodes.push(
          <a
            key={key}
            href={href}
            target={isExternal ? "_blank" : undefined}
            rel={isExternal ? "noopener noreferrer" : undefined}
            className="text-accent underline underline-offset-2 hover:opacity-85"
          >
            {renderInline(label, key, depth + 1)}
          </a>
        );
      } else {
        nodes.push(token);
      }
    } else {
      nodes.push(token);
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|") || !trimmed.includes("-")) return false;
  return /^\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/.test(trimmed);
}

function parseTableCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((c) => c.trim());
}

function isBlockBoundary(line: string): boolean {
  const trimmed = line.trim();
  return (
    trimmed === "" ||
    trimmed.startsWith("```") ||
    /^#{1,6}\s+/.test(trimmed) ||
    /^>\s?/.test(trimmed) ||
    /^(-{3,}|\*{3,}|_{3,})$/.test(trimmed) ||
    /^[-*+]\s+/.test(trimmed) ||
    /^\d+\.\s+/.test(trimmed)
  );
}

export const MarkdownMessage: React.FC<MarkdownMessageProps> = ({ content }) => {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let blockIdx = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed === "") {
      i++;
      continue;
    }

    const key = `md-${blockIdx++}`;

    // Fenced code block (also tolerates unclosed fence during streaming)
    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length && lines[i].trim().startsWith("```")) {
        i++;
      }
      blocks.push(
        <div
          key={key}
          className="rounded-xl border border-border-subtle bg-canvas overflow-hidden"
        >
          {lang && (
            <div className="border-b border-border-subtle px-3 py-1 text-[10px] font-mono uppercase tracking-wider text-content-muted">
              {lang}
            </div>
          )}
          <pre className="p-3 overflow-x-auto text-xs font-mono text-content-primary leading-relaxed">
            <code>{codeLines.join("\n")}</code>
          </pre>
        </div>
      );
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={key} className="border-border-subtle my-1" />);
      i++;
      continue;
    }

    // Heading
    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const cls =
        level === 1
          ? "text-base font-bold text-content-primary pt-1"
          : level === 2
            ? "text-sm font-bold text-content-primary pt-1"
            : "text-sm font-semibold text-content-primary pt-0.5";
      blocks.push(
        <div key={key} className={cls}>
          {renderInline(text, key)}
        </div>
      );
      i++;
      continue;
    }

    // Table
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const headers = parseTableCells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim() !== "") {
        rows.push(parseTableCells(lines[i]));
        i++;
      }
      blocks.push(
        <div
          key={key}
          className="overflow-x-auto rounded-xl border border-border-subtle bg-canvas"
        >
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-border-subtle bg-surface/80">
                {headers.map((h, hi) => (
                  <th
                    key={`${key}-h-${hi}`}
                    className="px-3 py-2 font-semibold text-content-primary"
                  >
                    {renderInline(h, `${key}-h-${hi}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr
                  key={`${key}-r-${ri}`}
                  className="border-b border-border-subtle last:border-b-0"
                >
                  {headers.map((_, ci) => (
                    <td
                      key={`${key}-r-${ri}-c-${ci}`}
                      className="px-3 py-2 text-content-secondary"
                    >
                      {renderInline(row[ci] ?? "", `${key}-r-${ri}-c-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      blocks.push(
        <blockquote
          key={key}
          className="border-l-2 border-accent pl-3 py-0.5 text-content-secondary italic space-y-1"
        >
          {quoteLines.map((ql, qi) => (
            <p key={`${key}-q-${qi}`}>{renderInline(ql, `${key}-q-${qi}`)}</p>
          ))}
        </blockquote>
      );
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const listItems: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        listItems.push(lines[i].trim().replace(/^[-*+]\s+/, ""));
        i++;
      }
      blocks.push(
        <ul key={key} className="list-disc pl-5 space-y-1 text-content-primary">
          {listItems.map((li, idx) => (
            <li key={`${key}-ul-${idx}`} className="break-words">
              {renderInline(li, `${key}-ul-${idx}`)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const listItems: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        listItems.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i++;
      }
      blocks.push(
        <ol
          key={key}
          className="list-decimal pl-5 space-y-1 text-content-primary"
        >
          {listItems.map((li, idx) => (
            <li key={`${key}-ol-${idx}`} className="break-words">
              {renderInline(li, `${key}-ol-${idx}`)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (preserve line breaks cleanly within a paragraph)
    const paraLines: string[] = [line];
    i++;
    while (
      i < lines.length &&
      !isBlockBoundary(lines[i]) &&
      !(
        lines[i].includes("|") &&
        i + 1 < lines.length &&
        isTableSeparatorLine(lines[i + 1])
      )
    ) {
      paraLines.push(lines[i]);
      i++;
    }

    blocks.push(
      <p key={key} className="break-words leading-relaxed">
        {paraLines.map((pl, pi) => (
          <React.Fragment key={`${key}-p-${pi}`}>
            {pi > 0 && <br />}
            {renderInline(pl, `${key}-p-${pi}`)}
          </React.Fragment>
        ))}
      </p>
    );
  }

  return <div className="space-y-2.5 text-sm">{blocks}</div>;
};
