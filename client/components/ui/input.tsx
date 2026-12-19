"use client";

import { useState, type ComponentProps } from "react";
import { TextInput, type TextInputProps, type TextInputType } from "@astryxdesign/core/TextInput";
import { cn } from "@/lib/utils";

const textTypes = new Set<string>(["text", "search", "tel", "url", "email", "password"]);

export function Input({
  type = "text", className, value, defaultValue, onChange, "aria-label": ariaLabel,
  id, name, required, disabled, readOnly, autoFocus, spellCheck, ...props
}: Omit<ComponentProps<"input">, "autoCapitalize"> & Pick<TextInputProps, "autoCapitalize">) {
  const [internalValue, setInternalValue] = useState(String(defaultValue ?? ""));

  // Date, time and numeric fields keep the browser's native input semantics and constraints.
  if (!textTypes.has(type)) {
    return (
      <input
        {...props}
        type={type} id={id} name={name} required={required} disabled={disabled}
        readOnly={readOnly} autoFocus={autoFocus} spellCheck={spellCheck}
        aria-label={ariaLabel} value={value} defaultValue={defaultValue} onChange={onChange}
        className={cn("h-8 w-full min-w-0 rounded-md border border-input bg-surface-raised px-2.5 text-sm focus-visible:outline-2 focus-visible:outline-brand", className)}
      />
    );
  }

  return (
    <TextInput
      {...props}
      id={id}
      type={type as TextInputType}
      label={ariaLabel ?? (id ? "" : props.placeholder ?? "Text")}
      isLabelHidden
      htmlName={name}
      isRequired={required}
      isDisabled={disabled}
      isReadOnly={readOnly}
      hasAutoFocus={autoFocus}
      hasSpellCheck={typeof spellCheck === "boolean" ? spellCheck : undefined}
      value={value === undefined ? internalValue : String(value)}
      onChange={(nextValue, event) => {
        if (value === undefined) setInternalValue(nextValue);
        onChange?.(event);
      }}
      size="sm"
      width="100%"
      controlClassName={className}
    />
  );
}
