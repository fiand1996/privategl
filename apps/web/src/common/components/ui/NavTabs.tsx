import React from "react";
import { useLocation, useNavigate } from "react-router-dom";

export interface NavTabItem {
  id: string;
  label: string;
  path: string;
  count?: number;
  icon?: React.ReactNode;
}

export interface NavTabsProps {
  tabs: NavTabItem[];
  className?: string;
}

export const NavTabs: React.FC<NavTabsProps> = ({ tabs, className = "" }) => {
  const location = useLocation();
  const navigate = useNavigate();

  const isTabActive = (tabPath: string) => {
    // If tabPath has query params or exact path match
    return location.pathname === tabPath;
  };

  return (
    <div
      className={`flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border border-border-default bg-surface/90 p-1 shadow-xs ${className}`}
      role="tablist"
    >
      {tabs.map((tab) => {
        const active = isTabActive(tab.path);
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => navigate(tab.path)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-all duration-150 flex items-center gap-2 cursor-pointer border ${
              active
                ? "bg-surface-hover text-content-primary border-border-default shadow-xs"
                : "text-content-secondary hover:text-content-primary hover:bg-surface-hover/60 border-transparent"
            }`}
          >
            {tab.icon && (
              <span className={`shrink-0 transition-colors ${active ? "text-accent" : "text-content-muted"}`}>
                {tab.icon}
              </span>
            )}
            <span>{tab.label}</span>
            {typeof tab.count === "number" && (
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-md font-mono ${
                  active ? "bg-accent-subtle text-accent" : "bg-muted text-content-muted"
                }`}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};
