import { cn } from "@/lib/utils";

interface FormDotsProps {
  /** results newest first (as returned by recentForm) */
  results: boolean[];
  size?: "sm" | "md";
  className?: string;
}

/** Recent form, oldest on the left → newest on the right, letters so color is never alone. */
export function FormDots({ results, size = "md", className }: FormDotsProps) {
  const ordered = [...results].reverse();
  if (ordered.length === 0) return <span className="text-xs text-muted-foreground">No recent games</span>;
  return (
    <div className={cn("flex items-center gap-1", className)} aria-label={`Recent form: ${ordered.map((w) => (w ? "win" : "loss")).join(", ")}`}>
      {ordered.map((win, i) => (
        <span
          key={i}
          className={cn(
            "flex items-center justify-center rounded-sm font-semibold leading-none",
            size === "md" ? "h-5 w-5 text-[10px]" : "h-4 w-4 text-[9px]",
            win ? "bg-win/20 text-win" : "bg-loss/20 text-loss",
            i === ordered.length - 1 && "ring-1 ring-inset ring-foreground/30",
          )}
          title={win ? "Win" : "Loss"}
        >
          {win ? "W" : "L"}
        </span>
      ))}
    </div>
  );
}
