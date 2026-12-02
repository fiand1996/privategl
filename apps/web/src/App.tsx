import React, { Suspense, lazy } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppLayout } from "./common/components/layout/AppLayout";
import { PageTitleSync } from "./common/hooks/usePageTitle";
import { AssistantDrawerProvider } from "./context/AssistantDrawerContext";
import { useAuth } from "./context/AuthContext";
import { useSpace } from "./context/SpaceContext";

function lazyView<
  TModule extends Record<string, unknown>,
  K extends keyof TModule,
>(loader: () => Promise<TModule>, exportName: K) {
  return lazy(async () => {
    const mod = await loader();
    return { default: mod[exportName] as React.ComponentType };
  });
}

const LoginView = lazyView(() => import("./features/auth/LoginView"), "LoginView");
const SearchView = lazyView(() => import("./features/search/SearchView"), "SearchView");
const PhotosView = lazyView(() => import("./features/photos/PhotosView"), "PhotosView");
const ExploreView = lazyView(() => import("./features/explore/ExploreView"), "ExploreView");
const MomentsView = lazyView(() => import("./features/explore/MomentsView"), "MomentsView");
const MomentDetailView = lazyView(() => import("./features/explore/MomentDetailView"), "MomentDetailView");
const ExploreCategoryView = lazyView(() => import("./features/explore/ExploreCategoryView"), "ExploreCategoryView");
const DuplicatesView = lazyView(() => import("./features/explore/DuplicatesView"), "DuplicatesView");
const ExplorePeopleView = lazyView(() => import("./features/explore/ExplorePeopleView"), "ExplorePeopleView");
const PersonDetailView = lazyView(() => import("./features/explore/PersonDetailView"), "PersonDetailView");
const ExploreTagsView = lazyView(() => import("./features/explore/ExploreTagsView"), "ExploreTagsView");
const ExplorePlacesView = lazyView(() => import("./features/explore/ExplorePlacesView"), "ExplorePlacesView");
const MapView = lazyView(() => import("./features/map/MapView"), "MapView");
const AlbumsView = lazyView(() => import("./features/albums/AlbumsView"), "AlbumsView");
const AlbumDetailView = lazyView(() => import("./features/albums/AlbumDetailView"), "AlbumDetailView");
const FoldersView = lazyView(() => import("./features/folders/FoldersView"), "FoldersView");
const SpacesView = lazyView(() => import("./features/spaces/SpacesView"), "SpacesView");
const LibrariesView = lazyView(() => import("./features/libraries/LibrariesView"), "LibrariesView");
const SettingsView = lazyView(() => import("./features/settings/SettingsView"), "SettingsView");
const AssistantView = lazyView(() => import("./features/assistant/AssistantView"), "AssistantView");
const ArchiveView = lazyView(() => import("./features/photos/ArchiveView"), "ArchiveView");
const TrashView = lazyView(() => import("./features/photos/TrashView"), "TrashView");
const AdminView = lazyView(() => import("./features/admin/AdminView"), "AdminView");

const FullScreenLoader: React.FC = () => (
  <div className="h-full w-full bg-canvas flex flex-col items-center justify-center p-4">
    <img
      src="/loading.svg"
      alt="Loading..."
      className="w-16 h-16 select-none"
    />
  </div>
);

export const App: React.FC = () => {
  const { user, isLoading } = useAuth();
  const { activeSpace, isLoading: spacesLoading } = useSpace();

  if (isLoading || (user && spacesLoading && !activeSpace)) {
    return <FullScreenLoader />;
  }

  if (!user) {
    return (
      <BrowserRouter>
        <PageTitleSync />
        <Suspense fallback={<FullScreenLoader />}>
          <Routes>
            <Route path="/login" element={<LoginView />} />
            <Route path="*" element={<Navigate to="/login" replace />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    );
  }

  return (
    <BrowserRouter>
      <PageTitleSync />
      <AssistantDrawerProvider>
        <Suspense fallback={<FullScreenLoader />}>
        <Routes>
          {/* Dedicated Full-Width Search Experience (No Sidebar) */}
          <Route
            path="/search"
            element={<SearchView key={activeSpace?.id || "default"} />}
          />

          <Route element={<AppLayout />}>
            {/* Primary Routes */}
            <Route path="/" element={<Navigate to="/photos" replace />} />
            <Route path="/photos" element={<PhotosView />} />

            {/* Explore Hub, Curated Detail & Map Views */}
            <Route path="/explore" element={<ExploreView />} />
            <Route path="/explore/moments" element={<MomentsView />} />
            <Route path="/explore/moments/:key" element={<MomentDetailView />} />
            <Route path="/explore/curated" element={<ExploreCategoryView />} />
            <Route path="/explore/duplicates" element={<DuplicatesView />} />
            <Route path="/explore/people" element={<ExplorePeopleView />} />
            <Route path="/explore/people/:id" element={<PersonDetailView />} />
            <Route path="/explore/tags" element={<ExploreTagsView />} />
            <Route path="/explore/places" element={<ExplorePlacesView />} />
            <Route path="/map" element={<MapView />} />

            {/* Albums Hub & Album Detail View */}
            <Route path="/albums" element={<AlbumsView />} />
            <Route path="/albums/:id" element={<AlbumDetailView />} />

            {/* Folders Filesystem View */}
            <Route path="/folders" element={<FoldersView />} />

            {/* AI Assistant */}
            <Route path="/assistant" element={<AssistantView />} />

            {/* Dedicated Space Management & Libraries Routes */}
            <Route path="/spaces" element={<SpacesView />} />
            <Route path="/libraries" element={<LibrariesView />} />

            {/* User Settings (Appearance, Theme, Profile & Security) */}
            <Route path="/settings" element={<SettingsView />} />

            {/* Archive & Trash */}
            <Route path="/archive" element={<ArchiveView />} />
            <Route path="/trash" element={<TrashView />} />

            {/* Unified Administration Center */}
            <Route path="/admin" element={<AdminView />} />

            {/* Legacy redirects into unified Admin tabs */}
            <Route
              path="/dashboard"
              element={<Navigate to="/admin?tab=health" replace />}
            />
            <Route
              path="/users"
              element={<Navigate to="/admin?tab=users" replace />}
            />
            <Route
              path="/api-keys"
              element={<Navigate to="/settings?tab=api-keys" replace />}
            />

            {/* Catch-all */}
            <Route path="*" element={<Navigate to="/photos" replace />} />
          </Route>
        </Routes>
        </Suspense>
      </AssistantDrawerProvider>
    </BrowserRouter>
  );
};

export default App;
