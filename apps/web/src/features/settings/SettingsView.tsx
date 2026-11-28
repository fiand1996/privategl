import React from "react";
import { useSearchParams } from "react-router-dom";
import { KeyRound, Palette, User } from "lucide-react";
import { AppearanceSettingsPanel } from "./components/AppearanceSettingsPanel";
import { AccountSettingsPanel } from "./components/AccountSettingsPanel";
import { ApiKeysView } from "../api-keys/ApiKeysView";
import { SettingsTabId } from "./types";
import { Heading } from "../../common/components/ui/Heading";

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
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-6xl mx-auto">
      <div>
        <Heading level={2} className="text-2xl font-bold tracking-tight">
          Settings
        </Heading>
        <p className="text-xs text-content-secondary mt-1">
          Manage your account security, theme preferences, and personal API keys.
        </p>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-border-default pb-px">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleTabChange(tab.id)}
              className={`flex items-center gap-2 px-4 py-2.5 text-xs font-medium border-b-2 transition-all cursor-pointer ${
                isActive
                  ? "border-accent text-accent font-semibold"
                  : "border-transparent text-content-secondary hover:text-content-primary hover:border-border-default"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      <div>
        {activeTab === SettingsTabId.ACCOUNT && <AccountSettingsPanel />}
        {activeTab === SettingsTabId.APPEARANCE && <AppearanceSettingsPanel />}
        {activeTab === SettingsTabId.API_KEYS && <ApiKeysView embedded />}
      </div>
    </div>
  );
};
