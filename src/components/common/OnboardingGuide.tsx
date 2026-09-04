import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "../ui/button";
import { ArrowDown, BarChart3, Check, ChevronLeft, ChevronRight, LogIn, MonitorCog, Plus, RefreshCw, Settings, Swords, X } from "lucide-react";
import { cn } from "@/lib/utils";

interface OnboardingStep {
  target: string;
  title: string;
  description: string;
  icon: React.ElementType;
  position: "top" | "bottom" | "left" | "right";
}

const STEPS: OnboardingStep[] = [
  {
    target: "add-account",
    title: "Add your accounts",
    description: "Store a Riot ID with its client credentials. Rank, level and icon are fetched from the Riot API and kept in sync.",
    icon: Plus,
    position: "bottom",
  },
  {
    target: "connect",
    title: "One-click login",
    description: "Connect restarts the Riot client and types the credentials for you. Keep your hands off the keyboard and mouse while it runs.",
    icon: LogIn,
    position: "left",
  },
  {
    target: "client-status",
    title: "League client",
    description: "The running client is detected automatically: see which account is signed in and what it is doing (lobby, champion select, game, post-game), add it to the vault, change your status, reload a stuck client or sign out.",
    icon: MonitorCog,
    position: "right",
  },
  {
    target: "auto-accept",
    title: "Auto accept",
    description: "Ready checks get accepted for you, even while Summoner Vault sits in the tray.",
    icon: Check,
    position: "right",
  },
  {
    target: "auto-pick-ban",
    title: "Auto pick & ban",
    description: "Choose a champion to lock in and one to ban. The choice is remembered between launches.",
    icon: Swords,
    position: "right",
  },
  {
    target: "sync-all",
    title: "Sync with Riot",
    description: "Accounts refresh on their own every 10 minutes. Sync all forces an update and records a point in each account's rank history.",
    icon: RefreshCw,
    position: "bottom",
  },
  {
    target: "nav-insights",
    title: "Insights",
    description: "Your accounts as a ladder: tier distribution, LP gained this week, decay watchlist and best games across the vault.",
    icon: BarChart3,
    position: "right",
  },
  {
    target: "settings",
    title: "Settings",
    description: "Set the Riot client path (needed for login), your own API key, themes, notifications and encrypted backups.",
    icon: Settings,
    position: "right",
  },
];

interface OnboardingGuideProps {
  onComplete: () => void;
}

interface Position {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function OnboardingGuide({ onComplete }: OnboardingGuideProps) {
  // Only keep steps whose target exists on screen (e.g. "connect" needs at least one account)
  const steps = useMemo(() => STEPS.filter((s) => document.querySelector(`[data-onboarding="${s.target}"]`)), []);
  const [currentStep, setCurrentStep] = useState(0);
  const [targetPosition, setTargetPosition] = useState<Position | null>(null);

  const step = steps[currentStep];
  const StepIcon = step?.icon ?? Plus;

  const updateTargetPosition = useCallback(() => {
    if (!step) return;
    const target = document.querySelector(`[data-onboarding="${step.target}"]`);
    if (target) {
      const rect = target.getBoundingClientRect();
      setTargetPosition({ top: rect.top, left: rect.left, width: rect.width, height: rect.height });
    } else {
      setTargetPosition(null);
    }
  }, [step]);

  useEffect(() => {
    updateTargetPosition();
    window.addEventListener("resize", updateTargetPosition);
    window.addEventListener("scroll", updateTargetPosition, true);
    return () => {
      window.removeEventListener("resize", updateTargetPosition);
      window.removeEventListener("scroll", updateTargetPosition, true);
    };
  }, [updateTargetPosition]);

  useEffect(() => {
    if (steps.length === 0) onComplete();
  }, [steps.length, onComplete]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onComplete();
      if (e.key === "ArrowRight" || e.key === "Enter") handleNext();
      if (e.key === "ArrowLeft") handlePrev();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentStep, steps.length]);

  const handleNext = () => {
    if (currentStep < steps.length - 1) setCurrentStep(currentStep + 1);
    else onComplete();
  };

  const handlePrev = () => {
    if (currentStep > 0) setCurrentStep(currentStep - 1);
  };

  if (!step || !targetPosition) return null;

  const tooltipWidth = 340;
  const tooltipHeight = 190;
  const padding = 16;
  const arrowSize = 40;

