"use client";

import { useI18n } from "@/components/i18n-provider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Bell } from "lucide-react";
import { useEffect, useState, useCallback, useRef } from "react";
import { publicBasePath } from "@/lib/runtime";
import { activityHref, activityTitle, type InboxPage } from "@/lib/activity";
import { Notification, request } from "@/lib/types";
export function NotificationCenter({ team }: { team: string }) {
  const { t: tr, date: formatDate, locale } = useI18n();
  const [unreadCount, setUnreadCount] = useState(0);
  const [items, setItems] = useState<Notification[]>([]),
    [open, setOpen] = useState(false),
    [error, setError] = useState("");
  const loadVersion = useRef(0);
  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    try {
      const result = await request<InboxPage>("/notifications");
      if (version !== loadVersion.current) return;
      setItems(result.items);
      setUnreadCount(result.unread_count);
      setError("");
    } catch (e) {
      if (version === loadVersion.current) setError((e as Error).message);
    }
  }, [team]);
  useEffect(() => {
    setItems([]);
    setUnreadCount(0);
    void load();
    const timer = setInterval(() => void load(), 30000);
    return () => {
      loadVersion.current++;
      clearInterval(timer);
    };
  }, [load, team]);
  async function read(id: string, href?: string) {
    try {
      await request("/notifications/read", {
        method: "POST",
        body: JSON.stringify({
          id,
        }),
      });
      if (href) {
        window.location.assign(publicBasePath + href);
      } else {
        await load();
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={tr("消息通知")}
        className="bell"
        onClick={() => {
          setOpen(true);
          void load();
        }}
      >
        <Bell />
        {unreadCount > 0 && <i />}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="info-dialog">
          <DialogTitle className="modal-title">{tr("消息通知")}</DialogTitle>
          <DialogDescription className="modal-description">
            {tr("关注简报、任务和协作进展。")}
          </DialogDescription>
          <Button size="sm" variant="outline" onClick={() => void read("")}>
            {tr("全部标为已读")}
          </Button>
          <div className="notification-list">
            {items.map((v) => {
              const { label, subject } = activityTitle(v);
              return (
                <button
                  key={v.id}
                  className={v.read_at ? "" : "unread"}
                  onClick={() => void read(v.id, activityHref(v))}
                >
                  <strong>
                    {tr(label)}{locale === "zh-CN" ? "：" : ": "}{subject}
                  </strong>
                  <small>
                    {formatDate(v.created_at, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                    {!v.read_at ? tr(" · 未读") : ""}
                  </small>
                </button>
              );
            })}
            {!items.length && (
              <p className="muted">
                {tr("暂无消息，有新的协作进展时会出现在这里。")}
              </p>
            )}
          </div>
          {error && (
            <p role="alert" className="error-text">
              {tr(error)}
            </p>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
