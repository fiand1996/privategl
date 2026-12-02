import { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import {
  AssistantPageContext,
  AssistantPageContextType,
} from "@repo/contracts";
import { api } from "../../../common/lib/api-client";
import { useSpace } from "../../../context/SpaceContext";

const entityNameCache = new Map<string, string>();

interface ResolvedPageContext {
  pageContext: AssistantPageContext | null;
  label: string | null;
  routeKey: string;
}

export function useAssistantPageContext(enabled: boolean): ResolvedPageContext {
  const location = useLocation();
  const { activeSpaceId } = useSpace();
  const [resolvedName, setResolvedName] = useState<{
    key: string;
    name: string;
  } | null>(null);

  const routeKey = `${location.pathname}${location.search}`;

  const parsedRoute = useMemo(() => {
    if (!enabled) return null;
    const { pathname, search } = location;
    const params = new URLSearchParams(search);

    const albumMatch = pathname.match(/^\/albums\/([^/]+)$/);
    if (albumMatch?.[1]) {
      return {
        kind: "album" as const,
        id: decodeURIComponent(albumMatch[1]),
        pathname,
      };
    }

    const personMatch = pathname.match(/^\/explore\/people\/([^/]+)$/);
    if (personMatch?.[1]) {
      return {
        kind: "person" as const,
        id: decodeURIComponent(personMatch[1]),
        pathname,
      };
    }

    const momentMatch = pathname.match(/^\/explore\/moments\/([^/]+)$/);
    if (momentMatch?.[1]) {
      return {
        kind: "moment" as const,
        key: decodeURIComponent(momentMatch[1]),
        pathname,
      };
    }

    if (pathname === "/explore/duplicates") {
      return { kind: "duplicates" as const, pathname };
    }
    if (pathname === "/folders") {
      return {
        kind: "folder" as const,
        folderPath: params.get("path") || "/",
        pathname,
      };
    }
    if (pathname === "/search") {
      return {
        kind: "search" as const,
        searchQuery: params.get("q") || undefined,
        pathname,
      };
    }
    if (pathname === "/archive") {
      return { kind: "archive" as const, pathname };
    }
    if (pathname === "/trash") {
      return { kind: "trash" as const, pathname };
    }
    if (pathname === "/photos") {
      return { kind: "photos" as const, pathname };
    }
    if (pathname.startsWith("/explore") || pathname === "/map") {
      return { kind: "explore" as const, pathname };
    }

    return null;
  }, [enabled, location]);

  const cacheKey = useMemo(() => {
    if (!parsedRoute) return null;
    if (parsedRoute.kind !== "album" && parsedRoute.kind !== "person") {
      return null;
    }
    return `${activeSpaceId ?? "default"}:${parsedRoute.kind}:${parsedRoute.id}`;
  }, [activeSpaceId, parsedRoute]);

  useEffect(() => {
    if (
      !enabled ||
      !parsedRoute ||
      !cacheKey ||
      (parsedRoute.kind !== "album" && parsedRoute.kind !== "person")
    ) {
      return;
    }
    if (entityNameCache.has(cacheKey)) return;

    let cancelled = false;
    const load =
      parsedRoute.kind === "album"
        ? api.albums.getById(parsedRoute.id).then((a) => a.name)
        : api.people.getById(parsedRoute.id).then((p) => p.name);

    load
      .then((name) => {
        if (!cancelled && name) {
          entityNameCache.set(cacheKey, name);
          setResolvedName({ key: cacheKey, name });
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [cacheKey, enabled, parsedRoute]);

  return useMemo(() => {
    if (!enabled || !parsedRoute) {
      return { pageContext: null, label: null, routeKey };
    }

    const cachedEntityName = cacheKey
      ? (entityNameCache.get(cacheKey) ??
        (resolvedName?.key === cacheKey ? resolvedName.name : undefined))
      : undefined;

    switch (parsedRoute.kind) {
      case "album":
        return {
          routeKey,
          pageContext: {
            type: AssistantPageContextType.ALBUM,
            path: routeKey,
            albumId: parsedRoute.id,
            ...(cachedEntityName ? { albumName: cachedEntityName } : {}),
          },
          label: cachedEntityName
            ? `Album "${cachedEntityName}"`
            : "Current album",
        };
      case "person":
        return {
          routeKey,
          pageContext: {
            type: AssistantPageContextType.PERSON,
            path: routeKey,
            personId: parsedRoute.id,
            ...(cachedEntityName ? { personName: cachedEntityName } : {}),
          },
          label: cachedEntityName
            ? `Person "${cachedEntityName}"`
            : "Current person",
        };
      case "moment":
        return {
          routeKey,
          pageContext: {
            type: AssistantPageContextType.MOMENT,
            path: routeKey,
            momentKey: parsedRoute.key,
          },
          label: "Current moment",
        };
      case "duplicates":
        return {
          routeKey,
          pageContext: {
            type: AssistantPageContextType.DUPLICATES,
            path: routeKey,
          },
          label: "Duplicates view",
        };
      case "folder":
        return {
          routeKey,
          pageContext: {
            type: AssistantPageContextType.FOLDER,
            path: routeKey,
            folderPath: parsedRoute.folderPath,
          },
          label:
            parsedRoute.folderPath === "/"
              ? "Root folder"
              : `Folder ${parsedRoute.folderPath}`,
        };
      case "search":
        return {
          routeKey,
          pageContext: {
            type: AssistantPageContextType.SEARCH,
            path: routeKey,
            ...(parsedRoute.searchQuery
              ? { searchQuery: parsedRoute.searchQuery }
              : {}),
          },
          label: parsedRoute.searchQuery
            ? `Search "${parsedRoute.searchQuery}"`
            : "Search results",
        };
      case "archive":
        return {
          routeKey,
          pageContext: {
            type: AssistantPageContextType.ARCHIVE,
            path: routeKey,
          },
          label: "Archive",
        };
      case "trash":
        return {
          routeKey,
          pageContext: {
            type: AssistantPageContextType.TRASH,
            path: routeKey,
          },
          label: "Trash",
        };
      case "photos":
        return {
          routeKey,
          pageContext: {
            type: AssistantPageContextType.PHOTOS,
            path: routeKey,
          },
          label: "Timeline",
        };
      case "explore":
        return {
          routeKey,
          pageContext: {
            type: AssistantPageContextType.EXPLORE,
            path: routeKey,
          },
          label: "Explore",
        };
    }
  }, [cacheKey, enabled, parsedRoute, resolvedName, routeKey]);
}