  const getTooltipStyle = (): React.CSSProperties => {
    let top = 0;
    let left = 0;
    switch (step.position) {
      case "bottom":
        top = targetPosition.top + targetPosition.height + arrowSize + padding;
        left = targetPosition.left + targetPosition.width / 2 - tooltipWidth / 2;
        break;
      case "top":
        top = targetPosition.top - tooltipHeight - arrowSize - padding;
        left = targetPosition.left + targetPosition.width / 2 - tooltipWidth / 2;
        break;
      case "left":
        top = targetPosition.top + targetPosition.height / 2 - tooltipHeight / 2;
        left = targetPosition.left - tooltipWidth - arrowSize - padding;
        break;
      case "right":
        top = targetPosition.top + targetPosition.height / 2 - tooltipHeight / 2;
        left = targetPosition.left + targetPosition.width + arrowSize + padding;
        break;
    }
    left = Math.max(padding, Math.min(left, window.innerWidth - tooltipWidth - padding));
    top = Math.max(padding, Math.min(top, window.innerHeight - tooltipHeight - padding));
    return { top, left, width: tooltipWidth };
  };

  const getArrowStyle = (): React.CSSProperties => {
    const arrowOffset = 12;
    switch (step.position) {
      case "bottom":
        return { top: targetPosition.top + targetPosition.height + arrowOffset, left: targetPosition.left + targetPosition.width / 2 - 12, transform: "rotate(180deg)" };
      case "top":
        return { top: targetPosition.top - 24 - arrowOffset, left: targetPosition.left + targetPosition.width / 2 - 12, transform: "rotate(0deg)" };
      case "left":
        return { top: targetPosition.top + targetPosition.height / 2 - 12, left: targetPosition.left - 24 - arrowOffset, transform: "rotate(-90deg)" };
      case "right":
        return { top: targetPosition.top + targetPosition.height / 2 - 12, left: targetPosition.left + targetPosition.width + arrowOffset, transform: "rotate(90deg)" };
    }
  };

  // Rendered on <body> so it always paints above the app shell, whatever stacking contexts exist.
  return createPortal(
    <div className="fixed inset-0 z-[100]" role="dialog" aria-label="Guided tour">
      <div className="absolute inset-0 onboarding-overlay">
        <svg className="h-full w-full">
          <defs>
            <mask id="spotlight-mask">
              <rect x="0" y="0" width="100%" height="100%" fill="white" />
              <rect x={targetPosition.left - 8} y={targetPosition.top - 8} width={targetPosition.width + 16} height={targetPosition.height + 16} rx="10" fill="black" />
            </mask>
          </defs>
          <rect x="0" y="0" width="100%" height="100%" fill="rgba(3, 6, 14, 0.82)" mask="url(#spotlight-mask)" />
        </svg>
      </div>

      <div
        className="pointer-events-none absolute rounded-xl border-2 border-primary shadow-glow"
        style={{ top: targetPosition.top - 8, left: targetPosition.left - 8, width: targetPosition.width + 16, height: targetPosition.height + 16 }}
      />

      <div className="absolute z-10 text-primary onboarding-arrow" style={getArrowStyle()}>
        <ArrowDown className="h-6 w-6" />
      </div>

      <div className="absolute z-10 rounded-xl border border-border bg-card p-5 shadow-card-hover onboarding-tooltip" style={getTooltipStyle()}>
        <div className="mb-3 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/12">
            <StepIcon className="h-5 w-5 text-primary" />
          </div>
          <h3 className="font-display text-base font-semibold text-card-foreground">{step.title}</h3>
        </div>
        <p className="mb-4 text-sm leading-relaxed text-muted-foreground">{step.description}</p>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            {steps.map((_, index) => (
              <div key={index} className={cn("h-1.5 rounded-full transition-all", index === currentStep ? "w-4 bg-primary" : index < currentStep ? "w-1.5 bg-primary/50" : "w-1.5 bg-muted")} />
            ))}
            <span className="ml-2 text-xs text-muted-foreground tnum">
              {currentStep + 1}/{steps.length}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {currentStep > 0 && (
              <Button variant="ghost" size="sm" onClick={handlePrev} className="h-8 px-2" aria-label="Previous step">
                <ChevronLeft className="h-4 w-4" />
              </Button>
            )}
            <Button size="sm" onClick={handleNext} className="h-8 gap-1">
              {currentStep === steps.length - 1 ? (
                "Done"
              ) : (
                <>
                  Next
                  <ChevronRight className="h-4 w-4" />
                </>
              )}
            </Button>
          </div>
        </div>
        <button onClick={onComplete} className="absolute right-3 top-3 text-muted-foreground transition-colors hover:text-foreground" aria-label="Skip the tour">
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>,
    document.body,
  );
}
