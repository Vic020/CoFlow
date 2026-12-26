"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { CoFlowLogo } from "./coflow-logo";
import { useI18n } from "./i18n-provider";
import { Button } from "./ui/button";

// The section ID follows the guide's Markdown heading anchors.
export function ModuleSupportLink() {
  const { t } = useI18n();
  return (
    <Link href="/docs#73-实例版本与更新记录" className="text-primary underline underline-offset-4">
      {t("网页、AI 与 CLI 功能对照")}
    </Link>
  );
}

export function DocsHeader({ page }: { page: "docs" | "cli" }) {
  const { t } = useI18n();
  return (
    <header className="docs-header">
      <Link href="/" className="docs-brand" aria-label="CoFlow">
        <CoFlowLogo />
        <strong>CoFlow</strong>
      </Link>
      <nav className="docs-header-nav" aria-label={t("文档导航")}>
        <Link href="/docs" aria-current={page === "docs" ? "page" : undefined}>Docs</Link>
        <Link href="/cli" aria-current={page === "cli" ? "page" : undefined}>CLI</Link>
      </nav>
      <Button variant="outline" size="sm" className="docs-workspace-link" asChild>
        <Link href="/todo" aria-label={t("返回工作空间")} title={t("返回工作空间")}>
          <ArrowLeft size={14} />
          <span>{t("返回工作空间")}</span>
        </Link>
      </Button>
    </header>
  );
}

// Keep the current section visible without replacing the URL or scrolling the article.
export function DocsContents({ sections }: {
  sections: { id: string; title: string }[];
}) {
  const { t } = useI18n();
  const nav = useRef<HTMLElement>(null);
  const [active, setActive] = useState("");
  useEffect(() => {
    const links = sections.map(({ id }) => document.getElementById(id))
      .filter((element): element is HTMLElement => !!element);
    let frame = 0;
    function update() {
      frame = 0;
      let current = links[0];
      for (const section of links) {
        if (section.getBoundingClientRect().top <= 130) current = section;
      }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) {
        current = links.reduce((last, node) => node.offsetTop > last.offsetTop ? node : last, current);
      }
      setActive(current?.id || "");
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    const resize = new ResizeObserver(schedule);
    resize.observe(document.body);
    window.addEventListener("scroll", schedule, { passive: true });
    update();
    return () => {
      resize.disconnect();
      window.removeEventListener("scroll", schedule);
      cancelAnimationFrame(frame);
    };
  }, [sections]);
  useEffect(() => {
    const link = nav.current?.querySelector<HTMLElement>('[aria-current="location"]');
    const toc = link?.closest<HTMLElement>(".docs-toc");
    if (!toc || !link) return;
    const top = link.getBoundingClientRect().top - toc.getBoundingClientRect().top;
    if (top < 0 || top + link.offsetHeight > toc.clientHeight) {
      toc.scrollTop += top - toc.clientHeight / 2;
    }
  }, [active]);
  return (
    <nav ref={nav} aria-label={t("本页目录")}>
      {sections.map(({ id, title }) =>
        <a key={id} href={"#" + id} aria-current={id === active ? "location" : undefined}
          onClick={event => {
            const details = event.currentTarget.closest("details");
            if (details) details.open = false;
          }}>{title}</a>)}
    </nav>
  );
}
