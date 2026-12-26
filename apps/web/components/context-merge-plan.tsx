"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Files,
  RefreshCw,
} from "lucide-react";
import { useI18n } from "./i18n-provider";
import { Button } from "./ui/button";
import { ContentSkeleton, LoadingStatus } from "./ui/loading-status";
import { ApiError, request, type Meta } from "@/lib/types";
import { reportPreview } from "@/lib/report-preview";
import {
  contextMergeSelection,
  visibleDuplicateGroups,
  type ContextDuplicateGroup,
  type ContextEntry,
} from "@/lib/context";
import type { ContextAIScope } from "@/lib/ai-operations";

export function ContextMergePlan({
  scope,
  directory,
  contextIDs,
  meta,
  busy,
  setBusy,
  onClose,
  onMerged,
}: {
  scope: ContextAIScope;
  directory?: { name: string; teamOnly: boolean };
  contextIDs?: string[];
  meta?: Meta;
  busy: boolean;
  setBusy: (value: boolean) => void;
  onClose: () => void;
  onMerged: (entry: ContextEntry, archived: number) => void;
}) {
  const { t: tr, date } = useI18n();
  const [groups, setGroups] = useState<ContextDuplicateGroup[] | null>(null);
  const [index, setIndex] = useState(0);
  const [target, setTarget] = useState("");
  const [excluded, setExcluded] = useState<string[]>([]);
  const [error, setError] = useState("");
  // Background directory reads must not change a selection under review.
  const [review, setReview] = useState<{
    ids?: string[];
    target?: string;
    copies?: Set<string>;
  }>({ ids: contextIDs });
  const [loading, setLoading] = useState(true);
  const [stale, setStale] = useState(false);
  const operation = useRef({ payload: "", id: "" });
  const saving = useRef(false);
  const params = new URLSearchParams();
  if (directory?.teamOnly) params.set("team_only", "true");
  else if (scope.project) params.set("project", scope.project);
  if (scope.domain) params.set("domain", scope.domain);
  if (scope.member) params.set("member", scope.member);
  const url = "/context-duplicates?" + params;
  const keep = scope.source_id;
  function selectGroup(i: number) {
    setIndex(i);
    setExcluded([]);
    setTarget("");
    setError("");
  }
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    request<{ groups: ContextDuplicateGroup[] }>(url, {
      signal: controller.signal,
    })
      .then((v) => {
        if (controller.signal.aborted) return;
        const next = visibleDuplicateGroups(v.groups, review.ids, keep);
        setGroups(next);
        setStale(false);
        const match = next.findIndex((g) =>
          g.items.some((item) => item.id === review.target),
        );
        const current = next[Math.max(0, match)];
        selectGroup(Math.max(0, match));
        if (review.copies && current) {
          const sameTarget =
            match >= 0 &&
            (!current.required_target_id ||
              current.required_target_id === review.target);
          if (sameTarget) setTarget(review.target!);
          setExcluded(
            current.items
              .filter((item) => !sameTarget || !review.copies?.has(item.id))
              .map((item) => item.id),
          );
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [url, keep, review]);
  const group = groups?.[index];
  const project = meta?.projects.find(
    (p) => p.id === group?.items[0].project_id,
  );
  const retained = group?.required_target_id || target || group?.items[0]?.id;
  const selection =
    group && retained ? contextMergeSelection(group, retained, excluded) : null;
  function recheck() {
    setReview({
      ids: contextIDs,
      target: retained,
      copies: group && new Set(selection?.duplicates.map((item) => item.id)),
    });
  }
  async function merge() {
    if (!selection || saving.current || busy || loading || stale) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const payload = JSON.stringify(selection);
      if (operation.current.payload !== payload)
        operation.current = { payload, id: crypto.randomUUID() };
      const entry = await request<ContextEntry>("/context-merge", {
        method: "POST",
        body: JSON.stringify({
          ...selection,
          operation_id: operation.current.id,
        }),
      });
      onMerged(entry, selection.duplicates.length);
    } catch (e) {
      if (e instanceof ApiError && [403, 404, 409].includes(e.status))
        setStale(true);
      setError((e as Error).message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="context-merge" aria-busy={loading || busy}>
      <div className="context-merge-toolbar">
        <strong>
          {[directory?.name, project?.name !== directory?.name && project?.name]
            .filter(Boolean)
            .join(" · ") || (keep ? tr("当前记录") : tr("当前筛选范围"))}
        </strong>
        <LoadingStatus active={loading || busy} />
        {groups && groups.length > 1 && (
          <>
            <Button
              size="icon"
              variant="ghost"
              type="button"
              aria-label={tr("上一组")}
              disabled={busy || loading || stale || !index}
              onClick={() => selectGroup(index - 1)}
            >
              <ChevronLeft size={15} />
            </Button>
            <span>
              {index + 1} / {groups.length}
            </span>
            <Button
              size="icon"
              variant="ghost"
              type="button"
              aria-label={tr("下一组")}
              disabled={busy || loading || stale || index === groups.length - 1}
              onClick={() => selectGroup(index + 1)}
            >
              <ChevronRight size={15} />
            </Button>
          </>
        )}
        <Button
          size="icon"
          type="button"
          variant="ghost"
          aria-label={tr("重新检查")}
          title={tr("重新检查")}
          disabled={busy || loading}
          onClick={recheck}
        >
          <RefreshCw size={14} />
        </Button>
      </div>
      {!groups && loading ? (
        <ContentSkeleton rows={3} />
      ) : group ? (
        <>
          <div className="context-merge-preview">
            <strong>
              <Files size={14} />
              {tr("{count} 篇正文相同", { count: group.items.length })}
            </strong>
            <p>{reportPreview("", group.preview) || group.preview}</p>
          </div>
          <fieldset disabled={busy || loading || stale}>
            <legend>
              {tr(
                keep
                  ? "保留当前文档"
                  : group.required_target_id
                    ? "保留已被引用的文档"
                    : "选择要保留的文档",
              )}
            </legend>
            <div className="context-merge-options" key={index}>
              {group.items.map((item) => {
                const selected = retained === item.id;
                const author = meta?.members.find(
                  (m) => m.id === item.creator_id,
                )?.name;
                return (
                  <div
                    key={item.id}
                    data-kept={selected}
                    className="context-merge-option"
                  >
                    <label>
                      <input
                        type="radio"
                        name="keep-context"
                        checked={selected}
                        disabled={!!group.required_target_id}
                        onChange={() => {
                          setTarget(item.id);
                          setExcluded(excluded.filter((id) => id !== item.id));
                        }}
                      />
                      <span>
                        <b>{item.title}</b>
                        <small>
                          {[
                            author,
                            date(item.updated_at, {
                              year: "numeric",
                              month: "short",
                              day: "numeric",
                            }),
                            tr("{count} 个来源", { count: item.source_count }),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </small>
                      </span>
                    </label>
                    {selected ? (
                      <span>
                        <Check size={14} />
                        {tr("保留")}
                      </span>
                    ) : (
                      <label>
                        <input
                          type="checkbox"
                          aria-label={tr("合并并归档「{title}」", {
                            title: item.title,
                          })}
                          checked={!excluded.includes(item.id)}
                          onChange={(e) =>
                            setExcluded(
                              e.target.checked
                                ? excluded.filter((id) => id !== item.id)
                                : [...excluded, item.id],
                            )
                          }
                        />
                        {tr("归档")}
                      </label>
                    )}
                  </div>
                );
              })}
            </div>
          </fieldset>
          <p className="muted">
            {tr("来源合并到保留的文档，归档副本可追溯。不调用 AI。")}
          </p>
        </>
      ) : (
        !error && (
          <p role="status" className="muted">
            {tr("未发现可合并的相同正文。")}
          </p>
        )
      )}
      {error && (
        <p className="error-text" role="alert">
          {tr(error)}
        </p>
      )}
      <div className="ai-form-actions">
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={onClose}
        >
          {tr(group ? "取消" : "关闭")}
        </Button>
        {stale ? (
          <Button type="button" disabled={loading} onClick={recheck}>
            {tr("重新检查")}
          </Button>
        ) : (
          group && (
            <Button
              type="button"
              disabled={!selection || busy || loading}
              onClick={merge}
            >
              {tr("合并并归档 {count} 篇", {
                count: selection?.duplicates.length || 0,
              })}
            </Button>
          )
        )}
      </div>
    </div>
  );
}
