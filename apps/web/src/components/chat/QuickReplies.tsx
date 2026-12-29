"use client";
import type { ReactNode } from "react";

// Tappable answers and next steps. A tap only runs the item's own handler; the farmer's
// draft in the composer is never touched here.
export interface QuickReply {
  key: string;
  label: string;
  // Secondary text, e.g. the date behind "Tomorrow".
  detail?: string;
  ariaLabel?: string;
  icon?: ReactNode;
  // The label's language when it is not the page's, e.g. a model suggestion given before
  // the farmer switched language. Speech and voice control then use the right language.
  lang?: string;
  onSelect: () => void;
}

export function QuickReplies({
  label,
  items,
  disabled,
}: {
  label: string;
  items: QuickReply[];
  disabled?: boolean;
}) {
  if (!items.length) return null;
  return (
    <div role="group" aria-label={label} className="quick-replies">
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          className="quick-reply"
          lang={item.lang}
          aria-label={item.ariaLabel}
          disabled={disabled}
          onClick={item.onSelect}
        >
          {item.icon && (
            <span className="quick-reply-icon" aria-hidden="true">
              {item.icon}
            </span>
          )}
          <span className="quick-reply-text">
            {item.label}
            {item.detail && (
              <>
                {/* The space keeps "Tomorrow Thu, 7 Jan" apart in the spoken name. */}{" "}
                <small>{item.detail}</small>
              </>
            )}
          </span>
        </button>
      ))}
    </div>
  );
}
