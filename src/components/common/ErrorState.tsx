import { AlertTriangle, RefreshCw, Settings } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface ErrorStateProps {
  title: string;
  description?: string;
  onRetry?: () => void;
  retrying?: boolean;
  /** Show a link to Settings (API key problems) */
  settingsLink?: boolean;
  className?: string;
}

export function ErrorState({ title, description, onRetry, retrying, settingsLink, className }: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn("flex flex-col gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 sm:flex-row sm:items-center", className)}
    >
      <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground">{title}</p>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {settingsLink && (
          <Button asChild variant="outline" size="sm">
            <Link to="/settings#riot-api">
              <Settings className="h-4 w-4" />
              Open settings
            </Link>
          </Button>
        )}
        {onRetry && (
          <Button variant="secondary" size="sm" onClick={onRetry} disabled={retrying}>
            <RefreshCw className={cn("h-4 w-4", retrying && "animate-spin")} />
            Retry
          </Button>
        )}
      </div>
    </div>
  );
}
