import {
  compareSemver,
  HealthCheckResult,
  isComparableVersion,
  LibraryStorageStats,
  ReleaseUpdateStatus,
  ScanProgressEventData,
  SseEventType,
  UserRole,
} from "@repo/contracts";
import {
  LogOut,
  Menu,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { Outlet, useNavigate } from "react-router-dom";
import { useAssistantDrawer } from "../../../context/AssistantDrawerContext";
import { useAuth } from "../../../context/AuthContext";
import { useSpace } from "../../../context/SpaceContext";
import { GlobalSearchBar } from "../../../features/search/components/GlobalSearchBar";
import { useSSE } from "../../hooks/useSSE";
import { useScrollRestoration } from "../../hooks/useScrollRestoration";
import { markRestorationCachesDirty } from "../../hooks/useViewRestoration";
import { api } from "../../lib/api-client";
import { AppLogo } from "../app/Logo";
import {
  ignoreUpdateVersion,
  isUpdateDismissed,
  ReleaseUpdateModal,
  ServerMismatchBanner,
  snoozeUpdateReminder,
} from "../app/VersionNotices";
import { Sidebar } from "./Sidebar";

const AssistantView = lazy(async () => {
  const mod = await import("../../../features/assistant/AssistantView");
  return { default: mod.AssistantView };
});

export const AppLayout: React.FC = () => {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { activeSpaceId } = useSpace();
  const {
    isOpen: assistantOpen,
    isOnAssistantPage,
    closeDrawer: closeAssistantDrawer,
    toggleDrawer: toggleAssistantDrawer,
  } = useAssistantDrawer();
  const { ref: scrollContainerRef, onScroll: handleContainerScroll } =
    useScrollRestoration<HTMLDivElement>();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [activeScan, setActiveScan] = useState<ScanProgressEventData | null>(
    null,
  );
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [libraryStats, setLibraryStats] = useState<LibraryStorageStats | null>(
    null,
  );
  const [serverHealth, setServerHealth] = useState<HealthCheckResult | null>(
    null,
  );
  const [serverOffline, setServerOffline] = useState(false);
  const [versionMismatchBackend, setVersionMismatchBackend] = useState<
    string | null
  >(null);
  const [releaseUpdate, setReleaseUpdate] =
    useState<ReleaseUpdateStatus | null>(null);
  const [releaseModalOpen, setReleaseModalOpen] = useState(false);
  const initialServerVersionRef = useRef<string | null>(null);
  const lastHealthCheckAtRef = useRef<number>(0);

  const loadLibraryStats = useCallback(async () => {
    try {
      const stats = await api.libraries.getStats();
      setLibraryStats(stats);
    } catch {
      // silent footer stat failure
    }
  }, []);

  const loadServerHealth = useCallback(async () => {
    lastHealthCheckAtRef.current = Date.now();
    try {
      const health = await api.health.check();
      setServerHealth(health);
      setServerOffline(false);

      const runningVersion = health.version;
      if (!initialServerVersionRef.current && runningVersion) {
        initialServerVersionRef.current = runningVersion;
      }

      const bundleVersion =
        typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.0.0";
      const bundleNewer =
        isComparableVersion(bundleVersion) &&
        isComparableVersion(runningVersion) &&
        compareSemver(runningVersion, bundleVersion) > 0;
      const sessionNewer =
        initialServerVersionRef.current !== null &&
        isComparableVersion(initialServerVersionRef.current) &&
        isComparableVersion(runningVersion) &&
        compareSemver(runningVersion, initialServerVersionRef.current) > 0;

      if (bundleNewer || sessionNewer) {
        setVersionMismatchBackend(runningVersion);
      }
    } catch {
      setServerOffline(true);
    }
  }, []);

  useEffect(() => {
    if (isOnAssistantPage) {
      closeAssistantDrawer();
    }
  }, [isOnAssistantPage, closeAssistantDrawer]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        toggleAssistantDrawer();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [toggleAssistantDrawer]);

  useEffect(() => {
    void loadLibraryStats();
    void loadServerHealth();
    const healthTimer = window.setInterval(() => {
      void loadServerHealth();
    }, 60_000);
    const handleWindowFocus = () => {
      if (Date.now() - lastHealthCheckAtRef.current > 15_000) {
        void loadServerHealth();
      }
    };
    const handleRefresh = () => {
      void loadLibraryStats();
    };
    window.addEventListener("focus", handleWindowFocus);
    window.addEventListener("privategl:stats-dirty", handleRefresh);
    return () => {
      window.clearInterval(healthTimer);
      window.removeEventListener("focus", handleWindowFocus);
      window.removeEventListener("privategl:stats-dirty", handleRefresh);
    };
  }, [loadLibraryStats, loadServerHealth, activeSpaceId]);

  useEffect(() => {
    if (user?.role !== UserRole.ADMIN) {
      setReleaseUpdate(null);
      setReleaseModalOpen(false);
      return;
    }

    let active = true;
    const checkLatestRelease = async () => {
      try {
        const status = await api.health.checkUpdate(false);
        if (!active) return;
        setReleaseUpdate(status);
        if (
          status.enabled &&
          status.hasUpdate &&
          status.latestVersion &&
          status.releaseUrl &&
          !isUpdateDismissed(status.latestVersion)
        ) {
          setReleaseModalOpen(true);
        }
      } catch {
        // Silent degradation when offline or rate-limited
      }
    };

    void checkLatestRelease();
    const updateTimer = window.setInterval(() => {
      void checkLatestRelease();
    }, 6 * 60 * 60 * 1000);

    return () => {
      active = false;
      window.clearInterval(updateTimer);
    };
  }, [user?.role]);

  useSSE({
    onEvent: {
      [SseEventType.SCAN_PROGRESS]: (data: unknown) => {
        const scan = data as ScanProgressEventData;
        if (scan.spaceId && activeSpaceId && scan.spaceId !== activeSpaceId) return;
        setActiveScan(scan);
      },
      [SseEventType.SCAN_COMPLETED]: (data: unknown) => {
        const scan = data as ScanProgressEventData;
        if (scan.spaceId && activeSpaceId && scan.spaceId !== activeSpaceId) return;
        markRestorationCachesDirty(scan.spaceId ?? activeSpaceId);
        setActiveScan({ ...scan, isFinished: true });
        void loadLibraryStats();
        setTimeout(() => setActiveScan(null), 4000);
      },
      [SseEventType.MEDIA_UPDATED]: (data: unknown) => {
        const evt = data as { spaceId?: string };
        if (evt?.spaceId && activeSpaceId && evt.spaceId !== activeSpaceId) return;
        markRestorationCachesDirty(evt?.spaceId ?? activeSpaceId);
      },
      [SseEventType.MEDIA_DELETED]: (data: unknown) => {
        const evt = data as { spaceId?: string };
        if (evt?.spaceId && activeSpaceId && evt.spaceId !== activeSpaceId) return;
        markRestorationCachesDirty(evt?.spaceId ?? activeSpaceId);
      },
      [SseEventType.SCAN_FAILED]: (data: unknown) => {
        const scan = data as ScanProgressEventData;
        if (scan.spaceId && activeSpaceId && scan.spaceId !== activeSpaceId) return;
        void loadLibraryStats();
        setTimeout(() => setActiveScan(null), 4000);
      },
    },
  });

  return (
    <div className="fixed inset-0 flex flex-col overflow-hidden bg-canvas text-content-primary">
      {/* Full-Width Top Navigation Bar (spans cleanly above Sidebar & Main) */}
      <header className="z-40 flex h-18 w-full shrink-0 items-center justify-between border-b border-border-default bg-canvas/95 px-4 backdrop-blur-md sm:px-6">
        {/* Left: Mobile Menu + Brand Logo */}
        <div
          className={`${
            mobileSearchOpen ? "hidden sm:flex" : "flex"
          } items-center gap-2 sm:gap-3 min-w-0 md:w-54 shrink-0`}
        >
          <button
            type="button"
            onClick={() => setMobileNavOpen((open) => !open)}
            className="rounded-full p-2 text-content-secondary transition-colors hover:bg-surface-hover hover:text-content-primary cursor-pointer md:hidden"
            aria-label={mobileNavOpen ? "Close menu" : "Open menu"}
          >
            {mobileNavOpen ? (
              <X className="h-5 w-5" />
            ) : (
              <Menu className="h-5 w-5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => navigate("/photos")}
            className="flex items-center gap-2 cursor-pointer hover:opacity-85 transition-opacity"
          >
            <AppLogo size={30} showText={true} compactOnMobile={true} />
          </button>
        </div>

        {/* Left: Global Search Bar with Focus Mega Menu (spaced cleanly from sidebar boundary) */}
        <GlobalSearchBar
          dropdownAlign="left"
          mobileExpanded={mobileSearchOpen}
          onMobileClose={() => setMobileSearchOpen(false)}
          className={
            mobileSearchOpen
              ? "flex-1 min-w-0 sm:max-w-3xl sm:ml-6 sm:mr-auto sm:pr-4"
              : "hidden sm:block flex-1 min-w-0 max-w-3xl sm:ml-6 sm:mr-auto sm:pr-4"
          }
        />

        {/* Right Actions */}
        <div
          className={`${
            mobileSearchOpen ? "hidden sm:flex" : "flex"
          } shrink-0 items-center gap-2 sm:gap-3 pl-2`}
        >
          {/* Mobile Search Icon Trigger */}
          <button
            type="button"
            onClick={() => setMobileSearchOpen(true)}
            aria-label="Open search"
            className="sm:hidden h-9 w-9 rounded-full border border-border-default bg-surface hover:bg-surface-hover flex items-center justify-center text-content-secondary hover:text-content-primary transition-colors cursor-pointer"
          >
            <Search className="h-4 w-4" />
          </button>
          {/* Active Scan Indicator */}
          {activeScan && !activeScan.isFinished && (
            <button
              type="button"
              onClick={() => navigate("/libraries")}
              className="flex items-center gap-1.5 sm:gap-2 rounded-full bg-accent-subtle px-2.5 sm:px-3.5 py-1.5 text-xs font-medium text-accent cursor-pointer hover:bg-accent/25 transition-colors"
              title={`Scanning ${activeScan.libraryName}: ${activeScan.filesScanned} items`}
            >
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              <span className="hidden sm:inline">
                Indexing {activeScan.filesScanned}
              </span>
            </button>
          )}

          {/* AI Assistant Quick Drawer Toggle */}
          <button
            type="button"
            onClick={() => {
              setUserMenuOpen(false);
              setMobileNavOpen(false);
              toggleAssistantDrawer();
            }}
            aria-label="Toggle AI Assistant"
            aria-expanded={assistantOpen || isOnAssistantPage}
            title="AI Assistant (⌘J / Ctrl+J)"
            className={`h-9 w-9 lg:w-auto lg:px-3 inline-flex items-center justify-center gap-2 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
              assistantOpen || isOnAssistantPage
                ? "border-accent-border bg-accent-subtle text-accent"
                : "border-border-default bg-surface text-content-secondary hover:bg-surface-hover hover:text-content-primary"
            }`}
          >
            <Sparkles className="h-4 w-4 shrink-0" />
            <span className="hidden lg:inline">Assistant</span>
          </button>

          {/* User Avatar & Dropdown Card */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setUserMenuOpen((o) => !o)}
              className="h-9 w-9 rounded-full bg-accent text-accent-foreground font-semibold text-sm flex items-center justify-center cursor-pointer hover:opacity-90 transition-opacity uppercase shadow-xs"
              title="Account menu"
            >
              {user?.username?.charAt(0) || "A"}
            </button>

            {userMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setUserMenuOpen(false)}
                />
                <div className="absolute right-0 mt-2.5 w-60 rounded-3xl border border-border-default bg-elevated shadow-2xl z-40 p-2 text-sm animate-in fade-in zoom-in-95 duration-100">
                  <div className="px-3.5 py-3 mb-1 rounded-2xl bg-surface">
                    <p className="font-semibold text-content-primary truncate">
                      {user?.username}
                    </p>
                    <p className="text-xs text-content-muted capitalize mt-0.5">
                      {user?.role} account
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      navigate("/settings?tab=profile");
                    }}
                    className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-medium text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
                  >
                    <Settings className="h-4 w-4" />
                    <span>Settings</span>
                  </button>

                  {user?.role === UserRole.ADMIN && (
                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        navigate("/admin");
                      }}
                      className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-medium text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
                    >
                      <ShieldCheck className="h-4 w-4" />
                      <span>Administration</span>
                    </button>
                  )}

                  <div className="my-1.5 border-t border-border-subtle" />

                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      logout();
                    }}
                    className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-medium text-danger hover:bg-danger-subtle transition-colors cursor-pointer"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>Sign out</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Body Below Navbar: Sidebar + Scrollable Content */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Mobile backdrop */}
        {mobileNavOpen && (
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setMobileNavOpen(false)}
            className="fixed inset-0 top-18 z-30 bg-overlay backdrop-blur-sm md:hidden"
          />
        )}

        {/* Sidebar */}
        <Sidebar
          mobileOpen={mobileNavOpen}
          onNavigate={() => setMobileNavOpen(false)}
          libraryStats={libraryStats}
          serverHealth={serverHealth}
          serverOffline={serverOffline}
        />

        <main className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
          {versionMismatchBackend && (
            <ServerMismatchBanner
              frontendVersion={
                typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.0.0"
              }
              backendVersion={versionMismatchBackend}
              onReload={() => window.location.reload()}
            />
          )}
          <div
            ref={scrollContainerRef}
            onScroll={handleContainerScroll}
            className="flex-1 overflow-y-auto"
          >
            <Suspense
              fallback={
                <div className="flex h-full min-h-[240px] items-center justify-center p-8">
                  <img
                    src="/loading.svg"
                    alt="Loading..."
                    className="h-10 w-10 select-none opacity-75"
                  />
                </div>
              }
            >
              <Outlet key={activeSpaceId || "default"} />
            </Suspense>
          </div>
        </main>

        {/* Right Side AI Assistant Drawer */}
        {assistantOpen && !isOnAssistantPage && (
          <>
            <div
              onClick={closeAssistantDrawer}
              className="fixed inset-0 top-18 z-30 bg-overlay/70 backdrop-blur-[1px]"
              aria-hidden="true"
            />
            <aside
              aria-label="AI Assistant Drawer"
              className="fixed top-18 bottom-0 right-0 z-40 w-full max-w-[460px] border-l border-border-default bg-canvas shadow-2xl flex flex-col animate-in fade-in slide-in-from-right-4 duration-150"
            >
              <Suspense
                fallback={
                  <div className="flex h-full items-center justify-center p-8">
                    <img
                      src="/loading.svg"
                      alt="Loading..."
                      className="h-8 w-8 select-none opacity-75"
                    />
                  </div>
                }
              >
                <AssistantView
                  key={activeSpaceId || "default"}
                  variant="drawer"
                  onClose={closeAssistantDrawer}
                  onExpand={() => {
                    closeAssistantDrawer();
                    navigate("/assistant");
                  }}
                />
              </Suspense>
            </aside>
          </>
        )}
      </div>

      <ReleaseUpdateModal
        isOpen={releaseModalOpen}
        update={releaseUpdate}
        onCloseSession={() => setReleaseModalOpen(false)}
        onRemindLater={() => {
          snoozeUpdateReminder();
          setReleaseModalOpen(false);
        }}
        onIgnore={(version) => {
          ignoreUpdateVersion(version);
          setReleaseModalOpen(false);
        }}
      />
    </div>
  );
};
