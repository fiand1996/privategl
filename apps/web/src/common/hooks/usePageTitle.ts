import React, { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";

const APP_TITLE = "PrivateGL";
const DEFAULT_PAGE_TITLE = "PrivateGL — Photo & Video Gallery";

const activeOverrides = new Map<symbol, string | null>();
let lastLocation = { pathname: "/", search: "" };

export function formatPageTitle(title?: string | null): string {
  const trimmed = title?.trim();
  return trimmed ? `${trimmed} — ${APP_TITLE}` : DEFAULT_PAGE_TITLE;
}

function resolveAdminTabLabel(tab: string | null): string {
  switch (tab) {
    case "users":
      return "Admin • User Accounts";
    case "settings":
      return "Admin • Server Settings";
    case "sso":
      return "Admin • SSO / OIDC";
    case "assistant":
      return "Admin • AI Assistant";
    case "image-edit":
      return "Admin • Image Edit AI";
    case "backups":
      return "Admin • Database Backups";
    default:
      return "Admin • System Dashboard";
  }
}

function resolveSettingsTabLabel(tab: string | null): string {
  switch (tab) {
    case "appearance":
      return "Settings • Appearance";
    case "api-keys":
      return "Settings • API Keys";
    default:
      return "Settings • Profile & Security";
  }
}

export function resolveRouteTitle(pathname: string, search: string): string {
  const params = new URLSearchParams(search);

  if (pathname === "/login") return formatPageTitle("Sign In");
  if (pathname === "/photos" || pathname === "/") return formatPageTitle("Photos");
  if (pathname === "/explore") return formatPageTitle("Explore");
  if (pathname === "/explore/moments") return formatPageTitle("Moments");
  if (pathname.startsWith("/explore/moments/")) return formatPageTitle("Moment");
  if (pathname === "/explore/curated") return formatPageTitle("Collection");
  if (pathname === "/explore/duplicates") return formatPageTitle("Duplicates");
  if (pathname === "/explore/people") return formatPageTitle("People");
  if (pathname.startsWith("/explore/people/")) return formatPageTitle("Person");
  if (pathname === "/explore/tags") return formatPageTitle("Tags");
  if (pathname === "/explore/places") return formatPageTitle("Places");
  if (pathname === "/map") return formatPageTitle("Map");
  if (pathname === "/albums") return formatPageTitle("Albums");
  if (pathname.startsWith("/albums/")) return formatPageTitle("Album");
  if (pathname === "/folders") return formatPageTitle("Folders");
  if (pathname === "/search") return formatPageTitle("Search");
  if (pathname === "/assistant") return formatPageTitle("AI Assistant");
  if (pathname === "/spaces") return formatPageTitle("Spaces");
  if (pathname === "/libraries") return formatPageTitle("Libraries");
  if (pathname === "/archive") return formatPageTitle("Archive");
  if (pathname === "/trash") return formatPageTitle("Trash");
  if (pathname === "/settings") {
    return formatPageTitle(resolveSettingsTabLabel(params.get("tab")));
  }
  if (pathname === "/admin") {
    return formatPageTitle(resolveAdminTabLabel(params.get("tab")));
  }

  return DEFAULT_PAGE_TITLE;
}

function applyDocumentTitle(pathname: string, search: string): void {
  lastLocation = { pathname, search };
  let overrideTitle: string | null = null;
  for (const val of activeOverrides.values()) {
    if (val && val.trim()) {
      overrideTitle = val.trim();
    }
  }
  document.title = overrideTitle
    ? formatPageTitle(overrideTitle)
    : resolveRouteTitle(pathname, search);
}

/**
 * Sets a dynamic browser tab title while the calling view is mounted.
 * Pass null/undefined while loading to fall back to the default route title.
 */
export function usePageTitle(title: string | null | undefined): void {
  const tokenRef = useRef<symbol | null>(null);
  if (!tokenRef.current) {
    tokenRef.current = Symbol("page-title");
  }

  useEffect(() => {
    const token = tokenRef.current!;
    activeOverrides.set(token, title?.trim() || null);
    applyDocumentTitle(lastLocation.pathname, lastLocation.search);
  }, [title]);

  useEffect(() => {
    const token = tokenRef.current!;
    return () => {
      activeOverrides.delete(token);
      applyDocumentTitle(lastLocation.pathname, lastLocation.search);
    };
  }, []);
}

export const PageTitleSync: React.FC = () => {
  const { pathname, search } = useLocation();

  useEffect(() => {
    applyDocumentTitle(pathname, search);
  }, [pathname, search]);

  return null;
};
