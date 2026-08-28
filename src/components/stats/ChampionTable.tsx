import type { ChampionStats } from "@/lib/stats";
import { ChampionIcon } from "@/components/common/ChampionIcon";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatCompact, formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";

interface ChampionTableProps {
  rows: ChampionStats[];
  limit?: number;
}

export function ChampionTable({ rows, limit = 12 }: ChampionTableProps) {
  const visible = rows.slice(0, limit);
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-[220px]">Champion</TableHead>
            <TableHead className="text-right">Games</TableHead>
            <TableHead className="w-[180px]">Winrate</TableHead>
            <TableHead className="text-right">KDA</TableHead>
            <TableHead className="text-right">CS/min</TableHead>
            <TableHead className="text-right">Damage</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {visible.map((row) => (
            <TableRow key={row.championId}>
              <TableCell>
                <div className="flex items-center gap-2.5">
                  <ChampionIcon championKey={row.championKey} name={row.champion} size={30} />
                  <span className="truncate font-medium">{row.champion}</span>
                </div>
              </TableCell>
              <TableCell className="text-right tnum">{row.games}</TableCell>
              <TableCell>
                <div className="flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-elevated" aria-hidden>
                    <div className={cn("h-full rounded-full", row.winrate >= 50 ? "bg-win" : "bg-loss")} style={{ width: `${row.winrate}%` }} />
                  </div>
                  <span className={cn("w-14 text-right text-xs font-medium tnum", row.winrate >= 60 ? "text-win" : row.winrate < 45 ? "text-loss" : "text-foreground")}>
                    {formatPercent(row.winrate)}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-muted-foreground tnum">
                  {row.wins}W {row.losses}L
                </div>
              </TableCell>
              <TableCell className="text-right">
                <div className={cn("font-medium tnum", row.kda >= 4 ? "text-brass" : "")}>{row.kda >= 100 ? "Perfect" : row.kda.toFixed(2)}</div>
                <div className="text-[11px] text-muted-foreground tnum">
                  {row.avgKills.toFixed(1)} / {row.avgDeaths.toFixed(1)} / {row.avgAssists.toFixed(1)}
                </div>
              </TableCell>
              <TableCell className="text-right tnum">{row.avgCsPerMin.toFixed(1)}</TableCell>
              <TableCell className="text-right tnum">{formatCompact(row.avgDamage)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {rows.length > limit && <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">{rows.length - limit} more champions with fewer games.</p>}
    </div>
  );
}
