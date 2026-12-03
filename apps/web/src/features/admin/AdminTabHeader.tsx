import React from "react";

interface AdminTabHeaderProps {
  title: React.ReactNode;
  description: string;
  actions?: React.ReactNode;
}

/**
 * Sticky sub-header shared across Administration and Settings tabs so primary actions
 * (Refresh Health, Add User, Add Provider, Reset Appearance) remain reachable while scrolling.
 */
export const AdminTabHeader: React.FC<AdminTabHeaderProps> = ({
  title,
  description,
  actions,
}) => {
  return (
    <div className="sticky top-0 z-10 -mx-4 sm:-mx-6 lg:-mx-8 px-4 sm:px-6 lg:px-8 py-3.5 bg-canvas/90 backdrop-blur-md border-b border-border-subtle">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-bold tracking-tight text-content-primary flex items-center gap-2">
            {title}
          </h2>
          <p className="text-xs text-content-secondary mt-0.5">{description}</p>
        </div>
        {actions && (
          <div className="flex items-center gap-2 shrink-0 self-start sm:self-auto">
            {actions}
          </div>
        )}
      </div>
    </div>
  );
};
