"use client";
import { ActivityDigest } from "./activity-digest";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { activityGroups, activityHref, activityTitle, type ActivityEntry, type InboxPage } from "@/lib/activity";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { activityFollowsChanged, listActivityFollows, setActivityFollow, type ActivityFollow } from "@/lib/activity-follows";
import { Bell, Check, Inbox, RefreshCw, Sparkles, Star } from "lucide-react";
import { request, type Meta } from "@/lib/types";
import { Button } from "./ui/button";
import { ContentSkeleton, LoadingStatus } from "./ui/loading-status";
import { useI18n } from "./i18n-provider";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "./ui/dialog";

const views = [
  ["recent", "最近动态"],
  ["summary", "AI 总结"],
  ["starred", "星标动态"],
  ["all", "收件箱"],
  ["unread", "未读消息"],
  ["response", "可能需要回应"],
  ["activity", "我的动作"],
] as const;
export function InboxWorkspace({ meta }: { meta: Meta }) {
  const demo = meta.mode === "local-demo";
  const { t, date, locale } = useI18n();
  const search = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const view = views.find(([id]) => id === search.get("view"))?.[0] ?? "recent";
  function setView(id: string) {
    const query = new URLSearchParams(search.toString());
    if (id === "recent") query.delete("view"); else query.set("view", id);
    router.push(query.size ? pathname + "?" + query : pathname, { scroll: false });
  }
  const [pages, setPages] = useState<Partial<Record<string, InboxPage>>>({});
  const [activity, setActivity] = useState<Partial<Record<string, ActivityEntry[]>>>({});
  const generation = useRef(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [follows, setFollows] = useState<ActivityFollow[]>();
  const [headerTarget, setHeaderTarget] = useState<HTMLElement | null>(null);
  const [manage, setManage] = useState(false);
  const [followError, setFollowError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => setHeaderTarget(document.getElementById("activity-header-actions")), []);
  const feedView = view === "activity" ? "mine" : view === "recent" || view === "starred" ? view : "";
  useEffect(() => {
    if (demo) return;
    const reload = () => setRefresh((value) => value + 1);
    window.addEventListener(activityFollowsChanged, reload);
    window.addEventListener("focus", reload);
    return () => {
      window.removeEventListener(activityFollowsChanged, reload);
      window.removeEventListener("focus", reload);
    };
  }, [demo]);
  useEffect(() => {
    if (demo || view === "summary") return;
    let active = true;
    generation.current++;
    setLoadingMore(false);
    setLoading(true);
    setError("");
    const read = feedView
      ? request<{ items: ActivityEntry[] }>(`/activity?view=${feedView}`).then(({ items }) => {
          if (active) setActivity((current) => ({ ...current, [feedView]: items }));
        })
      : request<InboxPage>(`/notifications?view=${view}&limit=50`).then((page) => {
          if (active) setPages((current) => ({ ...current, [view]: page }));
        });
    void read.catch((failure: Error) => {
      if (active) setError(failure.message);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; generation.current++; };
  }, [view, feedView, refresh, demo]);

  useEffect(() => {
    if (!manage) return;
    let active = true;
    setFollowError("");
    void listActivityFollows()
      .then(({ items }) => { if (active) setFollows(items); })
      .catch((failure: Error) => { if (active) setFollowError(failure.message); });
    return () => { active = false; };
  }, [manage]);

  async function toggleFollow(kind: ActivityFollow["kind"], id: string) {
    if (!follows || busy) return;
    const following = !follows.some((item) => item.kind === kind && item.target_id === id);
    setBusy(true);
    setFollowError("");
    try {
      await setActivityFollow(kind, id, following);
      setFollows((items) => following
        ? [...(items ?? []), { kind, target_id: id }]
        : items?.filter((item) => item.kind !== kind || item.target_id !== id));
    } catch (failure) {
      setFollowError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function mark(id: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await request("/notifications/read", {
        method: "POST",
        body: JSON.stringify({ id }),
      });
      setRefresh((value) => value + 1);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const page = pages[view];
  const items = feedView ? activity[feedView] : page?.items;
  async function loadMore() {
    if (!page?.next_cursor || loadingMore || loading) return;
    const version = generation.current;
    setLoadingMore(true);
    setError("");
    try {
      const next = await request<InboxPage>(`/notifications?view=${view}&limit=50&cursor=${encodeURIComponent(page.next_cursor)}`);
      if (generation.current === version) {
        setPages((current) => ({ ...current, [view]: { ...next, items: [...page.items, ...next.items] } }));
      }
    } catch (failure) {
      if (generation.current === version) setError((failure as Error).message);
    } finally {
      if (generation.current === version) setLoadingMore(false);
    }
  }
  function row(item: ActivityEntry) {
    const {label, subject} = activityTitle(item);
    const unread = "read_at" in item && !item.read_at;
    const actor = meta.members.find((member) => member.id === item.actor_id)?.name;
    const projectName = (id?: string) => meta.projects.find((project) => project.id === id)?.name ?? (id || t("未分类"));
    const project = item.action === "project-move"
      ? projectName(item.previous_project_id) + " → " + projectName(item.project_id)
      : item.project_id ? projectName(item.project_id) : "";
    return (
      <div className={unread ? "activity-row unread" : "activity-row"} key={item.id}>
        <Link href={activityHref(item)}>
          {item.starred ? <Star size={16} /> : unread ? <Bell size={16} /> : <Inbox size={16} />}
          <span>
            <strong>{t(label)}{locale === "zh-CN" ? "：" : ": "}{subject}</strong>
            <small>{[actor, project, date(item.created_at, { dateStyle: "medium", timeStyle: "short" })].filter(Boolean).join(" · ")}</small>
          </span>
        </Link>
        {unread && <Button type="button" size="icon" variant="ghost" aria-label={t("标为已读")} disabled={busy} onClick={() => void mark(item.id)}><Check size={15} /></Button>}
      </div>
    );
  }
  return (
    <section className="personal-inbox" aria-label="Activity">
      <Dialog open={manage} onOpenChange={setManage}>
        {view !== "summary" && headerTarget && createPortal(
          <>
            <LoadingStatus active={!demo && loading && items !== undefined} />
            <Button variant="ghost" size="icon" disabled={demo || loading}
              aria-label={t("刷新")} title={t("刷新")} onClick={() => setRefresh((value) => value + 1)}>
              <RefreshCw size={15} />
            </Button>
            <DialogTrigger asChild>
              <Button variant="outline" size="sm" disabled={demo} aria-label={t("管理星标")}>
                <Star size={14} /> <span>{t("管理星标")}</span>
              </Button>
            </DialogTrigger>
          </>,
          headerTarget,
        )}
        <DialogContent className="info-dialog activity-follows-dialog">
          <DialogTitle className="modal-title">{t("管理星标")}</DialogTitle>
          <DialogDescription className="modal-description">{t("在这里管理关注的项目、成员、简报和任务。")}</DialogDescription>
          {followError && <p className="error-text" role="alert">{t(followError)}</p>}
          {!follows && !followError && <ContentSkeleton variant="list" />}
          {follows && (
            <div className="activity-follows">
              {([
                ["project", "项目", meta.projects],
                ["member", "成员", meta.members.filter((member) => member.id !== meta.current_user)],
                ["todo", "任务", follows.filter((item) => item.kind === "todo").map((item) => ({ id: item.target_id, name: item.title || item.target_id }))],
                ["report", "简报", follows.filter((item) => item.kind === "report").map((item) => ({
                  id: item.target_id, name: item.title ?? item.target_id,
                }))],
              ] as const).map(([kind, label, choices]) => (
                <section key={kind} aria-label={t(label)}>
                  <h3>{t(label)}</h3>
                  {choices.length === 0 && (
                    <p className="muted">{t(kind === "todo" ? "可在任务详情中关注任务。" : kind === "report" ? "可在简报详情中添加星标。" : "暂无可星标的项目或成员。")}</p>
                  )}
                  {choices.map(({ id, name }) => {
                    const selected = follows.some((item) => item.kind === kind && item.target_id === id);
                    return (
                      <Button key={id} variant="ghost" size="sm" aria-pressed={selected} disabled={busy} onClick={() => void toggleFollow(kind, id)}>
                        <Star size={15} fill={selected ? "currentColor" : "none"} /> {name}
                      </Button>
                    );
                  })}
                </section>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
      <div className="viewbar activity-viewbar">
        <div className="view-tabs" role="group" aria-label={t("筛选动态")}>
          {views.map(([id, label]) => (
            <button key={id} type="button" className={view === id ? "active" : ""}
              aria-pressed={view === id} onClick={() => setView(id)}>
              {id === "summary" && <Sparkles size={14} aria-hidden="true" />}{t(label)}{page && id === "unread" ? ` (${page.unread_count})` : page && id === "response" ? ` (${page.response_count})` : ""}
            </button>
          ))}
        </div>
        {view !== "summary" && !feedView && (
          <button className="trash-toggle" type="button" disabled={demo || busy || !page?.unread_count} onClick={() => void mark("")}>
            {t("全部标为已读")}
          </button>
        )}
      </div>
      {view === "summary" ? <ActivityDigest key={meta.team.id+":"+meta.current_user} meta={meta} header={headerTarget} /> : <>
      {error && (
        <p className="error-text" role="alert">
          {t(error)}
        </p>
      )}
      {demo ? (
        <p className="muted">{t("在团队空间查看自己的通知和动作。")}</p>
      ) : !items && !error ? (
        <ContentSkeleton variant="list" />
      ) : items?.length ? (
        <ul className="personal-inbox-list">
          {(feedView ? activityGroups(items) : items.map((item) => [item])).map(([first, ...rest]) => (
            <li key={first.id}>
              {row(first)}
              {rest.length > 0 && <details className="activity-edits">
                <summary>{t("另有 {count} 次编辑", { count: rest.length })}</summary>
                {rest.map(row)}
              </details>}
            </li>
          ))}
        </ul>
      ) : (
        items && <p className="muted">{t(view === "starred" ? "暂无星标相关动态。" : feedView ? "最近没有符合条件的动态。" : "这个列表暂时没有消息。")}</p>
      )}
      {!feedView && page?.next_cursor && <Button size="sm" variant="outline" disabled={loading || loadingMore} onClick={() => void loadMore()}>{t("加载更多")}</Button>}
      </>}
    </section>
  );
}
