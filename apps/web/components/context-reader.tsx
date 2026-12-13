"use client";
import { type ReactNode, useState } from "react";
import Link from "next/link";
import { type Meta } from "@/lib/types";
import {
  type ContextEntry,
  type ContextNode,
  contextKinds,
  contextStates,
  contextSourceNames,
  contextSourceHref,
} from "@/lib/context";
import { useI18n } from "./i18n-provider";
import { DialogTitle } from "./ui/dialog";
import { Markdown } from "./markdown";

type DocumentProps = {
  value: ContextEntry;
  nodes: ContextNode[];
  onOpen: (id: string) => void;
};

export function ContextSources({ value, nodes, onOpen }: DocumentProps) {
  const { t: tr } = useI18n();
  return (
    <>
      {value.sources.length > 0 && (
        <section>
          <h3>
            {tr("来源")} <span>{value.sources.length}</span>
          </h3>
          {value.sources.map((source) => (
            <div className="context-source" key={source.kind + source.id}>
              <Link
                href={contextSourceHref(source)}
                onNavigate={
                  source.kind === "context"
                    ? (event) => {
                        event.preventDefault();
                        onOpen(source.id);
                      }
                    : undefined
                }
              >
                {contextSourceNames[source.kind]} ·{" "}
                {source.kind === "context"
                  ? nodes.find((n) => n.id === source.id)?.title || source.id
                  : source.id}
              </Link>
              {source.revision && <small>{source.revision}</small>}
              {(source.changed || source.archived || source.needs_review) && (
                <span className="context-warning">{tr("需复核")}</span>
              )}
              {source.quote && <blockquote>{source.quote}</blockquote>}
            </div>
          ))}
        </section>
      )}
      {value.superseded_by && (
        <Link
          href={contextSourceHref({ kind: "context", id: value.superseded_by })}
          onNavigate={(event) => {
            event.preventDefault();
            onOpen(value.superseded_by);
          }}
        >
          {tr("查看替代内容")}
        </Link>
      )}
    </>
  );
}

export function ContextReader({
  value,
  nodes,
  meta,
  onOpen,
  children,
}: DocumentProps & {
  meta: Meta;
  children: ReactNode;
}) {
  const { t: tr, date } = useI18n();
  const [showHistory, setShowHistory] = useState(false);
  const hasSources = value.sources.length > 0 || !!value.superseded_by;
  return (
    <>
      <header className="reader-heading">
        <DialogTitle className="detail-title">{value.title}</DialogTitle>
        <div className="context-meta">
          <span>{tr(contextKinds[value.kind])}</span>
          <span data-state={value.state} className="context-state">
            {tr(contextStates[value.state])}
          </span>
          <span>{date(value.updated_at)}</span>
          <span>{tr(value.visibility === "personal" ? "仅自己" : "团队")}</span>
          {value.needs_review && (
            <strong className="context-warning">
              {tr("来源变化或到期，需复核")}
            </strong>
          )}
          {value.valid_from && (
            <span>
              {tr("生效日期")} {value.valid_from}
            </span>
          )}
          {value.valid_until && (
            <span>
              {tr("有效截至")} {value.valid_until}
            </span>
          )}
          {value.review_on && (
            <span>
              {tr("复核日期")} {value.review_on}
            </span>
          )}
        </div>
        {children}
      </header>
      <div className="reader-layout">
        <article className="reader-main reader-prose" aria-label={value.title}>
          <Markdown title={value.title} onOpenContext={onOpen}>
            {value.body}
          </Markdown>
          {!!value.history?.length && (
            <details
              className="context-reader-history"
              onToggle={(event) => setShowHistory(event.currentTarget.open)}
            >
              <summary>{tr("变更历史")}</summary>
              {showHistory &&
                value.history?.map((h) => (
                  <div className="context-history-entry" key={h.revision}>
                    <small>
                      {date(h.at)} ·{" "}
                      {tr(
                        h.agent === "CoFlow Assistant"
                          ? "AI 助手"
                          : h.actor_kind === "token"
                            ? "Agent"
                            : "人工",
                      )}{" "}
                      ·{" "}
                      {meta.members.find((m) => m.id === h.actor_id)?.name ||
                        h.actor_id}{" "}
                      · r{h.revision}
                    </small>
                    {h.unavailable ? (
                      <p>{tr("来源不可用，历史内容已隐藏")}</p>
                    ) : (
                      <>
                        {h.title && <h3>{h.title}</h3>}
                        <Markdown title={h.title} onOpenContext={onOpen}>
                          {h.body}
                        </Markdown>
                      </>
                    )}
                  </div>
                ))}
            </details>
          )}
        </article>
        {hasSources && (
          <aside className="reader-aside" aria-label={tr("来源")}>
            <ContextSources value={value} nodes={nodes} onOpen={onOpen} />
          </aside>
        )}
      </div>
    </>
  );
}
