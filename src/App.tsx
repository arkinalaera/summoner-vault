import { lazy, useEffect } from "react";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { initDDragon } from "@/lib/ddragon";
import { applyTheme } from "@/lib/theme";
import { ClientProvider } from "@/state/client-context";
import { LcuProvider } from "@/state/lcu-context";
import { AccountsProvider } from "@/state/accounts-context";
import { CustomsProvider } from "@/state/customs-context";
import { AppShell } from "@/components/layout/AppShell";
import AccountsPage from "@/pages/AccountsPage";

// The vault is the landing page and stays in the startup bundle; the other pages are only
// downloaded when the player navigates to them (AppShell renders the Suspense boundary).
const InsightsPage = lazy(() => import("@/pages/InsightsPage"));
const CustomsPage = lazy(() => import("@/pages/CustomsPage"));
const SettingsPage = lazy(() => import("@/pages/SettingsPage"));
const NotFound = lazy(() => import("@/pages/NotFound"));

const App = () => {
  useEffect(() => {
    initDDragon();

    const loadTheme = async () => {
      const api = window.api;
      if (api?.getBackground) {
        try {
          const { theme, customColor } = await api.getBackground();
          applyTheme(theme, customColor);
          return;
        } catch (error) {
          console.error("Failed to load theme:", error);
        }
      }
      applyTheme("dark");
    };
    loadTheme();
  }, []);

  return (
    <TooltipProvider delayDuration={200}>
      <Toaster />
      <BrowserRouter>
        <ClientProvider>
          <LcuProvider>
            <AccountsProvider>
              <CustomsProvider>
                <Routes>
                  <Route element={<AppShell />}>
                    <Route path="/" element={<AccountsPage />} />
                    <Route path="/insights" element={<InsightsPage />} />
                    <Route path="/customs" element={<CustomsPage />} />
                    <Route path="/settings" element={<SettingsPage />} />
                    <Route path="*" element={<NotFound />} />
                  </Route>
                </Routes>
              </CustomsProvider>
            </AccountsProvider>
          </LcuProvider>
        </ClientProvider>
      </BrowserRouter>
    </TooltipProvider>
  );
};

export default App;
