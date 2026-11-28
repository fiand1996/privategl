import type { NavigateFunction } from "react-router-dom";

export interface BackNavigationState {
  fromPath?: string;
  fromLabel?: string;
}

export function deriveBackLabel(pathname: string): string {
  if (pathname.startsWith("/albums/")) return "Back to Album";
  if (pathname === "/albums") return "Back to Albums";
  if (pathname === "/photos" || pathname === "/") return "Back to Photos";
  if (pathname.startsWith("/folders")) return "Back to Folders";
  if (pathname.startsWith("/search")) return "Back to Search";
  if (pathname.startsWith("/map")) return "Back to Map";
  if (pathname.startsWith("/archive")) return "Back to Archive";
  if (pathname.startsWith("/trash")) return "Back to Trash";
  if (pathname.startsWith("/explore/moments/")) return "Back to Moment";
  if (pathname.startsWith("/explore/people/")) return "Back to Person";
  if (pathname.startsWith("/explore/curated")) return "Back";
  if (pathname.startsWith("/explore")) return "Back to Explore";
  return "Back";
}

export function buildOriginState(pathname: string, search = ""): BackNavigationState {
  return {
    fromPath: `${pathname}${search}`,
    fromLabel: deriveBackLabel(pathname),
  };
}

export function resolveBackNavigation(
  state: unknown,
  fallbackPath = "/explore",
  fallbackLabel = "Back to Explore",
): {
  label: string;
  goBack: (navigate: NavigateFunction) => void;
} {
  const navState =
    state && typeof state === "object" ? (state as BackNavigationState) : null;
  const fromPath = typeof navState?.fromPath === "string" ? navState.fromPath : undefined;
  const label =
    typeof navState?.fromLabel === "string" && navState.fromLabel.trim()
      ? navState.fromLabel
      : fallbackLabel;

  return {
    label,
    goBack: (navigate: NavigateFunction) => {
      if (fromPath && window.history.length > 1) {
        navigate(-1);
        return;
      }
      navigate(fromPath || fallbackPath);
    },
  };
}
