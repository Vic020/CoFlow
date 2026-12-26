"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { RotateCcw, SlidersHorizontal, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { startTransition, useOptimistic } from "react";
import { statuses } from "@/lib/types";
import { useI18n } from "./i18n-provider";
import { TimezonePicker } from "./timezone-picker";
import { Button } from "./ui/button";
import { SelectMenu } from "./ui/select-menu";

export function CalendarFilters({
  reports,
  gantt,
  kinds,
  zone,
  navigate,
}: {
  reports: boolean;
  gantt: boolean;
  kinds: Record<string, string>;
  zone: string;
  navigate: (patch: Record<string, string>) => void;
}) {
  const { t, timeZone } = useI18n();
  const search = useSearchParams();
  const [archived, showArchived] = useOptimistic(
    search.get("archived") === "true",
  );
  const byDomain = gantt && search.get("group") === "domain";
  const extra = [
    zone !== timeZone,
    byDomain,
    !reports && archived,
    reports && search.get("agent"),
    reports && search.get("model"),
  ].filter(Boolean).length;

  function textFilter(key: "q" | "agent" | "model", label: string) {
    const value = search.get(key) || "";
    return (
      <input
        type="search"
        key={key + ":" + value}
        aria-label={label}
        placeholder={label}
        defaultValue={value}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing)
            e.currentTarget.blur();
        }}
        onBlur={(e) => {
          if (e.target.value !== value) navigate({ [key]: e.target.value });
        }}
      />
    );
  }

  return (
    <div className="calendar-filters">
      {textFilter("q", t("搜索"))}
      {reports ? (
        <SelectMenu
          label={t("状态")}
          value={search.get("status") || ""}
          onChange={(status) => navigate({ status })}
          options={[
            { value: "", label: t("全部状态") },
            ...Object.entries(statuses).map(([value, s]) => ({
              value,
              label: t(s.label),
            })),
          ]}
        />
      ) : (
        <>
          <SelectMenu
            label={t("类型")}
            value={search.get("kind") || ""}
            onChange={(kind) => navigate({ kind })}
            options={[
              { value: "", label: t("全部类型") },
              ...Object.entries(kinds).map(([value, label]) => ({
                value,
                label: t(label),
              })),
            ]}
          />
          <SelectMenu
            label={t("任务状态")}
            value={search.get("task_status") || ""}
            onChange={(task_status) => navigate({ task_status })}
            options={[
              { value: "", label: t("全部任务状态") },
              { value: "open", label: t("未完成") },
              { value: "completed", label: t("已完成") },
            ]}
          />
        </>
      )}
      <Dialog.Root modal={false}>
        <Dialog.Trigger asChild>
          <Button
            variant="outline"
            size="sm"
            className="calendar-more-trigger"
            aria-label={t("更多筛选")}
            title={t("更多筛选")}
          >
            <SlidersHorizontal size={14} />
            <span>{t("更多筛选")}</span>
            {extra > 0 && <b>{extra}</b>}
          </Button>
        </Dialog.Trigger>
        <Dialog.Content
          className="calendar-more"
          aria-describedby={undefined}
          onEscapeKeyDown={(event) => {
            if (
              event.target instanceof Element &&
              event.target.matches('[aria-expanded="true"]')
            )
              event.preventDefault();
          }}
        >
          <div className="calendar-more-title">
            <Dialog.Title>{t("更多筛选")}</Dialog.Title>
            <Dialog.Close aria-label={t("关闭")}>
              <X size={16} />
            </Dialog.Close>
          </div>
          {reports ? (
            <div className="calendar-more-fields">
              {textFilter("agent", "Agent")}
              {textFilter("model", "Model")}
            </div>
          ) : (
            <label className="calendar-archived">
              <input
                type="checkbox"
                checked={archived}
                onChange={(e) => {
                  const checked = e.target.checked;
                  startTransition(() => {
                    showArchived(checked);
                    navigate({ archived: checked ? "true" : "" });
                  });
                }}
              />
              {t("已归档")}
            </label>
          )}
          {gantt && (
            <label>
              {t("分组")}
              <SelectMenu
                variant="field"
                label={t("分组")}
                value={byDomain ? "domain" : "project"}
                onChange={(group) => navigate({ group })}
                options={[
                  { value: "project", label: t("项目") },
                  { value: "domain", label: t("领域") },
                ]}
              />
            </label>
          )}
          <div
            className="calendar-zone"
            title={t("按显示时区归日；全天排期不转换日期")}
          >
            {t("展示时区")}
            <TimezonePicker
              value={zone}
              zones={["UTC", ...Intl.supportedValuesOf("timeZone")]}
              onSelect={(timezone) => navigate({ timezone })}
            />
          </div>
        </Dialog.Content>
      </Dialog.Root>
      <Button
        size="sm"
        variant="ghost"
        className="calendar-reset"
        aria-label={t("重置本页")}
        title={t("重置本页")}
        onClick={() =>
          navigate({
            q: "",
            milestone: "",
            agent: "",
            model: "",
            status: "",
            kind: "",
            task_status: "",
            archived: "",
            group: "",
            timezone: "",
          })
        }
      >
        <RotateCcw size={14} />
        <span>{t("重置本页")}</span>
      </Button>
    </div>
  );
}
