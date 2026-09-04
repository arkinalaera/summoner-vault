import { useEffect } from "react";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { initDDragon } from "@/lib/ddragon";
import { applyTheme } from "@/lib/theme";
import { ClientProvider } from "@/state/client-context";
import { LcuProvider } from "@/state/lcu-context";
import { AccountsProvider } from "@/state/accounts-context";
import { CustomsProvider } from "@/state/customs-context";
import { AppShell } from "@/components/layout/AppShell";
import AccountsPage from "@/pages/AccountsPage";
import InsightsPage from "@/pages/InsightsPage";
import CustomsPage from "@/pages/CustomsPage";
import SettingsPage from "@/pages/SettingsPage";
import NotFound from "@/pages/NotFound";

const queryClient = new QueryClient();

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
    <QueryClientProvider client={queryClient}>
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
    </QueryClientProvider>
  );
};

export default App;
