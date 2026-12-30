"use client";

/* A phone field that leaves the number alone while it is typed and shows it as (555) 123-4567 once the field is left (D-259). Formatting
   on every key press (D-038's first rule) rewrote the field under the iPhone keyboard, which then lost a digit now and then (Sal's report).
   Wrong characters are still kept out as they are typed. The parent's value is always the formatted number, so its checks are unchanged. */

import { useState, type InputHTMLAttributes } from "react";
import { formatPhone } from "@/lib/fields";

/** What may be typed into a phone field: digits and the marks people type with them. */
export const phoneTyping = (raw: string) => raw.replace(/[^\d()+\-.\s]/g, "").slice(0, 20);

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type" | "maxLength"> & {
  value: string;
  /** Called with the formatted number on every change. */
  onValue: (formatted: string) => void;
  ref?: React.Ref<HTMLInputElement>;
};

export function PhoneInput({ value, onValue, onFocus, onBlur, ...rest }: Props) {
  /** What is in the box while it has focus; null when it shows the formatted value. */
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      {...rest}
      type="tel"
      inputMode={rest.inputMode ?? "tel"}
      value={draft ?? value}
      onFocus={(e) => {
        setDraft(value);
        onFocus?.(e);
      }}
      onChange={(e) => {
        const typed = phoneTyping(e.target.value);
        // Filled in without focus (autofill): shown formatted straight away.
        if (document.activeElement === e.target) setDraft(typed);
        onValue(formatPhone(typed));
      }}
      onBlur={(e) => {
        setDraft(null);
        onBlur?.(e);
      }}
    />
  );
}
