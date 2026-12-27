import type { KeyboardEvent } from "react";

// Keep native link navigation while supporting arrow keys in the scrollable strip.
export function handleRouteKey(event: KeyboardEvent<HTMLElement>) {
  const links = Array.from(event.currentTarget.querySelectorAll("a"));
  const current = links.findIndex((link) => link === event.target);
  if (current < 0) return;
  const next: Record<string, number> = {
    Home: 0,
    End: links.length - 1,
    ArrowLeft: (current + links.length - 1) % links.length,
    ArrowRight: (current + 1) % links.length,
  };
  const link = links[next[event.key]];
  if (link) {
    event.preventDefault();
    link.focus();
    link.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}
