"use client";

import { useEffect, useState } from "react";
import { publicDemo } from "@/lib/runtime";
import { request } from "@/lib/types";
import { useAuth } from "./auth-gate";
import { useI18n } from "./i18n-provider";
import { Button } from "./ui/button";
import { SelectMenu } from "./ui/select-menu";
import { ContentSkeleton } from "./ui/loading-status";

type Behavior = {
  model_retries: number;
  output_tokens: number;
  task_tokens: number;
  system_prompt_append: string;
  revision: number;
};

export function AssistantBehavior() {
  const { t } = useI18n();
  const { mode } = useAuth();
  const [settings, setSettings] = useState<Behavior>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [reload, setReload] = useState(0);
  const demo = publicDemo || mode === "local-demo";

  useEffect(() => {
    if (demo) return;
    let active = true;
    void request<Behavior>("/assistant/behavior")
      .then((value) => {
        if (active) setSettings(value);
      })
      .catch((failure: Error) => {
        if (active) setError(failure.message);
      });
    return () => {
      active = false;
    };
  }, [demo, reload]);

  if (demo) return <p className="muted">{t("演示模式不保存助手行为。")}</p>;
  if (!settings)
    return error ? (
      <>
        <p role="alert">{t(error)}</p>
        <Button
          variant="outline"
          onClick={() => {
            setError("");
            setReload(reload + 1);
          }}
        >
          {t("重试")}
        </Button>
      </>
    ) : (
      <ContentSkeleton />
    );

  const tooLong =
    new TextEncoder().encode(settings.system_prompt_append.trim()).length >
    6000;
  return (
    <form
      className="ai-config-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy || tooLong) return;
        setBusy(true);
        setSaved(false);
        setError("");
        try {
          setSettings(
            await request<Behavior>("/assistant/behavior", {
              method: "PATCH",
              body: JSON.stringify(settings),
            }),
          );
          setSaved(true);
        } catch (failure) {
          setError((failure as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {(["output_tokens", "task_tokens"] as const).map((field) => (
        <label key={field}>
          {t(
            field === "output_tokens"
              ? "单次输出上限（Token）"
              : "单个任务预算（Token）",
          )}
          <input
            type="number"
            min={0}
            max={2147483647}
            step={1}
            disabled={busy}
            value={settings[field] || ""}
            placeholder={t(
              field === "output_tokens" ? "使用模型默认值" : "不限",
            )}
            onChange={(event) => {
              setSaved(false);
              setSettings({ ...settings, [field]: Number(event.target.value) });
            }}
          />
        </label>
      ))}
      <p className="muted">
        {t(
          "留空或填 0 使用默认值。任务按模型返回的输入和输出累计用量，达到预算后暂停下一次调用。",
        )}
      </p>
      <label>
        {t("模型自动重试次数")}
        <SelectMenu
          variant="field"
          label={t("模型自动重试次数")}
          value={String(settings.model_retries)}
          disabled={busy}
          onChange={(value) => {
            setSaved(false);
            setSettings({
              ...settings,
              model_retries: Number(value),
            });
          }}
          options={["0", "1", "2", "3", "4", "5"].map((value) => ({
            value, label: value,
          }))}
        />
      </label>
      <p className="muted">
        {t(
          "默认 2 次。连接重试、截断续写和精简重试共用次数，额外调用可能计费。",
        )}
      </p>
      <label>
        {t("追加系统提示词")}
        <textarea
          rows={5}
          value={settings.system_prompt_append}
          disabled={busy}
          onChange={(event) => {
            setSaved(false);
            setSettings({
              ...settings,
              system_prompt_append: event.target.value,
            });
          }}
        />
      </label>
      <p className="muted">
        {t(
          "追加到系统默认提示词之后。可填写回答风格、输出格式和工作约定。留空即使用默认提示词。",
        )}
      </p>
      {tooLong && <p role="alert">{t("追加提示词最多 6000 字节")}</p>}
      {error && <p role="alert">{t(error)}</p>}
      <div className="ai-manager-row">
        <Button type="submit" disabled={busy || tooLong}>
          {t(saved ? "已保存" : "保存")}
        </Button>
      </div>
    </form>
  );
}
