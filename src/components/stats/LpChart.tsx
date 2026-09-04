import { useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { LineChart as LineChartIcon, Table2 } from "lucide-react";
import type { RankSnapshot } from "@/types/account";
import type { Milestone, MilestoneKind } from "@/lib/progress";
import { describeLpValue, formatRank } from "@/lib/rank";
import { peakSnapshot, snapshotLp } from "@/lib/rank-history";
import { EmptyState } from "@/components/common/EmptyState";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

interface LpChartProps {
  history: RankSnapshot[];
  queue: "Solo" | "Flex";
  /** Promotions, demotions and decay to mark on the curve */
  markers?: Milestone[];
}

const MARKER_FILL: Record<MilestoneKind, string> = {
  promoted: "hsl(var(--brass))",
  demoted: "hsl(var(--loss))",
  decay: "hsl(var(--warning))",
};

interface Point {
  t: number;
  lp: number;
  snapshot: RankSnapshot;
}

function formatDay(ms: number): string {
  return new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function LpTooltip({ active, payload }: any) {
  if (!active || !payload?.length) return null;
  const point: Point = payload[0].payload;
  const s = point.snapshot;
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-card">
      <div className="text-muted-foreground">{new Date(point.t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</div>
      <div className="mt-0.5 font-semibold text-foreground">{formatRank(s.tier, s.division, s.lp)}</div>
      <div className="text-muted-foreground tnum">
        {s.wins}W {s.losses}L
      </div>
    </div>
  );
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Rank progression over time on the absolute LP scale. Single series, emphasis form. */
export function LpChart({ history, queue, markers = [] }: LpChartProps) {
  const [showTable, setShowTable] = useState(false);

  const marks = useMemo(
    () =>
      markers
        .map((m) => ({ key: `${m.kind}-${m.t}`, t: new Date(m.t).getTime(), lp: snapshotLp(m.to), kind: m.kind }))
        .filter((m) => m.lp >= 0 && !Number.isNaN(m.t)),
    [markers],
  );

  const data = useMemo<Point[]>(
    () =>
      history
        .map((s) => ({ t: new Date(s.t).getTime(), lp: snapshotLp(s), snapshot: s }))
        .filter((p) => p.lp >= 0 && !Number.isNaN(p.t)),
    [history],
  );

  const { lo, hi, ticks } = useMemo(() => {
    if (data.length === 0) return { lo: 0, hi: 100, ticks: [0, 100] };
    const min = Math.min(...data.map((d) => d.lp));
    const max = Math.max(...data.map((d) => d.lp));
    const lo = Math.max(0, Math.floor((min - 15) / 100) * 100);
    const hi = Math.ceil((max + 15) / 100) * 100;
    const range = Math.max(100, hi - lo);
    const step = range <= 400 ? 100 : range <= 800 ? 200 : 400;
    const ticks: number[] = [];
    for (let v = lo; v <= hi; v += step) ticks.push(v);
    return { lo, hi, ticks };
  }, [data]);

  if (data.length < 2) {
    return (
      <EmptyState
        compact
        icon={LineChartIcon}
        title="Not enough history yet"
        description={`Every sync records the ${queue.toLowerCase()} rank. Play a few games and sync again to see the curve.`}
      />
    );
  }

  const peak = peakSnapshot(history);
  const first = data[0].snapshot;
  const last = data[data.length - 1].snapshot;
  const net = snapshotLp(last) - snapshotLp(first);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {data.length} snapshots since {formatDay(data[0].t)} ·{" "}
          <span className={net > 0 ? "text-win" : net < 0 ? "text-loss" : ""}>
            {net > 0 ? "+" : ""}
            {net} LP overall
          </span>
          {peak && (
            <>
              {" "}
              · Peak <span className="text-brass">{formatRank(peak.tier, peak.division, peak.lp)}</span> on {formatDay(new Date(peak.t).getTime())}
            </>
          )}
        </span>
        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setShowTable((v) => !v)}>
          <Table2 className="h-3.5 w-3.5" />
          {showTable ? "Show chart" : "Show as table"}
        </Button>
      </div>

      {showTable ? (
        <div className="max-h-72 overflow-auto rounded-lg border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Rank</TableHead>
                <TableHead className="text-right">Record</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...data].reverse().map((p) => (
                <TableRow key={p.t}>
                  <TableCell className="text-muted-foreground tnum">{new Date(p.t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</TableCell>
                  <TableCell className="font-medium">{formatRank(p.snapshot.tier, p.snapshot.division, p.snapshot.lp)}</TableCell>
                  <TableCell className="text-right text-muted-foreground tnum">
                    {p.snapshot.wins}W {p.snapshot.losses}L
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <div className="h-[240px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="lp-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.28} />
                  <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="hsl(var(--chart-grid))" />
              <XAxis
                dataKey="t"
                type="number"
                domain={["dataMin", "dataMax"]}
                scale="time"
                tickFormatter={formatDay}
                tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }}
                axisLine={{ stroke: "hsl(var(--chart-axis))" }}
                tickLine={false}
                minTickGap={48}
              />
              <YAxis
                domain={[lo, hi]}
                ticks={ticks}
                tickFormatter={describeLpValue}
                width={96}
                tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip content={<LpTooltip />} cursor={{ stroke: "hsl(var(--chart-axis))", strokeWidth: 1 }} />
              <Area
                type="monotone"
                dataKey="lp"
                stroke="hsl(var(--primary))"
                strokeWidth={2}
                fill="url(#lp-fill)"
                dot={false}
                activeDot={{ r: 4, strokeWidth: 0, fill: "hsl(var(--primary))" }}
                isAnimationActive={false}
              />
              {marks.map((m) => (
                <ReferenceDot key={m.key} x={m.t} y={m.lp} r={4.5} fill={MARKER_FILL[m.kind]} stroke="hsl(var(--background))" strokeWidth={1.5} isFront />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
