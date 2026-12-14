"use client";

import { Check, Copy } from "lucide-react";
import {
  isValidElement,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useI18n } from "./i18n-provider";

export function AssistantCode({ children }: { children?: ReactNode }) {
  const { t } = useI18n();
  const code = useRef<HTMLPreElement>(null);
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const language = isValidElement<{ className?: string }>(children)
    ? children.props.className?.match(/^language-([\w.+#-]{1,32})$/)?.[1]
    : undefined;
  useEffect(() => {
    if (status === "idle") return;
    const timer = setTimeout(() => setStatus("idle"), 2500);
    return () => clearTimeout(timer);
  }, [status]);
  async function copy() {
    if (!code.current) return;
    try {
      // The Markdown renderer appends one newline to every code block.
      await navigator.clipboard.writeText(
        (code.current.textContent || "").replace(/\n$/, ""),
      );
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }

  return (
    <div className="ai-code">
      <div className="ai-code-tools">
        <span>{language || t("代码")}</span>
        <button
          type="button"
          onClick={copy}
          aria-label={t("复制代码")}
          aria-live="polite"
        >
          {status === "copied" ? <Check size={13} /> : <Copy size={13} />}
          {status === "copied" ? t("已复制") : t("复制")}
        </button>
      </div>
      <pre ref={code} tabIndex={0}>
        {children}
      </pre>
      {status === "failed" && (
        <div role="status">{t("请选中内容手动复制。")}</div>
      )}
    </div>
  );
}
