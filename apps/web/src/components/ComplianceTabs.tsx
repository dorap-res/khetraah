"use client";

import { useRef, type KeyboardEvent, type ReactNode } from "react";

export interface ComplianceTabItem<T extends string> {
  id: T;
  label: string;
  shortLabel?: string;
}

export interface ComplianceTabsProps<T extends string> {
  tabs: readonly ComplianceTabItem<T>[];
  activeTab: T;
  onChange: (nextTab: T) => void;
  ariaLabel: string;
  idPrefix?: string;
}

export function getTabId(id: string, idPrefix = "compliance"): string {
  return `${idPrefix}-tab-${id}`;
}

export function getTabPanelId(id: string, idPrefix = "compliance"): string {
  return `${idPrefix}-tabpanel-${id}`;
}

export function ComplianceTabs<T extends string>({
  tabs,
  activeTab,
  onChange,
  ariaLabel,
  idPrefix = "compliance",
}: ComplianceTabsProps<T>) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (tabs.length === 0) {
      return;
    }

    let nextIndex: number | null = null;

    switch (event.key) {
      case "ArrowRight":
        nextIndex = (index + 1) % tabs.length;
        break;
      case "ArrowLeft":
        nextIndex = (index - 1 + tabs.length) % tabs.length;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = tabs.length - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    const nextTab = tabs[nextIndex];
    if (!nextTab) {
      return;
    }

    onChange(nextTab.id);
    const nextButton = tabRefs.current[nextIndex];
    nextButton?.focus();
    nextButton?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  return (
    <div className="tabs-scroll-wrap">
      <div className="tabs" role="tablist" aria-label={ariaLabel}>
        {tabs.map((item, index) => {
          const isActive = item.id === activeTab;
          return (
            <button
              key={item.id}
              ref={(el) => {
                tabRefs.current[index] = el;
              }}
              type="button"
              role="tab"
              id={getTabId(item.id, idPrefix)}
              aria-selected={isActive}
              aria-controls={getTabPanelId(item.id, idPrefix)}
              tabIndex={isActive ? 0 : -1}
              className={`tab-btn ${isActive ? "active" : ""}`}
              onClick={() => onChange(item.id)}
              onKeyDown={(event) => handleKeyDown(event, index)}
            >
              {item.shortLabel ? (
                <>
                  <span className="tab-label-full">{item.label}</span>
                  <span className="tab-label-short" aria-hidden="true">
                    {item.shortLabel}
                  </span>
                </>
              ) : (
                item.label
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export interface ComplianceTabPanelProps {
  id: string;
  idPrefix?: string;
  className?: string;
  tabIndex?: number;
  children: ReactNode;
}

export function ComplianceTabPanel({
  id,
  idPrefix = "compliance",
  className,
  tabIndex = 0,
  children,
}: ComplianceTabPanelProps) {
  return (
    <div
      role="tabpanel"
      id={getTabPanelId(id, idPrefix)}
      aria-labelledby={getTabId(id, idPrefix)}
      tabIndex={tabIndex}
      className={className}
    >
      {children}
    </div>
  );
}
