"use client";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { ArrowDown } from "@phosphor-icons/react";
import { useLocale } from "@/lib/i18n/LocaleProvider";

// Within this many pixels of the end, the log counts as being at the bottom.
const NEAR_END = 48;
// Space kept above a turn that reveal() scrolls to the top of the log.
const REVEAL_GAP = 12;

function motionAllowed() {
  return window.matchMedia?.("(prefers-reduced-motion: no-preference)")
    .matches;
}

// Keeps the conversation pinned to its newest turn until the farmer scrolls up, and pins
// it again once they come back within NEAR_END. Only scrolling up releases the pin, so
// growing replies, loading photos and the smooth scroll from JumpToLatest never do.
// reveal() also releases it, to show the start of a turn taller than the log.
// The log mounts after the first message, so the hook hands out a callback ref.
export function useStickToBottom(deps: unknown[]): {
  ref: (el: HTMLElement | null) => void;
  atBottom: boolean;
  toBottom: (smooth?: boolean) => void;
  reveal: (target: HTMLElement) => void;
} {
  const node = useRef<HTMLElement | null>(null);
  const pinned = useRef(true);
  const lastTop = useRef(0);
  // The scroll position reveal() chose. While the log stays there, being near the end
  // does not pin it again, or the next resize would scroll the revealed start away.
  const held = useRef<number | null>(null);
  const detach = useRef<(() => void) | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const pin = useCallback((value: boolean) => {
    pinned.current = value;
    if (value) held.current = null;
    setAtBottom(value);
  }, []);
  // Pinned logs follow their content. A released log is pinned again once its end is in
  // reach, for example after a card above it closes.
  const sync = useCallback(() => {
    const el = node.current;
    if (!el) return;
    if (pinned.current) el.scrollTop = el.scrollHeight;
    else if (
      held.current === null &&
      el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_END
    )
      pin(true);
  }, [pin]);
  const toBottom = useCallback(
    (smooth = false) => {
      pin(true);
      const el = node.current;
      if (!el) return;
      if (smooth && motionAllowed())
        el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
      else el.scrollTop = el.scrollHeight;
    },
    [pin],
  );
  // Brings the start of `target`, a turn in the log, into view when it is out of view,
  // as happens when a turn taller than the log is pinned to the bottom. The log is then
  // released and Jump to latest shows until the farmer scrolls back down. Call it from a
  // layout effect after the turn renders; a turn that fits leaves the log pinned.
  const reveal = useCallback(
    (target: HTMLElement) => {
      const el = node.current;
      if (!el || target === el || !el.contains(target)) return;
      // Measure from where a pinned log ends up, whichever layout effect runs first.
      if (pinned.current) el.scrollTop = el.scrollHeight;
      const offset =
        target.getBoundingClientRect().top -
        el.getBoundingClientRect().top -
        el.clientTop;
      if (offset >= 0 && offset < el.clientHeight) return;
      pin(false);
      el.scrollTop += offset - REVEAL_GAP;
      held.current = lastTop.current = el.scrollTop;
    },
    [pin],
  );
  const ref = useCallback(
    (el: HTMLElement | null) => {
      detach.current?.();
      detach.current = null;
      node.current = el;
      if (!el) return;
      const onScroll = () => {
        const top = el.scrollTop;
        if (held.current !== null) {
          // The scroll reveal() made, reported a frame later: keep holding.
          if (Math.abs(top - held.current) < 1) {
            lastTop.current = top;
            return;
          }
          held.current = null;
        }
        if (el.scrollHeight - top - el.clientHeight <= NEAR_END) {
          if (!pinned.current) pin(true);
        } else if (top < lastTop.current && pinned.current) pin(false);
        lastTop.current = top;
      };
      el.addEventListener("scroll", onScroll, { passive: true });
      // The log's own box changes when the dock or the keyboard takes space. Its children
      // change as replies arrive, photos decode and cards open or close.
      let resize: ResizeObserver | undefined;
      let children: MutationObserver | undefined;
      if (typeof ResizeObserver !== "undefined") {
        const sizes = new ResizeObserver(sync);
        sizes.observe(el);
        for (const child of Array.from(el.children)) sizes.observe(child);
        resize = sizes;
        if (typeof MutationObserver !== "undefined") {
          children = new MutationObserver((records) => {
            for (const record of records) {
              record.addedNodes.forEach((added) => {
                if (added instanceof Element) sizes.observe(added);
              });
              record.removedNodes.forEach((removed) => {
                if (removed instanceof Element) sizes.unobserve(removed);
              });
            }
            sync();
          });
          children.observe(el, { childList: true });
        }
      }
      // A newly mounted log opens at its newest turn.
      if (!pinned.current) pin(true);
      sync();
      lastTop.current = el.scrollTop;
      detach.current = () => {
        el.removeEventListener("scroll", onScroll);
        resize?.disconnect();
        children?.disconnect();
      };
    },
    [pin, sync],
  );
  // Before paint, so a new turn never flashes above the fold first.
  useLayoutEffect(() => {
    sync();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { ref, atBottom, toBottom, reveal };
}

// Floats centred just above the dock. It measures the dock, which grows with notices,
// the reply tray and longer drafts, so the button never covers the composer.
export function JumpToLatest({
  visible,
  onClick,
  onJumped,
}: {
  visible: boolean;
  onClick: () => void;
  // Runs right after onClick has started the scroll. The button disappears once the log
  // is pinned, so this is the moment to move focus, for example to the newest turn.
  onJumped?: () => void;
}) {
  const { ui } = useLocale();
  const place = useCallback((button: HTMLButtonElement | null) => {
    const stage = button?.parentElement;
    const dock = stage
      ? Array.from(stage.children).find(
          (child): child is HTMLElement =>
            child instanceof HTMLElement && child.classList.contains("dock"),
        )
      : undefined;
    if (!button || !stage || !dock) return;
    const measure = () =>
      button.style.setProperty(
        "--jump-offset",
        `${Math.max(0, stage.clientHeight - dock.offsetTop)}px`,
      );
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    observer.observe(dock);
    return () => observer.disconnect();
  }, []);
  if (!visible) return null;
  return (
    <button
      ref={place}
      type="button"
      className="jump-latest"
      aria-label={ui.jumpLatest}
      onClick={() => {
        onClick();
        onJumped?.();
      }}
    >
      <ArrowDown weight="bold" aria-hidden="true" />
      <span>{ui.jumpLatest}</span>
    </button>
  );
}
