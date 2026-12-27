"use client";

import * as Select from "@radix-ui/react-select";
import { useId } from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export function SelectMenu({
  label,
  value,
  onChange,
  options,
  className,
  variant = "filter",
  id,
  autoFocus,
  required,
  onCloseAutoFocus,
  onOpen,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: {
    value: string;
    label: string;
    description?: string;
    disabled?: boolean;
  }[];
  className?: string;
  variant?: "filter" | "field";
  id?: string;
  autoFocus?: boolean;
  required?: boolean;
  onOpen?: () => void;
  onCloseAutoFocus?: (event: Event) => void;
  disabled?: boolean;
}) {
  const detailID = useId();
  const selected = options.find((option) => option.value === value);
  // Radix reserves "" for a placeholder. Only a required empty selection
  // must remain empty in its native form control for constraint validation.
  const empty = !selected || (required && value === "");
  const text = selected?.label || label;
  return (
    <Select.Root
      value={empty ? "" : `v:${value}`}
      onOpenChange={(open) => { if (open) onOpen?.(); }}
      onValueChange={(key) => {
        const option = options.find((item) => `v:${item.value}` === key);
        if (option && !option.disabled) onChange(option.value);
      }}
      disabled={disabled}
      required={required}
    >
      <Select.Trigger
        id={id}
        autoFocus={autoFocus}
        aria-label={label}
        title={text}
        className={cn(
          "choice-trigger",
          variant === "field" && "choice-field",
          className,
        )}
        data-active={variant === "filter" && value !== ""}
      >
        <Select.Value placeholder={text}>{text}</Select.Value>
        <Select.Icon>
          <ChevronDown size={14} />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          className="choice-popup"
          aria-label={label}
          position="popper"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          onCloseAutoFocus={onCloseAutoFocus}
          onEscapeKeyDown={(event) => event.stopPropagation()}
        >
          <Select.Viewport>
            {options.map((option, i) => (
              <Select.Item
                key={option.value}
                value={`v:${option.value}`}
                disabled={option.disabled}
                className="choice-option"
                aria-describedby={
                  option.description ? `${detailID}-${i}` : undefined
                }
              >
                {option.description ? (
                  <span className="choice-detail">
                    <Select.ItemText>{option.label}</Select.ItemText>
                    <small id={`${detailID}-${i}`}>{option.description}</small>
                  </span>
                ) : (
                  <Select.ItemText>{option.label}</Select.ItemText>
                )}
                <Select.ItemIndicator>
                  <Check size={14} />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
