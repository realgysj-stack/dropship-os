import type { ReactNode } from "react";
import type { RichTextProps } from "../contract";

/**
 * Free-form prose block. The merchant's copy is plain text: blank lines start a new
 * paragraph and single line breaks are kept, so nothing has to be sanitised or trusted as HTML.
 */

function paragraphs(body: string): string[] {
  return body
    .split(/\n[ \t]*\n/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);
}

function withBreaks(block: string): ReactNode[] {
  return block.split("\n").map((line, index) => (
    <span key={index}>
      {index > 0 ? <br /> : null}
      {line}
    </span>
  ));
}

export function RichTextSection({ title, body, align }: RichTextProps) {
  const blocks = paragraphs(body);
  if (!title && blocks.length === 0) return null;

  return (
    <section className={`sf-sec sf-sec-rich-text sf-align-${align}`}>
      <div className="sf-wrap">
        {title ? (
          <header className="sf-head">
            <h2 className="sf-title">{title}</h2>
          </header>
        ) : null}
        {blocks.length > 0 ? (
          <div className="sf-body">
            <div className="sf-prose">
              {blocks.map((block, index) => (
                <p key={index}>{withBreaks(block)}</p>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
