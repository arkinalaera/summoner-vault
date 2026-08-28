import { useEffect, useState } from "react";
import { Outlet } from "react-router-dom";
import { Sidebar } from "@/components/layout/Sidebar";
import { useAccounts } from "@/state/accounts-context";
import { useLocalStorage } from "@/hooks/use-local-storage";
import { cn } from "@/lib/utils";

const COMPACT_QUERY = "(max-width: 1279px)";

export function AppShell() {
  const [collapsedPref, setCollapsedPref] = useLocalStorage<boolean | null>("sv_sidebar_collapsed", null);
  const [compactViewport, setCompactViewport] = useState(() => typeof window !== "undefined" && window.matchMedia(COMPACT_QUERY).matches);
  const { isSyncingAll, syncProgress } = useAccounts();

  useEffect(() => {
    const mql = window.matchMedia(COMPACT_QUERY);
    const update = () => setCompactViewport(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);

  const collapsed = collapsedPref ?? compactViewport;

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background text-foreground">
      <Sidebar collapsed={collapsed} onToggle={() => setCollapsedPref(!collapsed)} />

      <div className="relative flex min-w-0 flex-1 flex-col">
        {/* Global sync progress — a hairline at the top of the content area */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-30 h-0.5 overflow-hidden" aria-hidden={!isSyncingAll}>
          {isSyncingAll && (
            <div
              className={cn("h-full bg-primary transition-[width] duration-500", !syncProgress && "w-1/3 animate-indeterminate")}
              style={syncProgress ? { width: `${Math.max(8, (syncProgress.done / Math.max(1, syncProgress.total)) * 100)}%` } : undefined}
            />
          )}
        </div>

        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1480px] px-5 py-6 sm:px-8 lg:px-10">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
