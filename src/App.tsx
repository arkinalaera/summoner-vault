import { useEffect } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import Index from "./pages/Index";
import NotFound from "./pages/NotFound";
import Settings from "./pages/Settings";
import { initDDragon } from "@/lib/ddragon";

const queryClient = new QueryClient();

// Apply theme class to document
export function applyTheme(theme: string, customColor?: string) {
  const root = document.documentElement;

  // Remove all theme classes
  root.classList.remove("theme-darker", "theme-blue", "theme-purple", "theme-green", "theme-custom");

  // Apply dark mode (always dark for this app)
  root.classList.add("dark");

  // Apply theme class if not default
  if (theme !== "dark") {
    root.classList.add(`theme-${theme}`);
  }

  // Set custom color CSS variables if custom theme
  if (theme === "custom" && customColor) {
    // Convert hex to HSL
    const hsl = hexToHSL(customColor);
    root.style.setProperty("--custom-bg-h", String(hsl.h));
    root.style.setProperty("--custom-bg-s", `${hsl.s}%`);
    root.style.setProperty("--custom-bg-l", `${hsl.l}%`);
  }
}

// Helper: convert hex color to HSL
function hexToHSL(hex: string): { h: number; s: number; l: number } {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (!result) return { h: 230, s: 35, l: 7 };

  let r = parseInt(result[1], 16) / 255;
  let g = parseInt(result[2], 16) / 255;
  let b = parseInt(result[3], 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
      case g: h = ((b - r) / d + 2) / 6; break;
      case b: h = ((r - g) / d + 4) / 6; break;
    }
  }

  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

const App = () => {
  useEffect(() => {
    // Initialize DDragon on startup (version + champions)
    initDDragon();

    // Load and apply saved theme
    const loadTheme = async () => {
      const api = window.api;
      if (api?.getBackground) {
        try {
          const { theme, customColor } = await api.getBackground();
          applyTheme(theme, customColor);
        } catch (error) {
          console.error("Failed to load theme:", error);
          applyTheme("dark");
        }
      } else {
        applyTheme("dark");
      }
    };
    loadTheme();
  }, []);

  return (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Index />} />
          <Route path="/settings" element={<Settings />} />
          {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
  );
};

export default App;
