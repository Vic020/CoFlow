"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import Link from "next/link";
import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Focus,
  LayoutGrid,
  MessageSquareText,
  Sparkles,
  FileText,
  ListTodo,
  CalendarDays,
  ChartNoAxesCombined,
  BookOpen,
  Flag,
  ArrowRight,
  Undo2,
} from "lucide-react";
import { activityHref } from "@/lib/activity";
import {
  nextTile,
  modules,
  priorities,
  type Tile,
} from "@/lib/activity-digest";
import type { Meta } from "@/lib/types";
import { Button } from "./ui/button";
import { useAssistant } from "./assistant-provider";
import { DigestActions } from "./digest-actions";
import { useI18n } from "./i18n-provider";

const icons = {
  attention: Flag,
  timeline: FileText,
  todo: ListTodo,
  calendar: CalendarDays,
  context: BookOpen,
  discussion: MessageSquareText,
  data: ChartNoAxesCombined,
};
const reduce = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Longer summaries paginate inside the focused card, including on short screens.
function CardText({ card, focused }: { card: Tile; focused: boolean }) {
  const { t } = useI18n();
  const el = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0),
    [pages, setPages] = useState(1);
  useLayoutEffect(() => {
    const node = el.current;
    if (!node || !focused) return;
    function measure() {
      if (!node?.clientWidth) return;
      setPages(Math.max(1, Math.round(node.scrollWidth / node.clientWidth)));
      setPage(Math.round(node.scrollLeft / node.clientWidth));
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    node.addEventListener("scroll", measure);
    return () => {
      observer.disconnect();
      node.removeEventListener("scroll", measure);
    };
  }, [focused, card.id]);
  return (
    <div className="digest-copy">
      <div ref={el} className="digest-text">
        <h3>{card.title}</h3>
        <p>{card.summary}</p>
        {card.next && (
          <p className="digest-next">
            <ArrowRight size={14} />
            {card.next}
          </p>
        )}
      </div>
      {focused && pages > 1 && (
        <div className="digest-pages">
          <button
            aria-label={t("上一页")}
            disabled={page === 0}
            onClick={() => el.current?.scrollTo({
              left: (page - 1) * el.current.clientWidth,
              behavior: reduce() ? "instant" : "smooth",
            })}
          >
            <ChevronLeft size={14} />
          </button>
          {page + 1} / {pages}
          <button
            aria-label={t("下一页")}
            disabled={page + 1 === pages}
            onClick={() =>
              el.current?.scrollTo({
                left: (page + 1) * el.current.clientWidth,
                behavior: reduce() ? "instant" : "smooth",
              })
            }
          >
            <ChevronRight size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

type Props = {
  items: Tile[];
  reviewed: string[];
  onReview: (id: string, read: boolean) => Promise<void>;
  headers: Record<string, string>;
  meta: Meta;
};
export function DigestDeck({
  items,
  reviewed,
  onReview,
  headers,
  meta,
}: Props) {
  const { t, date } = useI18n();
  const ai = useAssistant();
  const [current, setCurrent] = useState("");
  const [sourceIndex, setSourceIndex] = useState(0);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [bounds, setBounds] = useState({ start: true, end: false });
  const track = useRef<HTMLDivElement>(null);
  const offset = useRef(0);
  const touch = useRef<number | null>(null);
  const lastWheel = useRef(0);
  const ids = items.map((item) => item.id);
  const index = ids.indexOf(current);
  const focused = index >= 0;
  const first = ids.find((id) => !reviewed.includes(id)) || ids[0];
  const total = ids.filter((id) => reviewed.includes(id)).length;
  const active = items[index];
  const stamp = (v: string) =>
    date(v, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  useLayoutEffect(() => {
    const node = track.current;
    if (!node || focused) return;
    function bounds() {
      if (!node) return;
      const max = node.scrollWidth - node.clientWidth;
      setBounds({
        start: node.scrollLeft <= 1,
        end: node.scrollLeft >= max - 1,
      });
    }
    bounds();
    const observer = new ResizeObserver(bounds);
    observer.observe(node);
    for (const child of node.children) observer.observe(child);
    let frame = 0;
    let target = 0;
    function glide() {
      if (!node) return;
      const remaining = target - node.scrollLeft;
      if (Math.abs(remaining) < 2) {
        node.scrollLeft = target;
        frame = 0;
        return;
      }
      node.scrollLeft += remaining * 0.32;
      frame = requestAnimationFrame(glide);
    }
    function wheel(e: WheelEvent) {
      if (
        !node ||
        e.ctrlKey ||
        Math.abs(e.deltaX) >= Math.abs(e.deltaY) ||
        node.scrollWidth <= node.clientWidth
      )
        return;
      e.preventDefault();
      const delta = e.deltaY * (e.deltaMode === 1 ? 20 : 1);
      if (reduce()) {
        node.scrollLeft += delta;
        return;
      }
      target = Math.max(
        0,
        Math.min(
          node.scrollWidth - node.clientWidth,
          (frame ? target : node.scrollLeft) + delta,
        ),
      );
      if (!frame) frame = requestAnimationFrame(glide);
    }
    node.addEventListener("scroll", bounds);
    node.addEventListener("wheel", wheel, { passive: false });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      node.removeEventListener("scroll", bounds);
      node.removeEventListener("wheel", wheel);
    };
  }, [focused, items]);
  function move(delta: number) {
    const node = track.current;
    if (!node || saving) return;
    if (focused) {
      const next = ids[index + delta];
      if (next) transition(next);
    } else {
      const points = [
        ...new Set(
          [...node.children].map((child) => (child as HTMLElement).offsetLeft),
        ),
      ];
      const x =
        delta > 0
          ? (points.find((left) => left > node.scrollLeft + 5) ??
            node.scrollWidth)
          : (points.reverse().find((left) => left < node.scrollLeft - 5) ?? 0);
      node.scrollTo({ left: x, behavior: reduce() ? "instant" : "smooth" });
    }
  }
  // Animate each existing card from its previous measured position. The selected
  // card stays mounted as it moves from its column to the front of the stack.
  function transition(id: string) {
    const node = track.current;
    if (!node || id === current) return;
    if (!focused) offset.current = node.scrollLeft;
    if (focused && id && !reduce() && document.startViewTransition) {
      document.startViewTransition(() => {
        flushSync(() => {
          setCurrent(id);
          setSourceIndex(0);
          setError("");
        });
        node.focus({ preventScroll: true });
      });
      return;
    }
    const cards = Array.from(node.children) as HTMLElement[];
    const before = cards.map((el) => ({
      rect: el.getBoundingClientRect(),
      opacity: getComputedStyle(el).opacity,
    }));
    flushSync(() => {
      setCurrent(id);
      setSourceIndex(0);
      setError("");
    });
    node.scrollLeft = id ? 0 : offset.current;
    const after = cards.map((el) => ({
      rect: el.getBoundingClientRect(),
      opacity: getComputedStyle(el).opacity,
    }));
    if (!reduce())
      cards.forEach((el, i) => {
        const a = before[i],
          b = after[i];
        if (!b.rect.width || (a.opacity === "0" && b.opacity === "0")) return;
        el.getAnimations().forEach((anim) => anim.cancel());
        el.animate(
          [
            {
              translate:
                a.rect.left -
                b.rect.left +
                "px " +
                (a.rect.top - b.rect.top) +
                "px",
              scale:
                a.rect.width / b.rect.width +
                " " +
                a.rect.height / b.rect.height,
              opacity: a.opacity,
            },
            { translate: "0 0", scale: "1 1", opacity: b.opacity },
          ],
          { duration: 420, easing: "cubic-bezier(.2,.78,.2,1)" },
        );
      });
    const target = cards[ids.indexOf(id || current)];
    if (id) node.focus({ preventScroll: true });
    else
      target
        ?.querySelector<HTMLButtonElement>(".digest-open")
        ?.focus({ preventScroll: true });
  }
  async function complete(id: string, read: boolean) {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await onReview(id, read);
      if (read && focused) transition(nextTile(ids, id, reviewed));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  useEffect(() => {
    if (!focused) return;
    const keyboard = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        (ai.panel && e.key === "Escape") ||
        (e.target instanceof Element &&
          e.target.closest(
            '[role="dialog"], input, textarea, select, [contenteditable], .ai-side-panel',
          )) ||
        document.querySelector('[role="dialog"]') ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        saving
      )
        return;
      if (e.key === "Escape") transition("");
      else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        move(e.key === "ArrowLeft" ? -1 : 1);
      }
    };
    const node = track.current;
    function wheel(e: WheelEvent) {
      if (
        e.ctrlKey ||
        Math.abs(e.deltaX) < Math.max(Math.abs(e.deltaY), 8) ||
        (e.target as HTMLElement).closest(".digest-copy:has(.digest-pages)")
      )
        return;
      e.preventDefault();
      const now = performance.now();
      if (now - lastWheel.current > 340) move(e.deltaX < 0 ? -1 : 1);
      lastWheel.current = now;
    }
    node?.addEventListener("wheel", wheel, { passive: false });
    document.addEventListener("keydown", keyboard);
    return () => {
      document.removeEventListener("keydown", keyboard);
      node?.removeEventListener("wheel", wheel);
    };
  });
  return (
    <div className="digest-deck" data-focus={focused}>
      <div className="digest-controls">
        <div className="digest-progress">
          <span aria-live="polite">
            {focused
              ? index + 1 + " / " + items.length
              : t("已阅 {done} / {total}", {
                  done: total,
                  total: items.length,
                })}
          </span>
          <progress value={total} max={items.length} aria-label={t("已阅 {done} / {total}", {done: total, total: items.length})} />
          {items.length > 1 && items.length <= 14 && (
            <div className="digest-index" role="group" aria-label={t("总结卡片")}>
              {items.map((item) => (
                <button type="button" key={item.id}
                  disabled={saving}
                  title={item.title}
                  aria-label={t("专注查看 {title}", { title: item.title })}
                  aria-current={item.id === current ? "step" : undefined}
                  data-read={reviewed.includes(item.id)}
                  onClick={() => transition(item.id)} />
              ))}
            </div>
          )}
        </div>
        <div>
          <button
            aria-label={t("向左")}
            disabled={saving || (focused ? index === 0 : bounds.start)}
            onClick={() => move(-1)}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            aria-label={t("向右")}
            disabled={
              saving || (focused ? index === items.length - 1 : bounds.end)
            }
            onClick={() => move(1)}
          >
            <ChevronRight size={16} />
          </button>
          <Button
            size="sm"
            variant="outline"
            disabled={saving}
            onClick={() => transition(focused ? "" : first)}
          >
            {focused ? <LayoutGrid /> : <Focus />}
            {t(focused ? "返回平铺" : "专注审批")}
          </Button>
        </div>
      </div>
      {error && (
        <p className="digest-warning" role="alert">
          {t(error)}
        </p>
      )}
      <div
        ref={track}
        className="digest-track"
        tabIndex={0}
        role="region"
        aria-label={t("总结卡片")}
        onKeyDown={(e) => {
          if (!focused && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
            e.preventDefault();
            move(e.key === "ArrowLeft" ? -1 : 1);
          }
        }}
        onTouchStart={(e) => {
          touch.current =
            focused &&
            !(e.target as HTMLElement).closest(
              ".digest-copy:has(.digest-pages)",
            )
              ? e.touches[0].clientX
              : null;
        }}
        onTouchEnd={(e) => {
          if (touch.current === null) return;
          const diff = touch.current - e.changedTouches[0].clientX;
          if (Math.abs(diff) > 48) move(diff > 0 ? 1 : -1);
          touch.current = null;
        }}
      >
        {items.map((card, i) => {
          const top = active?.id === card.id;
          const read = reviewed.includes(card.id);
          const depth = focused ? (i - index + items.length) % items.length : 0;
          const Icon = icons[card.module];
          const position = top
            ? Math.min(sourceIndex, card.sources.length - 1)
            : 0;
          const source = card.sources[position];
          const chatting = ai.digestChat?.card.id === card.id;
          const chat = (
            <Button
              size="sm"
              variant={top ? "outline" : "ghost"}
              className="digest-chat"
              aria-controls={ai.panel ? "ai-assistant-panel" : undefined}
              title={ai.busy && !chatting ? t("请等待当前对话结束") : t("跟 AI 聊")}
              disabled={saving || (ai.busy && !chatting)}
              onClick={() => ai.openDigestChat({ card, source })}
            >
              <Sparkles size={14} />
              {t("跟 AI 聊")}
            </Button>
          );
          const size =
            card.summary.length + card.next.length + card.title.length;
          const sourceTitle =
            source?.kind === "data"
              ? t("查看数据统计")
              : source?.kind === "assistant"
                ? t("查看 AI 助手")
                : source?.title;
          const sourceHref =
            source?.kind === "data"
              ? "/statistics"
              : source?.kind === "assistant"
                ? "/assistant"
                : source
                  ? activityHref(source)
                  : "";
          return (
            <article
              key={card.id}
              className="digest-card"
              data-depth={Math.min(3, depth)}
              data-kind={card.priority}
              data-read={read}
              data-size={
                size > 145 || card.priority === "attention"
                  ? "large"
                  : size < 68
                    ? "small"
                    : "medium"
              }
              inert={focused && !top}
            >
              <div className="digest-kicker">
                <span>
                  <Icon size={15} />
                  {t(modules[card.module])}
                </span>
                <time
                  dateTime={card.updated}
                  title={stamp(card.from) + " – " + stamp(card.to)}
                >
                  {date(card.updated, { hour: "2-digit", minute: "2-digit" })}
                </time>
                <b>{t(priorities[card.priority])}</b>
              </div>
              <CardText card={card} focused={top} />
              {!focused && (
                <button
                  className="digest-open"
                  aria-label={t("专注查看 {title}", { title: card.title })}
                  onClick={() => transition(card.id)}
                />
              )}
              <div className="digest-card-foot">
                {top && source ? (
                  <div className="digest-source">
                    {card.sources.length > 1 && (
                      <span>
                        <button
                          aria-label={t("上一条来源")}
                          disabled={position === 0}
                          onClick={() => setSourceIndex(position - 1)}
                        >
                          <ChevronLeft size={14} />
                        </button>
                        {position + 1}/{card.sources.length}
                        <button
                          aria-label={t("下一条来源")}
                          disabled={position === card.sources.length - 1}
                          onClick={() => setSourceIndex(position + 1)}
                        >
                          <ChevronRight size={14} />
                        </button>
                      </span>
                    )}
                    <Link href={sourceHref} title={sourceTitle}>
                      <span>{sourceTitle}</span>
                      <ArrowUpRight size={15} />
                    </Link>
                  </div>
                ) : (
                  <span className="digest-count">
                    {t("{count} 条来源", { count: card.sources.length })}{" "}
                    {read && <Check size={14} />}
                  </span>
                )}
                {!focused && (
                  <div className="digest-tile-actions">
                    {chat}
                    <button
                      disabled={saving}
                      onClick={() => void complete(card.id, !read)}
                    >
                      {read ? <Undo2 size={13} /> : <Check size={14} />}
                      {t(read ? "撤销已阅" : "标为已阅")}
                    </button>
                  </div>
                )}
              </div>
              {top && (
                <div className="digest-actions">
                  {source && (
                    <DigestActions
                      key={source.id}
                      source={source}
                      headers={headers}
                      meta={meta}
                    />
                  )}
                  <div className="digest-review-actions">
                    {chat}
                    <Button
                      size="sm"
                      disabled={saving}
                      onClick={() =>
                        read
                          ? transition(nextTile(ids, card.id, reviewed))
                          : void complete(card.id, true)
                      }
                    >
                      <Check />
                      {t(read ? "下一张" : "审阅完成")}
                    </Button>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
