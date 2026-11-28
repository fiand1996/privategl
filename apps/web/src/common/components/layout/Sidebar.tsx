import {
  Archive,
  Check,
  ChevronsUpDown,
  Compass,
  FolderTree,
  HardDrive,
  Image,
  Layers,
  Library,
  Map as MapIcon,
  Settings2,
  Star,
  Trash2,
} from "lucide-react";
import { HealthCheckResult, LibraryStorageStats, UserRole } from "@repo/contracts";
import React, { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../../context/AuthContext";
import { useSpace } from "../../../context/SpaceContext";

interface SidebarProps {
  mobileOpen: boolean;
  onNavigate: () => void;
  libraryStats: LibraryStorageStats | null;
  serverHealth: HealthCheckResult | null;
  serverOffline: boolean;
}

function formatVersionBadge(version?: string): string {
  if (!version) return "v0.0.0";
  return version.startsWith("v") ? version : `v${version}`;
}

function formatStorageSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB", "PB"];
  let value = bytes / 1024;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export const Sidebar: React.FC<SidebarProps> = ({
  mobileOpen,
  onNavigate,
  libraryStats,
  serverHealth,
  serverOffline,
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === UserRole.ADMIN;
  const { spaces, activeSpace, activeSpaceId, selectSpace } = useSpace();
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const switcherRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!switcherOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        switcherRef.current &&
        !switcherRef.current.contains(e.target as Node)
      ) {
        setSwitcherOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSwitcherOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [switcherOpen]);

  const primaryNavItems = [
    { path: "/photos", label: "Photos", icon: Image },
    { path: "/explore", label: "Explore", icon: Compass },
    { path: "/map", label: "Map", icon: MapIcon },
    { path: "/albums", label: "Albums", icon: Library },
    { path: "/folders", label: "Folders", icon: FolderTree },
  ];

  const secondaryNavItems = [
    { path: "/archive", label: "Archive", icon: Archive },
    { path: "/trash", label: "Trash", icon: Trash2 },
    { path: "/spaces", label: "Spaces", icon: Layers },
    { path: "/libraries", label: "Libraries", icon: HardDrive },
  ];

  const isCurrentActive = (path: string) => {
    if (path === "/photos") {
      return location.pathname === "/photos" || location.pathname === "/";
    }
    return location.pathname.startsWith(path);
  };

  const openRoute = (path: string) => {
    navigate(path);
    onNavigate();
  };

  const renderNavItem = (item: {
    path: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }) => {
    const Icon = item.icon;
    const isActive = isCurrentActive(item.path);
    return (
      <button
        key={item.path}
        type="button"
        onClick={() => openRoute(item.path)}
        aria-current={isActive ? "page" : undefined}
        className={`group flex w-full items-center gap-3.5 rounded-r-full py-2.5 pl-6 pr-4 text-left text-sm transition-colors duration-150 cursor-pointer ${
          isActive
            ? "bg-accent-subtle text-accent font-semibold"
            : "text-content-secondary hover:bg-surface-hover hover:text-content-primary font-medium"
        }`}
      >
        <Icon
          className={`h-4.5 w-4.5 shrink-0 transition-colors ${
            isActive
              ? "text-accent"
              : "text-content-muted group-hover:text-content-primary"
          }`}
        />
        <span className="truncate">{item.label}</span>
      </button>
    );
  };

  return (
    <aside
      className={`fixed bottom-0 left-0 top-18 z-30 flex w-60 shrink-0 select-none flex-col justify-between overflow-y-auto border-r border-border-default bg-canvas pt-4 transition-transform duration-200 md:static md:h-full md:translate-x-0 ${
        mobileOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full"
      }`}
    >
      <div className="flex flex-col">
        {/* Space Quick Switcher */}
        <div ref={switcherRef} className="relative px-3 pb-3.5">
          <button
            type="button"
            onClick={() => setSwitcherOpen((prev) => !prev)}
            aria-expanded={switcherOpen}
            aria-haspopup="menu"
            className={`w-full flex items-center justify-between gap-2 rounded-2xl border bg-surface hover:bg-surface-hover px-3 py-2 text-left transition-colors cursor-pointer group ${
              switcherOpen
                ? "border-accent"
                : "border-border-default hover:border-border-hover"
            }`}
            title="Switch active Space"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <span className="h-7 w-7 rounded-xl bg-accent-subtle text-accent flex items-center justify-center shrink-0">
                <Layers className="h-3.5 w-3.5" />
              </span>
              <span className="min-w-0">
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-content-subtle leading-none">
                  Space
                </span>
                <span className="block text-xs font-semibold text-content-primary truncate mt-0.5">
                  {activeSpace?.name || "Personal"}
                </span>
              </span>
            </span>
            <ChevronsUpDown className="h-4 w-4 text-content-muted group-hover:text-accent shrink-0 transition-colors" />
          </button>

          {switcherOpen && (
            <div
              role="menu"
              className="absolute left-3 right-3 top-full z-40 mt-1.5 rounded-2xl border border-border-default bg-elevated shadow-xl overflow-hidden"
            >
              <div className="max-h-60 overflow-y-auto p-1.5 space-y-0.5">
                {spaces.map((space) => {
                  const selected = space.id === activeSpaceId;
                  return (
                    <button
                      key={space.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      onClick={() => {
                        selectSpace(space.id);
                        setSwitcherOpen(false);
                        onNavigate();
                      }}
                      className={`w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                        selected
                          ? "bg-accent-subtle text-accent font-semibold"
                          : "text-content-secondary hover:bg-surface-hover hover:text-content-primary"
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Check
                          className={`h-3.5 w-3.5 shrink-0 ${
                            selected ? "opacity-100 text-accent" : "opacity-0"
                          }`}
                        />
                        <span className="truncate">{space.name}</span>
                      </span>
                      <span className="flex items-center gap-1 shrink-0 text-[10px] text-content-subtle">
                        {space.isDefault && (
                          <Star className="h-3 w-3 text-warning" aria-label="Default" />
                        )}
                        <span className="tabular-nums">{space.libraryCount}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Primary Media Nav */}
        <nav className="space-y-1 pr-3" aria-label="Media navigation">
          {primaryNavItems.map(renderNavItem)}
        </nav>

        {/* Subtle Section Label */}
        <div className="px-6 pt-6 pb-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-content-subtle">
            Library
          </span>
        </div>

        {/* Secondary Library Nav */}
        <nav className="space-y-1 pr-3" aria-label="Library navigation">
          {secondaryNavItems.map(renderNavItem)}
        </nav>
      </div>

      {/* Server Status, Version & Library Storage Footer */}
      <div className="px-4 py-3.5 border-t border-border-subtle space-y-2">
        {/* Server Online & App Version */}
        <button
          type="button"
          onClick={() => {
            if (isAdmin) openRoute("/admin");
          }}
          disabled={!isAdmin}
          title={
            serverOffline
              ? "Cannot reach API server"
              : serverHealth
                ? `Status: ${serverHealth.status.toUpperCase()} · Uptime: ${serverHealth.uptime.formatted}`
                : "Checking server status..."
          }
          className={`w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left transition-colors group ${
            isAdmin ? "hover:bg-surface-hover cursor-pointer" : "cursor-default"
          }`}
        >
          <span className="flex items-center gap-2 text-[11px] font-medium text-content-secondary">
            <span
              className={`h-2 w-2 rounded-full shrink-0 ${
                serverOffline
                  ? "bg-danger"
                  : serverHealth?.status === "degraded"
                    ? "bg-warning"
                    : serverHealth
                      ? "bg-success"
                      : "bg-content-subtle"
              }`}
            />
            <span className="truncate">
              {serverOffline
                ? "Server Offline"
                : serverHealth?.status === "degraded"
                  ? "Server Degraded"
                  : serverHealth
                    ? "Server Online"
                    : "Connecting..."}
            </span>
          </span>
          <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-mono font-medium text-content-muted group-hover:text-content-primary transition-colors">
            {formatVersionBadge(serverHealth?.version)}
          </span>
        </button>

        {/* Library Size & Total Media */}
        {libraryStats ? (
          <button
            type="button"
            onClick={() => openRoute("/libraries")}
            title={`Active: ${libraryStats.activeMedia.toLocaleString()} items (${formatStorageSize(libraryStats.activeSizeBytes)}) · Archive: ${libraryStats.archivedMedia.toLocaleString()} · Trash: ${libraryStats.trashedMedia.toLocaleString()}`}
            className="w-full rounded-2xl border border-border-subtle bg-surface hover:bg-surface-hover hover:border-border-hover px-3.5 py-2.5 text-left transition-colors cursor-pointer group"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-content-subtle group-hover:text-content-secondary transition-colors">
                <Settings2 className="h-3.5 w-3.5 text-accent shrink-0" />
                Storage
              </span>
              <span className="text-xs font-bold text-content-primary tabular-nums">
                {formatStorageSize(libraryStats.totalSizeBytes)}
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-content-secondary">
              <span className="font-medium tabular-nums">
                {libraryStats.totalMedia.toLocaleString()} media
              </span>
              <span className="text-[10px] text-content-muted tabular-nums truncate">
                {libraryStats.activePhotos.toLocaleString()}p ·{" "}
                {libraryStats.activeVideos.toLocaleString()}v
              </span>
            </div>
          </button>
        ) : null}
      </div>
    </aside>
  );
};
