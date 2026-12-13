"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ListTodo, ExternalLink, MessageCircle } from "lucide-react";
import { clock, reportDomains, type Member, type Report } from "@/lib/types";
import { reportPreview, type ReportTarget } from "@/lib/report-preview";
import { useI18n } from "./i18n-provider";
import { Agent, Avatar, Status } from "./report-detail";

export function TimelineEntry({
  report,
  author,
  project,
  unread,
  pending,
  taskLabels,
  onAuthor,
  onOpen,
}: {
  report: Report;
  author?: Member;
  project?: string;
  unread: boolean;
  pending?: { count: number; first: string };
  taskLabels: Map<string, string>;
  onAuthor: () => void;
  onOpen: (target?: ReportTarget) => void;
}) {
  const { t, locale, timeZone } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const { title, body, links, created_at } = report;
  const preview = useMemo(() => reportPreview(title, body), [title, body]);
  const name = author?.name || t("已离开成员");
  const location = [project || t("未归属"), ...reportDomains(report)].join(
    " / ",
  );
  const tasks = report.todo_ids || [];
  const hidden = Math.max(0, tasks.length - 1) + Math.max(0, links.length - 1);
  const comments = t("{count} 条评论", { count: report.comments.length });
  return (
    <article className="report-row" aria-label={title}>
      <header className="report-meta">
        <button
          className="report-author"
          onClick={onAuthor}
          aria-label={t("筛选成员 {0}", { 0: name })}
          title={name}
        >
          <Avatar member={author} small />
          <strong>{name}</strong>
        </button>
        <Agent name={report.agent} />
        <span className="report-scope" title={location}>
          {location}
        </span>
        <time dateTime={created_at}>{clock(created_at, locale, timeZone)}</time>
        <Status value={report.status} />
      </header>
      <button
        className="report-content"
        onClick={() => onOpen()}
        aria-label={unread ? `${t("未读")} · ${title}` : title}
        aria-haspopup="dialog"
      >
        <span className="report-title">
          {unread && (
            <i
              className="unread-dot"
              title={t("未读")}
              role="img"
              aria-label={t("未读")}
            />
          )}
          {title}
        </span>
        {preview && <span className="report-preview">{preview}</span>}
      </button>
      <footer className="report-resources">
        {(expanded ? tasks : tasks.slice(0, 1)).map((id) => {
          const label = taskLabels.get(id) || t("任务详情");
          return (
            <Link key={id} href={`/todo?todo=${id}`} title={label}>
              <ListTodo size={14} />
              <span>{label}</span>
            </Link>
          );
        })}
        {(expanded ? links : links.slice(0, 1)).map((link, index) => (
          <a
            key={index}
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            title={link.title || link.url}
          >
            <ExternalLink size={13} />
            <span>{link.title || t("交付链接")}</span>
          </a>
        ))}
        {hidden > 0 && (
          <button
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
            aria-label={
              expanded
                ? t("收起")
                : t("展开其余 {count} 项关联", { count: hidden })
            }
          >
            {expanded ? t("收起") : `+${hidden.toLocaleString(locale)}`}
          </button>
        )}
        {pending && (
          <button
            className="report-pending"
            onClick={() => onOpen(`request-${pending.first}`)}
            aria-haspopup="dialog"
          >
            {t("{count} 项待办协作", { count: pending.count })}
          </button>
        )}
        <button
          className="report-comments"
          onClick={() => onOpen("discussion")}
          aria-haspopup="dialog"
          aria-label={comments}
          title={comments}
        >
          <MessageCircle size={14} />
          {comments}
        </button>
      </footer>
    </article>
  );
}
