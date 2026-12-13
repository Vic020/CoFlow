"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  MessageCircle,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useI18n } from "./i18n-provider";
import { Button } from "./ui/button";
import { DialogTitle, DialogDescription } from "./ui/dialog";
import { DeleteAction, TrashList } from "./content-actions";
import { RememberContext } from "./context-workspace";
import { ReportTodos } from "./report-todos";
import { ReportStar } from "./report-star";
import { ReportCompose } from "./report-compose";
import { ClassificationEditor } from "./catalog-manager";
import { CollaborationPanel, ReportHistory } from "./collaboration-panel";
import { publicDemo } from "@/lib/runtime";
import { reportReadingBody, type ReportTarget } from "@/lib/report-preview";
import {
  reportDomains,
  request,
  statuses,
  type Meta,
  type Member,
  type Report,
  type Collaboration,
} from "@/lib/types";

export function Avatar({
  member,
  small = false,
}: {
  member?: Member;
  small?: boolean;
}) {
  return (
    <span
      className={`avatar ${member?.color || "mint"} ${small ? "small" : ""}`}
      aria-hidden="true"
    >
      {member?.avatar_data ? (
        <img src={member.avatar_data} alt="" />
      ) : (
        member?.name.slice(0, 1) || "?"
      )}
    </span>
  );
}
export function Agent({ name }: { name: string }) {
  const { t: tr } = useI18n();
  const label =
    !name || ["手动上报", "其他 Agent"].includes(name)
      ? tr(name || "手动上报")
      : name;
  const claude = name?.includes("Claude");
  return (
    <span className="agent" title={label}>
      <span
        aria-hidden="true"
        className={claude ? "claude-mark" : "codex-mark"}
      >
        {claude ? "✳" : "◉"}
      </span>
      {label}
    </span>
  );
}
export function Status({ value }: { value: string }) {
  const { t: tr } = useI18n();
  const s = statuses[value] || statuses.progress;
  return (
    <span className={`status ${s.className}`}>
      <i />
      {tr(s.label)}
    </span>
  );
}
export const Markdown = memo(function Markdown({
  children,
}: {
  children: string;
}) {
  return (
    <div className="markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ children, href }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
});

export function ReportDetail({
  report: r,
  collaborations,
  openTarget,
  meta,
  onChange,
  onSaved,
  onDeleted,
}: {
  report: Report;
  collaborations: Collaboration[];
  openTarget?: ReportTarget;
  meta: Meta;
  onChange: () => void;
  onSaved: (s: string) => void;
  onDeleted: () => void;
}) {
  const { t: tr, locale, date: formatDate } = useI18n();
  const discussion = useRef<HTMLHeadingElement>(null);
  const [body, setBody] = useState(""),
    [busy, setBusy] = useState(false),
    [actionError, setActionError] = useState(""),
    [commentError, setCommentError] = useState("");
  const [replyTo, setReplyTo] = useState<string>("");
  const [mentions, setMentions] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const commentIDs = useMemo(
    () => new Set(r.comments.map((comment) => comment.id)),
    [r.comments],
  );
  const canEdit =
    r.author_id === meta.current_user ||
    (meta.mode !== "local-demo" && meta.role === "admin");
  useEffect(() => {
    const target = openTarget;
    if (!target) return;
    if (target.startsWith("request-")) setCollapsed(false);
    const frame = requestAnimationFrame(() => {
      if (target === "discussion") discussion.current?.focus();
      else document.getElementById(target)?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [r.id, openTarget]);
  const author = meta.members.find((m) => m.id === r.author_id);
  const otherMembers = meta.members.filter((m) => m.id !== meta.current_user);
  const teamMode = meta.mode !== "local-demo";
  const hasSidebar = teamMode || publicDemo || r.links.length > 0;
  const panelLabel = tr(collapsed ? "展开关联信息" : "收起关联信息");
  async function comment(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    setCommentError("");
    try {
      await request(`/reports/${r.id}/comments`, {
        method: "POST",
        body: JSON.stringify({
          body,
          mentions,
          parent_id: replyTo || undefined,
        }),
      });
      setBody("");
      setMentions([]);
      setReplyTo("");
      onChange();
      onSaved("评论已发布");
    } catch (e) {
      setCommentError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function resolve() {
    setBusy(true);
    setActionError("");
    try {
      await request(`/reports/${r.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "resolved",
        }),
      });
      onChange();
      onSaved("已标记解决");
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (editing)
    return (
      <div className="detail-body report-edit-body">
        <DialogTitle className="modal-title">{tr("编辑简报")}</DialogTitle>
        <DialogDescription className="sr-only">
          {tr("修改标题、内容、分类和交付链接，保留原始来源与讨论。")}
        </DialogDescription>
        <ReportCompose
          meta={meta}
          report={r}
          onStale={onChange}
          onCancel={() => setEditing(false)}
          onDone={() => {
            setEditing(false);
            onChange();
            onSaved("简报已更新");
          }}
        />
      </div>
    );
  return (
    <>
      <header className="report-heading">
        <DialogTitle className="detail-title">{r.title}</DialogTitle>
        <DialogDescription className="detail-source">
          <Avatar member={author} small />
          <strong>{author?.name || tr("已离开成员")}</strong>
          <Agent name={r.agent} />
          <time dateTime={r.created_at}>
            {formatDate(r.created_at, {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </time>
          <span className="detail-project">
            <span>
              {meta.projects.find((p) => p.id === r.project_id)?.name ||
                tr("未归属")}
              {" / "}
              {reportDomains(r).join(" · ") || tr("未分类")}
            </span>
            <Status value={r.status} />
          </span>
        </DialogDescription>
        <div className="report-detail-actions">
          <RememberContext
            meta={meta}
            kind="report"
            id={r.id}
            title={r.title}
            body={r.body}
            project={r.project_id}
            domains={r.domains}
            revision={r.updated_at}
          />
          {meta.mode !== "local-demo" && (
            <ReportStar
              key={`${meta.team.id}:${meta.current_user}:${r.id}`}
              id={r.id}
            />
          )}
          <Button
            variant="ghost"
            size="sm"
            aria-label={tr("复制链接")}
            title={tr("复制链接")}
            onClick={async () => {
              try {
                const url = new URL(window.location.href);
                if (!url.pathname.replace(/\/$/, "").endsWith("/calendar"))
                  url.search = "";
                url.hash = "";
                url.searchParams.set("report", r.id);
                await navigator.clipboard.writeText(url.toString());
                setActionError("");
                onSaved("链接已复制");
              } catch {
                setActionError("复制失败，请重试");
              }
            }}
          >
            <Link2 size={14} />
            <span className="report-secondary-action-label">
              {tr("复制链接")}
            </span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label={tr("复制 source_id")}
            title={tr("复制 source_id")}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(r.source_id);
                setActionError("");
                onSaved("source_id 已复制");
              } catch {
                setActionError("复制失败，请重试");
              }
            }}
          >
            <Copy size={14} />
            <span className="report-secondary-action-label">
              {tr("复制 source_id")}
            </span>
          </Button>
          {canEdit && (
            <Button
              variant="outline"
              size="sm"
              title={tr("编辑")}
              aria-label={tr("编辑")}
              onClick={() => setEditing(true)}
            >
              <Pencil />
              <span className="compact-action-label">{tr("编辑")}</span>
            </Button>
          )}
          {meta.mode !== "local-demo" && canEdit && (
            <DeleteAction
              path={`/reports/${r.id}`}
              updatedAt={r.updated_at}
              onDeleted={onDeleted}
            />
          )}
          {canEdit && ["blocked", "review"].includes(r.status) && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              title={tr("标记解决")}
              aria-label={tr("标记解决")}
              onClick={() => void resolve()}
            >
              <Check />
              <span className="compact-action-label">{tr("标记解决")}</span>
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="jump-discussion"
            aria-label={tr("{count} 条评论", { count: r.comments.length })}
            onClick={() => discussion.current?.focus()}
          >
            <MessageCircle />
            <span className="compact-action-label">{tr("讨论")}</span>{" "}
            {r.comments.length.toLocaleString(locale)}
          </Button>
          {hasSidebar && (
            <Button
              variant="ghost"
              size="sm"
              className="report-panel-toggle"
              title={panelLabel}
              aria-label={panelLabel}
              aria-controls="report-related"
              aria-expanded={!collapsed}
              onClick={() => setCollapsed(!collapsed)}
            >
              {collapsed ? <PanelRightOpen /> : <PanelRightClose />}
            </Button>
          )}
        </div>
        {actionError && (
          <p role="alert" className="error-text">
            {tr(actionError)}
          </p>
        )}
      </header>
      <div className="report-reader" data-collapsed={collapsed}>
        <div className="report-main">
          <article className="report-prose" aria-label={r.title}>
            <Markdown>{reportReadingBody(r.title, r.body)}</Markdown>
            {r.model && (
              <p className="source-note">
                {tr("来源 Model：")}
                {r.model}
              </p>
            )}
          </article>
          <section className="report-discussion">
            <div className="discussion-heading">
              <h3 ref={discussion} tabIndex={-1}>
                {tr("讨论")}
              </h3>
              <span>{r.comments.length.toLocaleString(locale)}</span>
            </div>
            {r.comments.length ? (
              r.comments.map((c) => {
                const m = meta.members.find((m) => m.id === c.author_id);
                return (
                  <div
                    className="comment"
                    id={`comment-${c.id}`}
                    tabIndex={-1}
                    key={c.id}
                  >
                    <Avatar member={m} small />
                    <div>
                      <div className="comment-source">
                        <strong>{m?.name || tr("已离开成员")}</strong>
                        <time dateTime={c.created_at}>
                          {formatDate(c.created_at, {
                            month: "short",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </time>
                        {meta.mode !== "local-demo" &&
                          (c.author_id === meta.current_user ||
                            meta.role === "admin") && (
                            <DeleteAction
                              path={`/reports/${r.id}/comments/${c.id}`}
                              onDeleted={() => {
                                onChange();
                                onSaved("评论已移至回收站");
                              }}
                            />
                          )}
                      </div>
                      {c.parent_id && commentIDs.has(c.parent_id) && (
                        <a
                          href={`#comment-${c.parent_id}`}
                          className="report-text-link"
                        >
                          {tr("查看被回复的评论")}
                        </a>
                      )}
                      <Markdown>{c.body}</Markdown>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setReplyTo(c.id);
                          document.getElementById("comment-body")?.focus();
                        }}
                      >
                        {tr("回复评论")}
                      </Button>
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="discussion-empty">
                {tr("还没有评论。可以补充反馈，或讨论下一步。")}
              </p>
            )}
            <form className="comment-form" onSubmit={comment}>
              {replyTo && (
                <div className="ai-manager-row">
                  <span>{tr("正在回复评论")}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setReplyTo("")}
                  >
                    {tr("取消")}
                  </Button>
                </div>
              )}
              <label htmlFor="comment-body">
                {tr("以 {name} 的身份回复", {
                  name:
                    meta.members.find((m) => m.id === meta.current_user)
                      ?.name || tr("当前成员"),
                })}
              </label>
              <textarea
                id="comment-body"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder={tr("分享反馈或协作建议，支持 Markdown…")}
                rows={2}
                maxLength={4000}
              />
              {teamMode && otherMembers.length > 0 && (
                <details className="comment-mentions">
                  <summary>
                    @ {tr("提醒成员")}
                    {mentions.length > 0 &&
                      ` (${mentions.length.toLocaleString(locale)})`}
                  </summary>
                  <div className="mention-picker">
                    {otherMembers.map((m) => (
                      <label key={m.id}>
                        <input
                          type="checkbox"
                          checked={mentions.includes(m.id)}
                          onChange={(e) =>
                            setMentions((old) =>
                              e.target.checked
                                ? [...old, m.id]
                                : old.filter((id) => id !== m.id),
                            )
                          }
                        />
                        @{m.name}
                      </label>
                    ))}
                  </div>
                </details>
              )}
              <div className="comment-form-footer">
                <span className="error-text" role="alert">
                  {tr(commentError)}
                </span>
                <Button size="sm" type="submit" disabled={busy || !body.trim()}>
                  {busy ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <MessageCircle />
                  )}
                  {tr("发布评论")}
                </Button>
              </div>
            </form>
            {meta.mode !== "local-demo" && (
              <details className="deleted-comments">
                <summary>{tr("已删除评论")}</summary>
                <TrashList
                  key={r.updated_at}
                  reportId={r.id}
                  onRestored={() => {
                    onChange();
                    onSaved("评论已恢复");
                  }}
                />
              </details>
            )}
          </section>
        </div>
        {hasSidebar && (
          <aside id="report-related" className="report-related">
            {r.links.length > 0 && (
              <section className="detail-links">
                <h3>
                  {tr("交付链接")}
                  <small>{r.links.length.toLocaleString(locale)}</small>
                </h3>
                {r.links.map((link, index) => (
                  <a
                    key={index}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink size={14} />
                    <span>
                      {link.title || link.url}
                      <small>{new URL(link.url).hostname}</small>
                    </span>
                  </a>
                ))}
              </section>
            )}
            {(teamMode || publicDemo) && (
              <ReportTodos report={r} meta={meta} onChange={onChange} />
            )}
            {teamMode && (
              <>
                <CollaborationPanel
                  report={r}
                  meta={meta}
                  items={collaborations}
                  onChange={onChange}
                />
                <div className="report-maintenance">
                  <ClassificationEditor
                    key={r.id + String(r.classification_locked)}
                    report={r}
                    meta={meta}
                    onChange={onChange}
                  />
                  <ReportHistory
                    id={r.id}
                    meta={meta}
                    updatedAt={r.updated_at}
                  />
                </div>
              </>
            )}
          </aside>
        )}
      </div>
    </>
  );
}
