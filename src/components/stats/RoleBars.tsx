import type { RoleStats } from "@/lib/stats";
import { ROLE_LABEL } from "@/lib/stats";
import { formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";

interface RoleBarsProps {
  roles: RoleStats[];
}

/** Share of games per role (single hue) with the winrate as text — never color alone. */
export function RoleBars({ roles }: RoleBarsProps) {
  if (roles.length === 0) return <p className="text-sm text-muted-foreground">No Summoner's Rift games in this range.</p>;
  const max = Math.max(...roles.map((r) => r.games));
  return (
    <ul className="space-y-2">
      {roles.map((r) => (
        <li key={r.role} className="grid grid-cols-[64px_1fr_auto] items-center gap-3 text-sm">
          <span className="font-medium">{ROLE_LABEL[r.role]}</span>
          <div className="h-2 overflow-hidden rounded-full bg-elevated" aria-hidden>
            <div className="h-full rounded-full bg-primary" style={{ width: `${(r.games / max) * 100}%` }} />
          </div>
          <span className="text-xs text-muted-foreground tnum">
            {r.games} game{r.games === 1 ? "" : "s"} · <span className={cn(r.winrate >= 50 ? "text-win" : "text-loss")}>{formatPercent(r.winrate)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
