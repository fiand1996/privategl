import React from "react";
import { useSearchParams } from "react-router-dom";
import { KeyRound, Palette, Settings, User } from "lucide-react";
import { AppearanceSettingsPanel } from "./components/AppearanceSettingsPanel";
import { AccountSettingsPanel } from "./components/AccountSettingsPanel";
import { ApiKeysView } from "../api-keys/ApiKeysView";
import { SettingsTabId } from "./types";

export const SettingsView: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const activeTab: SettingsTabId =
    rawTab === "appearance"
      ? SettingsTabId.APPEARANCE
      : rawTab === "api-keys"
        ? SettingsTabId.API_KEYS
        : SettingsTabId.ACCOUNT;

  const handleTabChange = (tabId: SettingsTabId) => {
    setSearchParams({ tab: tabId });
  };

  const tabs = [
    { id: SettingsTabId.ACCOUNT, label: "Profile & Security", icon: User },
    { id: SettingsTabId.APPEARANCE, label: "Appearance & Theme", icon: Palette },
    { id: SettingsTabId.API_KEYS, label: "API Keys", icon: KeyRound },
  ];

  return (
    <div className="flex flex-col h-full overflow-hidden bg-canvas">
      {/* Settings Header */}
      <div className="border-b border-border-default bg-surface/50 backdrop-blur-md px-4 sm:px-6 lg:px-8 pt-6 pb-0 shrink-0">
        <div className="max-w-6xl mx-auto">
          <div className="flex items-center gap-3 mb-2">
            <div className="h-8 w-8 rounded-lg bg-accent/15 text-accent flex items-center justify-center">
              <Settings className="h-4.5 w-4.5" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-content-primary">
                Settings
              </h1>
              <p className="text-xs text-content-muted">
                Manage your account security, theme preferences, and personal API keys
              </p>
            </div>
          </div>

          {/* Tab Navigation */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar mt-4">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleTabChange(tab.id)}
                  className={`flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-t-lg border-b-2 transition-all cursor-pointer whitespace-nowrap ${
                    isActive
                      ? "border-accent text-accent bg-accent-subtle/30"
                      : "border-transparent text-content-secondary hover:text-content-primary hover:bg-surface-hover/60"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Tab Content Area */}
      <div className="flex-1 overflow-y-auto">
        {activeTab === SettingsTabId.ACCOUNT && <AccountSettingsPanel />}
        {activeTab === SettingsTabId.APPEARANCE && <AppearanceSettingsPanel />}
        {activeTab === SettingsTabId.API_KEYS && <ApiKeysView embedded />}
      </div>
    </div>
  );
};
