import React, { useState, useEffect, useCallback } from "react";
import {
  Activity,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Database,
  Cpu,
  Clock,
} from "lucide-react";
import type { HealthCheckResult } from "@repo/contracts";
import { api } from "../../common/lib/api-client";
import { useSSE } from "../../common/hooks/useSSE";
import { Card } from "../../common/components/ui/Card";
import { Button } from "../../common/components/ui/Button";
import { Badge } from "../../common/components/ui/Badge";
import { AdminTabHeader } from "../admin/AdminTabHeader";
import { Skeleton } from "../../common/components/ui/Skeleton";

export const DashboardView: React.FC = () => {
  const [health, setHealth] = useState<HealthCheckResult | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(true);

  const { isConnected } = useSSE();

  const fetchHealth = useCallback(async (silent = false) => {
    if (!silent) setLoadingHealth(true);
    try {
      const data = await api.health.check();
      setHealth(data);
    } catch {
      // ignore
    } finally {
      if (!silent) setLoadingHealth(false);
    }
  }, []);

  useEffect(() => {
    fetchHealth();
    const interval = setInterval(() => fetchHealth(true), 15000);
    return () => clearInterval(interval);
  }, [fetchHealth]);

  return (
    <div className="px-4 sm:px-6 lg:px-8 pb-6 sm:pb-8 space-y-6 max-w-6xl mx-auto">
      <AdminTabHeader
        title={
          <>
            <Activity className="h-5 w-5 text-accent" />
            <span>System Dashboard</span>
          </>
        }
        description="Real-time server health monitoring, database & Redis status, and memory metrics."
        actions={
          <>
            <Badge variant={isConnected ? "success" : "warning"}>
              {isConnected ? "Live Stream: Connected" : "Live Stream: Offline"}
            </Badge>
            <Button
              variant="outline"
              size="sm"
              onClick={() => fetchHealth(false)}
              isLoading={loadingHealth}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh Health</span>
            </Button>
          </>
        }
      />

      {/* Metrics Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* System Status Card */}
        <Card variant="default" className="p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-content-secondary">System Health</span>
            <Activity className="h-4 w-4 text-accent" />
          </div>
          <div className="mt-3">
            {loadingHealth && !health ? (
              <Skeleton className="h-6 w-24" />
            ) : (
              <div className="flex items-center gap-2">
                {health?.status === "ok" ? (
                  <CheckCircle2 className="h-5 w-5 text-success" />
                ) : (
                  <AlertTriangle className="h-5 w-5 text-warning" />
                )}
                <span className="text-lg font-semibold uppercase tracking-wider">
                  {health?.status ?? "Unknown"}
                </span>
              </div>
            )}
            <p className="text-[11px] text-content-muted mt-1">
              Live service status
            </p>
          </div>
        </Card>

        {/* Uptime Card */}
        <Card variant="default" className="p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-content-secondary">Uptime</span>
            <Clock className="h-4 w-4 text-accent" />
          </div>
          <div className="mt-3">
            {loadingHealth && !health ? (
              <Skeleton className="h-6 w-20" />
            ) : (
              <span className="text-lg font-semibold text-content-primary">
                {health?.uptime.formatted ?? "0s"}
              </span>
            )}
            <p className="text-[11px] text-content-muted mt-1">
              Continuous runtime
            </p>
          </div>
        </Card>

        {/* Database Status Card */}
        <Card variant="default" className="p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-content-secondary">Database (SQLite)</span>
            <Database className="h-4 w-4 text-accent" />
          </div>
          <div className="mt-3">
            {loadingHealth && !health ? (
              <Skeleton className="h-6 w-16" />
            ) : (
              <div className="flex items-center gap-2">
                <Badge
                  variant={health?.services.database.status === "up" ? "success" : "danger"}
                >
                  {health?.services.database.status?.toUpperCase() ?? "OFFLINE"}
                </Badge>
                {health?.services.database.responseTimeMs !== undefined && (
                  <span className="text-xs text-content-muted font-mono">
                    {health.services.database.responseTimeMs}ms
                  </span>
                )}
              </div>
            )}
            <p className="text-[11px] text-content-muted mt-1">
              Drizzle connection pool
            </p>
          </div>
        </Card>

        {/* Redis Status Card */}
        <Card variant="default" className="p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-content-secondary">Queue (Redis)</span>
            <Cpu className="h-4 w-4 text-accent" />
          </div>
          <div className="mt-3">
            {loadingHealth && !health ? (
              <Skeleton className="h-6 w-16" />
            ) : (
              <div className="flex items-center gap-2">
                <Badge
                  variant={health?.services.redis.status === "up" ? "success" : "danger"}
                >
                  {health?.services.redis.status?.toUpperCase() ?? "OFFLINE"}
                </Badge>
                {health?.services.redis.responseTimeMs !== undefined && (
                  <span className="text-xs text-content-muted font-mono">
                    {health.services.redis.responseTimeMs}ms
                  </span>
                )}
              </div>
            )}
            <p className="text-[11px] text-content-muted mt-1">
              BullMQ job engine
            </p>
          </div>
        </Card>
      </div>

      {/* Memory Consumption Bar */}
      {health && (
        <Card variant="default" className="p-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-content-primary">Memory Footprint</span>
            <div className="flex items-center gap-4 text-content-secondary font-mono text-[11px]">
              <span>RSS: <strong className="text-content-primary">{health.memory.rss}</strong></span>
              <span>Heap Total: <strong className="text-content-primary">{health.memory.heapTotal}</strong></span>
              <span>Heap Used: <strong className="text-accent">{health.memory.heapUsed}</strong></span>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
};
