"use client";

import { useState } from "react";
import { CalendarClock, CircleAlert, Gauge, RotateCw } from "lucide-react";
import type { AIConfig, TeamAIBudget } from "@/lib/assistant";
import { useAuth } from "./auth-gate";
import {
  assistantHeaders,
  budgetLabel,
  teamBudget,
} from "@/lib/assistant-access";
import { request } from "@/lib/types";
import { useI18n } from "./i18n-provider";
import { useAssistant } from "./assistant-provider";
import { Button } from "./ui/button";

export function ConfigBudget({
  config,
  admin,
}: {
  config: AIConfig;
  admin: boolean;
}) {
  const { t, date } = useI18n();
  const { me } = useAuth();
  const ai = useAssistant();
  const [draft, setDraft] = useState<{ cap: string; revision: number }>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const budget = teamBudget(config);
  if (!budget) return null;

  const { used, limit, exhausted, tokens, unreported, resets_at, revision } =
    budget;
  const canEdit = admin && config.editable;
  const changed = draft && draft.revision !== revision;
  const edit = () => {
    setError("");
    setDraft({ cap: String(limit || ""), revision });
  };

  return (
    <section
      className="ai-team-budget"
      data-exhausted={exhausted}
      aria-label={t("团队用量预算")}
    >
      <div className="ai-budget-heading">
        <span>
          {exhausted ? <CircleAlert size={14} /> : <Gauge size={14} />}
          {t("本月调用")} <b>{t("{used} 次", { used })}</b>
          {limit ? t("上限 {limit} 次", { limit }) : t("不限次数")}
        </span>
        {exhausted && <span role="status">{t("已用尽")}</span>}
        {canEdit && !draft && (
          <Button size="sm" variant="ghost" onClick={edit}>
            {t("设置上限")}
          </Button>
        )}
      </div>
      {limit > 0 && (
        <progress
          value={Math.min(used, limit)}
          max={limit}
          aria-label={t("本月调用")}
        />
      )}
      <div className="ai-budget-meta">
        <span>{t("已统计 {tokens} Token", { tokens })}</span>
        {unreported > 0 && (
          <span>{t("{count} 次未返回用量", { count: unreported })}</span>
        )}
        <span>
          <CalendarClock size={12} />
          {t("{date} 重置", {
            date: date(resets_at, {
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            }),
          })}
        </span>
      </div>
      {canEdit && draft && (
        <form
          className="ai-budget-editor"
          aria-busy={saving}
          onSubmit={async (e) => {
            e.preventDefault();
            if (saving || changed) return;
            setError("");
            setSaving(true);
            try {
              const saved = await request<TeamAIBudget>(
                `/assistant/configs/${config.id}/budget`,
                {
                  method: "PUT",
                  headers: assistantHeaders(me),
                  body: JSON.stringify({
                    limit: Number(draft.cap),
                    expected_revision: draft.revision,
                  }),
                },
              );
              ai.applyTeamBudget(config.id, saved);
              setDraft(undefined);
            } catch (e) {
              setError((e as Error).message);
              await ai.refresh(true);
            } finally {
              setSaving(false);
            }
          }}
        >
          <label>
            {t("每月模型调用上限")}
            <input
              type="number"
              inputMode="numeric"
              step={1}
              min={0}
              max={1000000000}
              value={draft.cap}
              placeholder={t("不限次数")}
              disabled={saving}
              onChange={(e) => setDraft({ ...draft, cap: e.target.value })}
            />
          </label>
          <Button
            size="sm"
            type="submit"
            disabled={saving || !!changed || Number(draft.cap) === limit}
          >
            {t("保存")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={saving}
            onClick={() => setDraft(undefined)}
          >
            {t("取消")}
          </Button>
          <small>
            {t(
              "按 UTC 自然月统计，一次对话可能调用多次。留空或填 0 不限次数。",
            )}
          </small>
          {changed ? (
            <div role="alert" className="error-text">
              {t("上限已被修改，请重新读取。")}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={edit}
                disabled={saving}
              >
                {t("重新读取")}
              </Button>
            </div>
          ) : error ? (
            <div role="alert" className="error-text">
              {t(error)}
            </div>
          ) : null}
        </form>
      )}
    </section>
  );
}

export function BudgetWarning({ config }: { config: AIConfig }) {
  const ai = useAssistant();
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  if (!teamBudget(config)?.exhausted) return null;
  return (
    <div className="ai-budget-warning" role="status">
      <CircleAlert size={15} />
      <span>
        {budgetLabel(config, t)} · {t("请切换配置或联系管理员")}
      </span>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void ai.refresh(true).finally(() => setBusy(false));
        }}
      >
        <RotateCw size={13} />
        {t("刷新")}
      </Button>
    </div>
  );
}
