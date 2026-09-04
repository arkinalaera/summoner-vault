import { memo, useMemo, type KeyboardEvent, type MouseEvent } from "react";
import type { Account } from "@/types/account";
import {
  AlertTriangle,
  ChevronDown,
  Copy,
  GripVertical,
  Hourglass,
  KeyRound,
  LogIn,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Trash2,
  UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { RankChip } from "@/components/account/RankChip";
import { TagBadge } from "@/components/account/TagBadge";
import { LoginProgress } from "@/components/account/LoginProgress";
import { Sparkline } from "@/components/stats/Sparkline";
// The bare `toast` function, not `useToast()`: subscribing to the toast store here would
// re-render every row of the vault each time any toast appears or is dismissed.
import { toast } from "@/hooks/use-toast";
import { tierToken } from "@/lib/rank";
import { lpDelta, snapshotLp } from "@/lib/rank-history";
import { accountDecay } from "@/lib/decay";
import { formatRelative, formatSigned } from "@/lib/format";
import { cn } from "@/lib/utils";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export interface AccountRowProps {
  account: Account;
  expanded: boolean;
  onToggle: (id: string) => void;
  isActive: boolean;
  syncing: boolean;
  loginState?: LoginStatusPayload;
  loginDisabledReason?: string;
  onEdit: (account: Account) => void;
  onDelete: (account: Account) => void;
  onLogin: (account: Account) => void;
  onSync: (id: string) => void;
  /** Re-reads decay from the League client; only offered for the signed-in account. */
  onRefreshDecay?: () => void;
  refreshingDecay?: boolean;
  draggable?: boolean;
  onDragStart?: (account: Account) => void;
  onDragEnter?: (account: Account) => void;
  onDragEnd?: () => void;
  index?: number;
  children?: React.ReactNode;
}

function isInteractive(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && !!target.closest("button, a, input, textarea, select, [role='menu'], [role='menuitem'], [data-no-toggle]");
}

export const AccountRow = memo(function AccountRow({
  account,
  expanded,
  onToggle,
  isActive,
  syncing,
  loginState,
  loginDisabledReason,
  onEdit,
  onDelete,
  onLogin,
  onSync,
  onRefreshDecay,
  refreshingDecay = false,
  draggable = false,
  onDragStart,
  onDragEnter,
  onDragEnd,
  index = 0,
  children,
}: AccountRowProps) {
  const trend = useMemo(() => {
    const history = account.rankHistory ?? [];
    const values = history.slice(-24).map(snapshotLp).filter((v) => v >= 0);
    const delta = lpDelta(history, WEEK_MS);
    return { values, delta };
  }, [account.rankHistory]);

  const soloDecay = accountDecay(account, "solo");
  const flexDecay = accountDecay(account, "flex");

  const loginInProgress = !!loginState && loginState.kind !== "error" && loginState.kind !== "success";

  const copy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast({ title: `${label} copied`, description: label === "Password" ? "Paste it in the client, then clear your clipboard." : value });
    } catch {
      toast({ title: "Copy failed", description: `Could not copy the ${label.toLowerCase()}.`, variant: "destructive" });
    }
  };

  const handleRowClick = (event: MouseEvent<HTMLDivElement>) => {
    if (isInteractive(event.target)) return;
    onToggle(account.id);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onToggle(account.id);
    }
  };

  const spineStyle = { ["--spine" as string]: `var(--tier-${tierToken(account.rankTier)})` } as React.CSSProperties;
  const syncedLabel = account.lastSyncedAt ? `Synced ${formatRelative(account.lastSyncedAt)}` : "Never synced";

  return (
    <div
      className={cn(
        "row-enter group/row surface tier-spine overflow-hidden transition-shadow",
        expanded && "shadow-card-hover",
        isActive && "ring-1 ring-win/40",
      )}
      style={{ ...spineStyle, animationDelay: `${Math.min(index, 12) * 35}ms` }}
      draggable={draggable}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        onDragStart?.(account);
      }}
      onDragEnter={() => onDragEnter?.(account)}
      onDragEnd={() => onDragEnd?.()}
      onDragOver={(event) => event.preventDefault()}
    >
      <div
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        onClick={handleRowClick}
        onKeyDown={handleKeyDown}
        className={cn(
          "flex flex-wrap items-center gap-x-4 gap-y-3 py-3 pr-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:flex-nowrap",
          "cursor-pointer hover:bg-accent/40",
          draggable ? "pl-2" : "pl-4",
        )}
      >
        {draggable && (
          <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-muted-foreground/40 opacity-0 transition-opacity group-hover/row:opacity-100" aria-hidden />
        )}

        {/* Identity */}
        <div className="flex min-w-[180px] flex-1 basis-[240px] items-center gap-3">
          <div className="relative shrink-0">
            <div className="h-11 w-11 overflow-hidden rounded-full border border-border bg-elevated">
              {account.iconUrl ? (
                <img src={account.iconUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <UserRound className="h-5 w-5 text-muted-foreground" />
                </div>
              )}
            </div>
            {account.summonerLevel ? (
              <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full border border-border bg-card px-1.5 text-[10px] font-semibold leading-4 text-muted-foreground tnum">
                {account.summonerLevel}
              </span>
            ) : null}
            {isActive && (
              <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-card bg-win animate-pulse-dot" title="Signed in to the League client" />
            )}
          </div>
          <div className="min-w-0 leading-tight">
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-[15px] font-semibold text-foreground">{account.summonerName}</span>
              {isActive && <span className="shrink-0 rounded bg-win/15 px-1.5 text-[10px] font-semibold uppercase tracking-wide text-win">Active</span>}
              {account.lastSyncError && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-flex shrink-0 items-center text-warning" aria-label="Sync failed">
                      <AlertTriangle className="h-3.5 w-3.5" />
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="max-w-xs">
                    {account.lastSyncError}
                  </TooltipContent>
                </Tooltip>
              )}
            </div>
            <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
              {account.accountName && <span className="truncate font-medium text-foreground/80">{account.accountName}</span>}
              <span>{account.region}</span>
              <span className="text-muted-foreground/60">·</span>
              <span className={cn("whitespace-nowrap", syncing && "text-primary")}>{syncing ? "Syncing…" : syncedLabel}</span>
            </div>
            {(account.tags?.length ?? 0) > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {account.tags!.map((tag) => (
                  <TagBadge key={tag} tag={tag} />
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Ranks */}
        <RankChip
          queue="Solo"
          tier={account.rankTier}
          division={account.rankDivision}
          lp={account.leaguePoints}
          wins={account.wins}
          losses={account.losses}
          hotStreak={account.hotStreak}
          decay={soloDecay}
          decayUpdatedAt={account.decayLastUpdated}
          className="min-w-[186px] shrink-0"
        />
        <RankChip
          queue="Flex"
          tier={account.flexRankTier}
          division={account.flexRankDivision}
          lp={account.flexLeaguePoints}
          wins={account.flexWins}
          losses={account.flexLosses}
          hotStreak={account.flexHotStreak}
          decay={flexDecay}
          decayUpdatedAt={account.decayLastUpdated}
          className="min-w-[186px] shrink-0"
        />

        {/* Trend — wide layouts only */}
        <div className="hidden w-[168px] shrink-0 items-center gap-2 xl:flex">
          <span className="text-primary">{trend.values.length >= 2 ? <Sparkline values={trend.values} width={64} height={22} title="LP trend" /> : <span className="block h-[22px] w-[64px] rounded bg-elevated/60" aria-hidden />}</span>
          <div className="min-w-0 leading-tight">
            <span className="eyebrow">7 days</span>
            {trend.delta ? (
              <>
                <div className={cn("text-sm font-semibold tnum", trend.delta.delta > 0 ? "text-win" : trend.delta.delta < 0 ? "text-loss" : "text-muted-foreground")}>
                  {formatSigned(trend.delta.delta)} LP
                </div>
                <div className="truncate text-[11px] text-muted-foreground">
                  {trend.delta.games} game{trend.delta.games === 1 ? "" : "s"}
                  {!trend.delta.coversWindow && " · since tracking"}
                </div>
              </>
            ) : (
              <div className="text-xs text-muted-foreground">{trend.values.length > 0 ? "Tracking…" : "No history yet"}</div>
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="ml-auto flex shrink-0 items-center gap-1.5" data-no-toggle>
          <Tooltip>
            <TooltipTrigger asChild>
              <span>
                <Button
                  size="sm"
                  data-onboarding="connect"
                  className="w-[112px]"
                  onClick={() => onLogin(account)}
                  disabled={!!loginDisabledReason || loginInProgress || isActive}
                >
                  <LogIn className="h-4 w-4" />
                  {isActive ? "Signed in" : loginInProgress ? "Connecting…" : "Connect"}
                </Button>
              </span>
            </TooltipTrigger>
            {(loginDisabledReason || isActive) && <TooltipContent side="top">{isActive ? "This account is already signed in" : loginDisabledReason}</TooltipContent>}
          </Tooltip>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground" aria-label={`More actions for ${account.summonerName}`}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuLabel className="truncate text-xs text-muted-foreground">{account.summonerName}</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => onSync(account.id)} disabled={syncing}>
                <RefreshCw className={cn("h-4 w-4", syncing && "animate-spin")} />
                Sync from Riot
              </DropdownMenuItem>
              {onRefreshDecay && isActive && (
                <DropdownMenuItem onClick={onRefreshDecay} disabled={refreshingDecay}>
                  <Hourglass className={cn("h-4 w-4", refreshingDecay && "animate-spin")} />
                  Refresh decay
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => copy("Riot ID", account.summonerName)}>
                <Copy className="h-4 w-4" />
                Copy Riot ID
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => copy("Login", account.login)} disabled={!account.login}>
                <UserRound className="h-4 w-4" />
                Copy login
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => copy("Password", account.password)} disabled={!account.password}>
                <KeyRound className="h-4 w-4" />
                Copy password
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => onEdit(account)}>
                <Pencil className="h-4 w-4" />
                Edit account
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onDelete(account)} className="text-destructive focus:text-destructive">
                <Trash2 className="h-4 w-4" />
                Remove
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform duration-200", expanded && "rotate-180")} aria-hidden />
        </div>
      </div>

      {loginState && (
        <div className="px-3 pb-3" data-no-toggle>
          <LoginProgress state={loginState} />
        </div>
      )}

      {expanded && <div className="border-t border-border">{children}</div>}
    </div>
  );
});
