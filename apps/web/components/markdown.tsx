"use client";

import { memo, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { reportReadingBody } from "@/lib/report-preview";
import { useI18n } from "./i18n-provider";

type MarkdownProps = {
  children: string;
  title?: string;
  onOpenContext?: (id: string) => void;
  allowImages?: boolean;
  preview?: boolean;
};

// A stable component keeps horizontal scroll position during background refreshes.
function MarkdownTable({ children }: { children?: ReactNode }) {
  const { t: tr } = useI18n();
  return (
    <div
      className="markdown-table"
      role="region"
      aria-label={tr("表格")}
      tabIndex={0}
    >
      <table>{children}</table>
    </div>
  );
}

// Keep the source intact for editing and approvals. Only suppress an exact
// duplicate heading when the surrounding view already presents that title.
export const Markdown = memo(function Markdown({
  children,
  title,
  onOpenContext,
  allowImages,
  preview,
}: MarkdownProps) {
  return (
    <div className="markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          table: MarkdownTable,
          img:
            allowImages && !preview ? "img" : ({ alt }) => <span>{alt}</span>,
          a: ({ children, href, title }) => {
            if (preview || !href) return <>{children}</>;
            const id =
              onOpenContext && /^\/context\/?\?/.test(href)
                ? new URL(href, "https://local.invalid").searchParams.get(
                    "context",
                  )
                : null;
            if (onOpenContext && id)
              return (
                <a
                  href={href}
                  title={title}
                  onClick={(event) => {
                    if (
                      event.ctrlKey ||
                      event.metaKey ||
                      event.shiftKey ||
                      event.altKey ||
                      event.button !== 0
                    )
                      return;
                    event.preventDefault();
                    onOpenContext(id);
                  }}
                >
                  {children}
                </a>
              );
            return (
              <a
                href={href}
                title={title}
                target="_blank"
                rel="noopener noreferrer"
              >
                {children}
              </a>
            );
          },
        }}
      >
        {title ? reportReadingBody(title, children) : children}
      </ReactMarkdown>
    </div>
  );
});
