"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CornerDownLeft, Search, type LucideIcon } from "lucide-react";
import { useI18n } from "./i18n-provider";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "./ui/dialog";

export type Destination = {
  href: string;
  active: boolean;
  label: string;
  icon: LucideIcon;
  alias?: string;
};

export function QuickSwitch({ pages }: { pages: Destination[] }) {
  const { t } = useI18n();
  const router = useRouter();
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [shortcut, setShortcut] = useState("Ctrl K");
  const matches = pages.filter(({ label, alias, href }) =>
    [label, alias, href.split("?")[0]].join(" ").toLowerCase().includes(query.trim().toLowerCase()),
  );

  function change(visible: boolean) {
    setOpen(visible);
    if (visible) {
      setQuery("");
      setIndex(0);
    }
  }

  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setShortcut("⌘ K");
    function keydown(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing || e.repeat || e.shiftKey || e.altKey ||
          !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "k") return;
      if (!open && document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"]')) return;
      e.preventDefault();
      change(!open);
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [open]);

  function jump(page?: Destination) {
    if (!page) return;
    change(false);
    router.push(page.href);
  }
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger className="quick-switch" aria-label={t("快速切换")}
        aria-keyshortcuts="Control+k Meta+k" title={t("快速切换") + " · " + shortcut}>
        <Search size={16} />
        <span className="nav-label">{t("快速切换")}</span><kbd>{shortcut}</kbd>
      </DialogTrigger>
      <DialogContent className="switch-dialog" aria-describedby={undefined}>
        <DialogTitle className="sr-only">{t("快速切换")}</DialogTitle>
        <div className="switch-field">
          <Search size={18} />
          <input role="combobox" autoFocus autoComplete="off" aria-autocomplete="list"
            aria-label={t("搜索页面")} placeholder={t("搜索页面")} value={query}
            aria-expanded="true" aria-controls={id}
            aria-activedescendant={matches[index] ? id + "-" + index : undefined}
            onChange={e => { setQuery(e.target.value); setIndex(0); list.current?.scrollTo(0, 0); }}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Enter") { e.preventDefault(); jump(matches[index]); }
              if (!matches.length || !["ArrowDown", "ArrowUp"].includes(e.key)) return;
              e.preventDefault();
              const next = (index + (e.key === "ArrowUp" ? -1 : 1) + matches.length) % matches.length;
              setIndex(next);
              list.current?.children[next]?.scrollIntoView({ block: "nearest" });
            }} />
        </div>
        <div className="switch-list" role="listbox" id={id} ref={list} aria-label={t("工作空间导航")}>
          {matches.map(({ label, icon: Icon, href, active }, i) =>
            <div key={href} id={id + "-" + i} role="option" aria-selected={index === i}
              onPointerMove={() => setIndex(i)} onClick={() => jump(matches[i])}>
              <Icon size={17} /><span>{label}</span>
              {active && <small>{t("当前页面")}</small>}
              {index === i && <CornerDownLeft size={15} />}
            </div>)}
        </div>
        {!matches.length && <p role="status">{t("没有匹配的页面")}</p>}
      </DialogContent>
    </Dialog>
  );
}
