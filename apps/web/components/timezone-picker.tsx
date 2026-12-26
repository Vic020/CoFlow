"use client";

import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { useMenuPlacement } from "./ui/use-menu-placement";
import { useI18n } from "@/components/i18n-provider";
import { searchTimeZones } from "@/lib/time-zone-search";

export function TimezonePicker({
  value,
  zones,
  disabled,
  onSelect,
  inputId,
}: {
  value: string;
  zones: string[];
  disabled?: boolean;
  onSelect: (value: string) => void;
  inputId?: string;
}) {
  const { t } = useI18n();
  return (
    <SearchPicker
      value={value}
      disabled={disabled}
      onSelect={onSelect}
      options={zones}
      search={(query) => searchTimeZones(zones, query)}
      inputId={inputId}
      label={t("展示时区")}
      toggleLabel={t("展开时区")}
      placeholder={t("搜索时区…")}
      emptyMessage={t("没有匹配的时区")}
    />
  );
}

export function SearchPicker({
  value,
  options,
  disabled,
  onSelect,
  label,
  placeholder,
  emptyMessage,
  allLabel,
  toggleLabel = label,
  search,
  inputId,
  className = "",
}: {
  value: string;
  options: string[];
  disabled?: boolean;
  onSelect: (value: string) => void;
  label: string;
  placeholder: string;
  emptyMessage: string;
  allLabel?: string;
  toggleLabel?: string;
  search?: (query: string) => string[];
  inputId?: string;
  className?: string;
}) {
  const [query, setQuery] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string>();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const pointer = useRef(false);
  const open = query !== null && !disabled;
  const term = query?.trim().toLowerCase() || "";
  const matches = useMemo(() => {
    if (!open) return [];
    const results = search
      ? search(term)
      : options.filter((option) => option.toLowerCase().includes(term));
    return allLabel && !term ? ["", ...results] : results;
  }, [open, term, search, options, allLabel]);
  const active = matches.indexOf(cursor ?? (term ? matches[0] : value));
  const display = (option: string) => option || allLabel || "";

  function update(text: string | null) {
    pointer.current = false;
    setCursor(undefined);
    setQuery(text);
  }
  function choose(option: string) {
    update(null);
    if (option !== value && !disabled) onSelect(option);
  }

  useLayoutEffect(() => {
    if (disabled) update(null);
  }, [disabled]);

  useMenuPlacement(open, input, list);

  // Only scroll the list. scrollIntoView could move the calendar or its enclosing dialog.
  useLayoutEffect(() => {
    const menu = list.current;
    if (!menu || pointer.current) return;
    const item = menu.children[active] as HTMLElement | undefined;
    if (!item) menu.scrollTop = 0;
    else if (item.offsetTop < menu.scrollTop) menu.scrollTop = item.offsetTop;
    else if (
      item.offsetTop + item.offsetHeight >
      menu.scrollTop + menu.clientHeight
    )
      menu.scrollTop = item.offsetTop + item.offsetHeight - menu.clientHeight;
  }, [active, query, matches]);

  return (
    <div
      className={`timezone-picker ${className}`}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          update(null);
      }}
    >
      <div className="timezone-picker-input">
        <input
          ref={input}
          id={inputId ?? `${id}-input`}
          role="combobox"
          aria-label={label}
          title={display(value)}
          autoComplete="off"
          spellCheck={false}
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
          value={open ? query : display(value)}
          disabled={disabled}
          placeholder={placeholder}
          onFocus={() => update("")}
          onClick={() => {
            if (!open) update("");
          }}
          onChange={(event) => update(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape" && open) {
              event.preventDefault();
              event.stopPropagation();
              update(null);
              return;
            }
            if (event.key === "Enter" && open) {
              event.preventDefault();
              if (active >= 0) choose(matches[active]);
              return;
            }
            const arrow = event.key === "ArrowDown" || event.key === "ArrowUp";
            if (
              !arrow &&
              !(open && (event.key === "Home" || event.key === "End"))
            )
              return;
            event.preventDefault();
            if (!open) return update("");
            if (!matches.length) return;
            const last = matches.length - 1;
            const next =
              event.key === "Home"
                ? 0
                : event.key === "End"
                  ? last
                  : event.key === "ArrowDown"
                    ? Math.min(last, active + 1)
                    : active < 0
                      ? last
                      : Math.max(0, active - 1);
            pointer.current = false;
            setCursor(matches[next]);
          }}
        />
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          aria-label={toggleLabel}
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (open) update(null);
            else {
              input.current?.focus();
              update("");
            }
          }}
        >
          <ChevronDown size={15} />
        </button>
      </div>
      {open && (
        <div
          ref={list}
          id={id}
          className="timezone-picker-list"
          role="listbox"
          aria-label={label}
        >
          {matches.map((option, index) => (
            <button
              key={option}
              id={`${id}-${index}`}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={option === value}
              data-active={index === active}
              onMouseDown={(event) => event.preventDefault()}
              onMouseMove={() => {
                pointer.current = true;
                setCursor(option);
              }}
              onClick={() => choose(option)}
            >
              <span>{display(option)}</span>
              {option === value && <Check size={14} />}
            </button>
          ))}
          {(!matches.length || (allLabel && !options.length && !term)) && (
            <p role="status">{emptyMessage}</p>
          )}
        </div>
      )}
    </div>
  );
}
