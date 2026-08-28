import type { RecordEntry } from "@/lib/stats";
import { ChampionIcon } from "@/components/common/ChampionIcon";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";

interface RecordsGridProps {
  records: RecordEntry[];
  /** Optional label shown under each record (e.g. the account name on the Insights page) */
  subtitle?: (record: RecordEntry) => string | undefined;
  className?: string;
}

export function RecordsGrid({ records, subtitle, className }: RecordsGridProps) {
  if (records.length === 0) return null;
  return (
    <div className={cn("grid gap-2 sm:grid-cols-2 xl:grid-cols-3", className)}>
      {records.map((r) => (
        <div key={r.label} className="flex items-center gap-3 rounded-lg border border-border/60 bg-background/40 px-3 py-2">
          <ChampionIcon championKey={r.match.championKey} name={r.match.champion} size={34} />
          <div className="min-w-0 leading-tight">
            <div className="eyebrow truncate">{r.label}</div>
            <div className="font-display text-base font-semibold text-brass">{r.value}</div>
            <div className="truncate text-[11px] text-muted-foreground">
              {subtitle?.(r) ?? `${r.match.champion} · ${r.match.win ? "win" : "loss"} · ${formatRelative(r.match.endedAt || r.match.createdAt)}`}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
