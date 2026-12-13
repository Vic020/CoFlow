"use client";
import { useEffect, useRef, useState } from "react";
import { Check, ClipboardCheck, MessageSquare } from "lucide-react";
import { request, type Meta } from "@/lib/types";
import type { Todo, TodoBoardData } from "@/lib/todo";
import type { ActivityEntry } from "@/lib/activity";
import { useI18n } from "./i18n-provider";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import { Button } from "./ui/button";

// Keep operational decisions separate from the private "reviewed" flag.
// Fetch the live task and board before exposing the decision controls.
export function DigestActions({
  source,
  meta,
  headers,
}: {
  source: ActivityEntry;
  meta: Meta;
  headers: Record<string, string>;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState<"review" | "comment" | null>(null);
  const [task, setTask] = useState<Todo>();
  const [board, setBoard] = useState<number>();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [refresh, setRefresh] = useState(0);
  const operation = useRef({ input: "", id: "" });
  const todo = source.todo_id,
    report = source.report_id;
  useEffect(() => {
    if (!todo) return;
    let current = true;
    setTask(undefined);
    setError("");
    Promise.all([
      request<Todo>("/todos/" + encodeURIComponent(todo), {
        headers,
        cache: "no-store",
      }),
      request<TodoBoardData>("/todo-board", { headers, cache: "no-store" }),
    ])
      .then(([value, b]) => {
        if (current) {
          setTask(value);
          setBoard(b.revision);
        }
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [todo, headers, refresh]);
  const review = task?.review;
  const canReview =
    review?.state === "pending" &&
    review.reviewer_id === meta.current_user &&
    !task?.archived &&
    !task?.completed_at;
  async function submit(
    action: "comment" | "approve-review" | "request-changes",
  ) {
    if (busy || (!note.trim() && action !== "approve-review")) return;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      if (task) {
        const data = {
          action,
          expected_revision: task.revision,
          board_revision: board,
          body: note.trim(),
        };
        const input = JSON.stringify(data);
        if (operation.current.input !== input)
          operation.current = { id: crypto.randomUUID(), input };
        const next = await request<Todo>(
          "/todos/" + encodeURIComponent(task.id),
          {
            method: "PATCH",
            headers,
            body: JSON.stringify({
              ...data,
              operation_id: operation.current.id,
            }),
          },
        );
        setTask(next);
      } else if (report && action === "comment") {
        await request("/reports/" + encodeURIComponent(report) + "/comments", {
          method: "POST",
          headers,
          body: JSON.stringify({
            body: note.trim(),
            parent_id: source.comment_id || undefined,
          }),
        });
      } else return;
      setNote("");
      setOpen(null);
      setSuccess(
        action === "comment"
          ? "评论已发布"
          : action === "approve-review"
            ? "已通过验收"
            : "已退回修改",
      );
      window.dispatchEvent(new Event("coflow:assistant-change"));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!todo && !report) return null;
  return (
    <>
      {success && (
        <span role="status" className="digest-success">
          <Check size={14} />
          {t(success)}
        </span>
      )}
      {error && !open && (
        <button
          className="error-text"
          title={t(error)}
          onClick={() => setRefresh((n) => n + 1)}
        >
          {t("重试")}
        </button>
      )}
      {canReview && (
        <Button size="sm" variant="outline" onClick={() => setOpen("review")}>
          <ClipboardCheck />
          {t("任务验收")}
        </Button>
      )}
      <Button
        variant="ghost"
        size="sm"
        disabled={!!todo && !task}
        onClick={() => setOpen("comment")}
      >
        <MessageSquare />
        {t(report && source.comment_id ? "回复评论" : "评论")}
      </Button>
      <Dialog
        open={!!open}
        onOpenChange={(v) => {
          if (!v && !busy) {
            setOpen(null);
            setError("");
            setNote("");
          }
        }}
      >
        <DialogContent className="info-dialog digest-settings digest-decision">
          <DialogTitle className="modal-title">
            {t(open === "review" ? "任务验收" : "发表评论")}
          </DialogTitle>
          <DialogDescription>{task?.title || source.title}</DialogDescription>
          {open === "review" && review && (
            <div className="digest-proof">
              <strong>{t("验收标准")}</strong>
              <p>{review.criteria}</p>
              <strong>{t("交付依据")}</strong>
              <p>{review.evidence || t("暂无交付依据")}</p>
            </div>
          )}
          <label>
            {t(open === "review" ? "验收意见（退回时必填）" : "评论")}
            <textarea
              rows={3}
              disabled={busy}
              value={note}
              maxLength={2500}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          {error && (
            <p role="alert" className="error-text">
              {t(error)}{" "}
              {todo && (
                <button
                  onClick={() => {
                    setOpen(null);
                    setRefresh((n) => n + 1);
                  }}
                >
                  {t("刷新")}
                </button>
              )}
            </p>
          )}
          <div className="digest-setting-actions">
            {open === "review" ? (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!canReview || !note.trim() || busy}
                  onClick={() => void submit("request-changes")}
                >
                  {t("退回修改")}
                </Button>
                <Button
                  size="sm"
                  disabled={!canReview || busy}
                  onClick={() => void submit("approve-review")}
                >
                  {t("通过并完成")}
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                disabled={!note.trim() || busy}
                onClick={() => void submit("comment")}
              >
                {t("发布评论")}
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
