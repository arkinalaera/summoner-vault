import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

const STEPS: { step: string; label: string; typing?: boolean }[] = [
  { step: "renderer-start", label: "Starting" },
  { step: "close-clients", label: "Closing clients" },
  { step: "launch-client", label: "Launching Riot client" },
  { step: "wait-login-window", label: "Waiting for login window", typing: true },
  { step: "focus-window", label: "Focusing window", typing: true },
  { step: "type-credentials", label: "Typing credentials", typing: true },
  { step: "confirm-login", label: "Confirming", typing: true },
  { step: "wait-signin", label: "Waiting for sign-in" },
  { step: "launch-league", label: "Starting League of Legends" },
  { step: "completed", label: "Signed in" },
];

interface LoginProgressProps {
  state: LoginStatusPayload;
  className?: string;
}

/** Inline stepper shown under an account row while one-click login runs. */
export function LoginProgress({ state, className }: LoginProgressProps) {
  const index = STEPS.findIndex((s) => s.step === state.step);
  const isError = state.kind === "error";
  const isDone = state.kind === "success";
  const progress = isDone ? 100 : isError ? 100 : Math.max(6, ((Math.max(0, index) + 1) / STEPS.length) * 100);
  const label = isError ? state.message ?? "Connection failed" : isDone ? state.message ?? "Signed in — check the client" : STEPS[index]?.label ?? state.message ?? "Working…";
  // The "hands off" warning only applies while the credentials are being typed.
  const typing = !!STEPS[index]?.typing;

  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-lg border px-3 py-2 text-xs",
        isError ? "border-destructive/40 bg-destructive/10 text-destructive" : isDone ? "border-win/40 bg-win/10 text-win" : "border-primary/30 bg-primary/10 text-foreground",
        className,
      )}
      role="status"
      aria-live="polite"
    >
      {isError ? <AlertCircle className="h-4 w-4 shrink-0" /> : isDone ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" />}
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate font-medium">{label}</span>
          {!isError && !isDone && (
            <span className="shrink-0 text-muted-foreground">
              Step {Math.max(1, index + 1)} of {STEPS.length}
            </span>
          )}
        </div>
        {!isError && !isDone && typing && (
          <p className="mt-0.5 truncate text-muted-foreground">Keep your hands off the keyboard and mouse until the client is signed in.</p>
        )}
        <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-foreground/10" aria-hidden>
          <div className={cn("h-full rounded-full transition-[width] duration-500", isError ? "bg-destructive" : isDone ? "bg-win" : "bg-primary")} style={{ width: `${progress}%` }} />
        </div>
      </div>
    </div>
  );
}
