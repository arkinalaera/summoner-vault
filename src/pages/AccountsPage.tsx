import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import type { Account } from "@/types/account";
import { ArrowUpDown, FolderOpen, Hourglass, KeyRound, Plus, RefreshCw, Search, Trophy, Vault, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PageHeader } from "@/components/common/PageHeader";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { OnboardingGuide } from "@/components/common/OnboardingGuide";
import { StatTile } from "@/components/stats/StatTile";
import { AccountRow } from "@/components/account/AccountRow";
import { AccountDetails } from "@/components/account/AccountDetails";
import { AccountDialog, type AccountPrefill } from "@/components/account/AccountDialog";
import { useAccounts } from "@/state/accounts-context";
import { useClient } from "@/state/client-context";
import { useLcu } from "@/state/lcu-context";
import { canUseLcuFor, findVaultAccount } from "@/lib/lcu";
import { getProfileIconUrl } from "@/lib/ddragon";
import { useLocalStorage } from "@/hooks/use-local-storage";
import { MOD_LABEL, useKeyboardShortcuts } from "@/hooks/use-keyboard-shortcuts";
import { useToast } from "@/hooks/use-toast";
import { EMPTY_FILTERS, SORT_OPTIONS, collectTags, filterAccounts, hasActiveFilters, sortAccounts, type AccountFilters, type SortKey } from "@/lib/account-sort";
import { vaultOverview } from "@/lib/overview";
import { vaultToday } from "@/lib/progress";
import { formatRank, tierToken } from "@/lib/rank";
import { formatPercent, formatSigned, pluralize } from "@/lib/format";
import { describeRiotError, reloadApiKey, RiotApiError, validateApiKey } from "@/lib/riot-api";
import { RANK_TIERS, REGIONS } from "@/constants/game";
import { cn } from "@/lib/utils";

const ONBOARDING_KEY = "onboarding-completed";

const tierText: Record<string, string> = {
  unranked: "text-muted-foreground",
  iron: "text-tier-iron",
  bronze: "text-tier-bronze",
  silver: "text-tier-silver",
  gold: "text-tier-gold",
  platinum: "text-tier-platinum",
  emerald: "text-tier-emerald",
  diamond: "text-tier-diamond",
  master: "text-tier-master",
  grandmaster: "text-tier-grandmaster",
  challenger: "text-tier-challenger",
};

export default function AccountsPage() {
  const {
    accounts,
    loaded,
    syncingIds,
    isSyncingAll,
    syncProgress,
    loginStatuses,
    statsById,
    addAccount,
    updateAccount,
    deleteAccount,
    reorderAccounts,
    syncAccount,
    syncAll,
    loadStats,
    loginAccount,
    refreshConnectedDecay,
    refreshingDecay,
  } = useAccounts();
  const client = useClient();
  const lcu = useLcu();
  const { toast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();

  const [filters, setFilters] = useState<AccountFilters>(EMPTY_FILTERS);
  const [sort, setSort] = useLocalStorage<SortKey>("sv_sort", "custom");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Account | undefined>();
  const [prefill, setPrefill] = useState<AccountPrefill | undefined>();
  const [toDelete, setToDelete] = useState<Account | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  // Session-scoped: the key prompt comes back on the next launch until a key exists.
  const [welcomeDismissed, setWelcomeDismissed] = useState(false);
  const [welcomeKey, setWelcomeKey] = useState("");
  const [savingKey, setSavingKey] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  // ---- derived -----------------------------------------------------------
  const tags = useMemo(() => collectTags(accounts), [accounts]);
  const visible = useMemo(() => sortAccounts(filterAccounts(accounts, filters), sort), [accounts, filters, sort]);
  const overview = useMemo(() => vaultOverview(accounts), [accounts]);
  const today = useMemo(() => vaultToday(accounts), [accounts]);
  const filtersActive = hasActiveFilters(filters);
  const canDrag = sort === "custom" && !filtersActive;
  // Only a stored key can be "rejected" — with no key at all the banner above says so instead.
  const apiKeyProblem = client.hasApiKey !== false && accounts.some((a) => /API key/i.test(a.lastSyncError ?? ""));
  const attention = overview.decayAlerts.length + overview.syncErrors;

  const loginDisabledReason = !client.isDesktop
    ? "One-click login only works in the desktop app"
    : !client.leaguePathLoaded
      ? "Loading settings…"
      : !client.leaguePath
        ? "Set the Riot client path in Settings first"
        : undefined;

  // The signed-in account, matched the same way everywhere (the client's PUUID is not the Riot API's)
  const activeAccountId = useMemo(() => {
    const s = client.status;
    if (!s.loggedIn) return null;
    const name = s.gameName ? `${s.gameName}#${s.tagLine ?? ""}` : s.summonerName;
    return findVaultAccount(accounts, { puuid: s.puuid, name })?.id ?? null;
  }, [accounts, client.status]);
  const isActiveAccount = useCallback((account: Account) => account.id === activeAccountId, [activeAccountId]);

  // ---- first launch flows -------------------------------------------------
  useEffect(() => {
    if (client.hasApiKey === false && !welcomeDismissed) {
      setWelcomeOpen(true);
    }
  }, [client.hasApiKey, welcomeDismissed]);

  useEffect(() => {
    if (!loaded || welcomeOpen || client.hasApiKey === null) return;
    const needsWelcome = client.hasApiKey === false && !welcomeDismissed;
    if (!needsWelcome && !localStorage.getItem(ONBOARDING_KEY)) {
      // The tour runs once, after the welcome step (or right away when a key already exists)
      setShowOnboarding(true);
    }
  }, [loaded, welcomeOpen, welcomeDismissed, client.hasApiKey]);

  // Expand an account requested by another page (Insights ladder)
  useEffect(() => {
    const id = (location.state as { expand?: string } | null)?.expand;
    if (!id || !loaded) return;
    setExpanded(new Set([id]));
    void loadStats(id);
    requestAnimationFrame(() => document.getElementById(`account-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, [location.state, loaded, loadStats]);

  // "Add to vault" from the sidebar: open the dialog pre-filled with the signed-in account
  useEffect(() => {
    const state = location.state as { addFromClient?: boolean } | null;
    if (!state?.addFromClient) return;
    const summoner = lcu.status.summoner;
    setEditing(undefined);
    setPrefill(
      summoner
        ? { summonerName: summoner.riotId, region: lcu.status.region ?? undefined, puuid: summoner.puuid, iconUrl: getProfileIconUrl(summoner.profileIconId), level: summoner.summonerLevel }
        : undefined,
    );
    setDialogOpen(true);
    navigate(location.pathname, { replace: true, state: null });
  }, [location.state, location.pathname, navigate, lcu.status.summoner, lcu.status.region]);

  // ---- handlers ----------------------------------------------------------
  const toggleExpanded = useCallback(
    (id: string) => {
      setExpanded((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else {
          next.add(id);
          void loadStats(id);
        }
        return next;
      });
    },
    [loadStats],
  );

  const openAdd = useCallback(() => {
    setEditing(undefined);
    setPrefill(undefined);
    setDialogOpen(true);
  }, []);

  const openEdit = useCallback((account: Account) => {
    setEditing(account);
    setDialogOpen(true);
  }, []);

  const handleSave = useCallback(
    async (account: Account) => {
      if (editing) await updateAccount(account);
      else await addAccount(account);
      setEditing(undefined);
    },
    [addAccount, editing, updateAccount],
  );

  const confirmDelete = useCallback(async () => {
    if (!toDelete) return;
    await deleteAccount(toDelete.id);
    setToDelete(null);
  }, [deleteAccount, toDelete]);

  const handleSync = useCallback((id: string) => void syncAccount(id, { force: true }), [syncAccount]);
  const handleLogin = useCallback((account: Account) => void loginAccount(account), [loginAccount]);
  // Stable, so the memoised rows are not all re-rendered whenever this page re-renders.
  const handleRefreshDecay = useCallback(() => void refreshConnectedDecay(), [refreshConnectedDecay]);
  const handleDeleteRequest = useCallback((account: Account) => setToDelete(account), []);
  const handleDragStart = useCallback((account: Account) => setDraggingId(account.id), []);
  const handleDragEnter = useCallback(
    (account: Account) => {
      if (draggingId) reorderAccounts(draggingId, account.id);
    },
    [draggingId, reorderAccounts],
  );
  const handleDragEnd = useCallback(() => setDraggingId(null), []);

  const saveNotes = useCallback(
    async (account: Account, notes: string, tagList: string[]) => {
      await updateAccount({ ...account, notes: notes || undefined, tags: tagList, updatedAt: new Date().toISOString() }, { silent: true });
    },
    [updateAccount],
  );

  const shortcuts = useMemo(
    () => [
      { combo: "mod+k", handler: () => searchRef.current?.focus() },
      { combo: "mod+n", handler: openAdd },
      { combo: "mod+r", handler: () => void syncAll({ force: true }) },
    ],
    [openAdd, syncAll],
  );
  useKeyboardShortcuts(shortcuts);

  const dismissWelcome = () => {
    setWelcomeDismissed(true);
    setWelcomeOpen(false);
    if (!localStorage.getItem(ONBOARDING_KEY)) setShowOnboarding(true);
  };

  const saveWelcomeKey = async () => {
    const api = window.api;
    if (!api?.setRiotApiKey) return;
    const next = welcomeKey.trim();
    setSavingKey(true);
    try {
      // Refuse a key Riot does not accept, so the player fixes it now and not at the first sync.
      await validateApiKey(next);
      await api.setRiotApiKey(next);
      await reloadApiKey();
      await client.refreshApiKeyPresence();
      toast({ title: "API key saved", description: "Riot accepted it — your key is now used for every request." });
      dismissWelcome();
      void syncAll({ force: true });
    } catch (error) {
      const problem =
        error instanceof RiotApiError
          ? describeRiotError(error)
          : { title: "API key not saved", description: error instanceof Error ? error.message : "Unknown error." };
      toast({ title: problem.title, description: problem.description, variant: "destructive" });
    } finally {
      setSavingKey(false);
    }
  };

  const completeOnboarding = useCallback(() => {
    localStorage.setItem(ONBOARDING_KEY, "true");
    setShowOnboarding(false);
  }, []);

  // ---- render ------------------------------------------------------------
  const top = overview.topAccount;
  const worstDecay = overview.decayAlerts[0];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Accounts"
        description={
          loaded ? (
            <>
              {pluralize(accounts.length, "account")}
              {attention > 0 && (
                <>
                  {" "}
                  · <span className="text-warning">{attention} need{attention === 1 ? "s" : ""} attention</span>
                </>
              )}
              {isSyncingAll && syncProgress && (
                <>
                  {" "}
                  · <span className="text-primary">Syncing {syncProgress.done}/{syncProgress.total}</span>
                </>
              )}
            </>
          ) : (
            "Opening your vault…"
          )
        }
        actions={
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="outline" data-onboarding="sync-all" onClick={() => void syncAll({ force: true })} disabled={isSyncingAll || accounts.length === 0}>
                  <RefreshCw className={cn("h-4 w-4", isSyncingAll && "animate-spin")} />
                  Sync all
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                Refresh every account from the Riot API <kbd className="kbd ml-1">{MOD_LABEL} R</kbd>
              </TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button data-onboarding="add-account" onClick={openAdd}>
                  <Plus className="h-4 w-4" />
                  Add account
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                <kbd className="kbd">{MOD_LABEL} N</kbd>
              </TooltipContent>
            </Tooltip>
          </>
        }
      />

      {/* Setup nudges */}
      {client.isDesktop && client.leaguePathLoaded && !client.leaguePath && accounts.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-primary/30 bg-primary/10 px-4 py-3 text-sm">
          <FolderOpen className="h-4 w-4 shrink-0 text-primary" />
          <span className="flex-1">One-click login needs the path to RiotClientServices.exe.</span>
          <Button asChild size="sm" variant="secondary">
            <Link to="/settings#client">Set the client path</Link>
          </Button>
        </div>
      )}
      {client.hasApiKey === false && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <KeyRound className="h-4 w-4 shrink-0 text-warning" />
          <span className="flex-1">Summoner Vault ships no Riot API key — add yours to sync ranks and match history.</span>
          <Button size="sm" variant="secondary" onClick={() => setWelcomeOpen(true)}>
            Add my key
          </Button>
        </div>
      )}
      {apiKeyProblem && (
        <ErrorState title="Riot API key rejected" description="Syncs are failing because the key expired or is invalid. Development keys expire every 24 hours." settingsLink onRetry={() => void syncAll({ force: true })} retrying={isSyncingAll} />
      )}

      {/* Overview strip */}
      {loaded && accounts.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <StatTile
            label="Top account"
            icon={Trophy}
            tone="brass"
            value={top ? <span className={cn("text-xl", tierText[tierToken(top.rankTier)])}>{formatRank(top.rankTier, top.rankDivision, top.leaguePoints)}</span> : "—"}
            hint={top ? top.summonerName : "Sync to find out"}
          />
          <StatTile
            label="LP this week"
            value={overview.weeklyLp === null ? "—" : `${formatSigned(overview.weeklyLp)} LP`}
            tone={overview.weeklyLp === null ? "default" : overview.weeklyLp > 0 ? "win" : overview.weeklyLp < 0 ? "loss" : "default"}
            hint={overview.weeklyLp === null ? "Builds up as accounts sync" : `across ${pluralize(overview.weeklyLpAccounts, "tracked account")}${today.games > 0 ? ` · ${formatSigned(today.lp)} LP today` : ""}`}
          />
          <StatTile label="Solo winrate" value={formatPercent(overview.avgWinrate)} hint={`${pluralize(overview.rankedGames, "ranked game")} this season`} />
          <StatTile
            label="Decay watch"
            icon={Hourglass}
            value={overview.decayAlerts.length === 0 ? "Clear" : `${overview.decayAlerts.length}`}
            tone={!worstDecay ? "win" : worstDecay.days <= 3 ? "loss" : "warning"}
            hint={worstDecay ? `${worstDecay.account.summonerName} · ${worstDecay.days} day${worstDecay.days === 1 ? "" : "s"} left` : "No account decays within 7 days"}
          />
        </div>
      )}

      {/* Toolbar */}
      {loaded && accounts.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchRef}
              value={filters.query}
              onChange={(e) => setFilters((f) => ({ ...f, query: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setFilters((f) => ({ ...f, query: "" }));
                  e.currentTarget.blur();
                }
              }}
              placeholder="Search name, label, tag or note…"
              className="pl-9 pr-16"
              aria-label="Search accounts"
            />
            <kbd className="kbd pointer-events-none absolute right-2 top-1/2 -translate-y-1/2">{MOD_LABEL} K</kbd>
          </div>
          <Select value={filters.tier} onValueChange={(v) => setFilters((f) => ({ ...f, tier: v }))}>
            <SelectTrigger className="w-[150px]" aria-label="Filter by tier">
              <SelectValue placeholder="Tier" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All tiers</SelectItem>
              {RANK_TIERS.map((t) => (
                <SelectItem key={t} value={t}>
                  {t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={filters.region} onValueChange={(v) => setFilters((f) => ({ ...f, region: v }))}>
            <SelectTrigger className="w-[130px]" aria-label="Filter by region">
              <SelectValue placeholder="Region" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All regions</SelectItem>
              {REGIONS.map((r) => (
                <SelectItem key={r} value={r}>
                  {r}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {tags.length > 0 && (
            <Select value={filters.tag} onValueChange={(v) => setFilters((f) => ({ ...f, tag: v }))}>
              <SelectTrigger className="w-[140px]" aria-label="Filter by tag">
                <SelectValue placeholder="Tag" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All tags</SelectItem>
                {tags.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Select value={sort} onValueChange={(v) => setSort(v as SortKey)}>
            <SelectTrigger className="w-[190px]" aria-label="Sort accounts">
              <ArrowUpDown className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SORT_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {filtersActive && (
            <Button variant="ghost" size="sm" onClick={() => setFilters(EMPTY_FILTERS)}>
              <X className="h-4 w-4" />
              Clear
            </Button>
          )}
        </div>
      )}

      {/* List */}
      {!loaded ? (
        <div className="space-y-2" aria-busy>
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-[84px] rounded-xl" />
          ))}
        </div>
      ) : accounts.length === 0 ? (
        <div className="surface">
          <EmptyState
            icon={Vault}
            title="Your vault is empty"
            description="Add a League of Legends account to track its rank, LP history and decay, and sign in with one click."
            action={
              <Button onClick={openAdd} data-onboarding="add-account-empty">
                <Plus className="h-4 w-4" />
                Add your first account
              </Button>
            }
          />
        </div>
      ) : visible.length === 0 ? (
        <div className="surface">
          <EmptyState
            icon={Search}
            title="No account matches"
            description="Try another search or clear the filters."
            action={
              <Button variant="outline" onClick={() => setFilters(EMPTY_FILTERS)}>
                Clear filters
              </Button>
            }
            compact
          />
        </div>
      ) : (
        <div className="space-y-2">
          {visible.map((account, index) => {
            const isExpanded = expanded.has(account.id);
            return (
              <div key={account.id} id={`account-${account.id}`} className={cn(draggingId === account.id && "opacity-50")}>
                <AccountRow
                  account={account}
                  index={index}
                  expanded={isExpanded}
                  onToggle={toggleExpanded}
                  isActive={isActiveAccount(account)}
                  syncing={syncingIds.has(account.id)}
                  loginState={loginStatuses[account.id]}
                  loginDisabledReason={loginDisabledReason}
                  onEdit={openEdit}
                  onDelete={handleDeleteRequest}
                  onLogin={handleLogin}
                  onSync={handleSync}
                  onRefreshDecay={handleRefreshDecay}
                  refreshingDecay={refreshingDecay}
                  draggable={canDrag}
                  onDragStart={handleDragStart}
                  onDragEnter={handleDragEnter}
                  onDragEnd={handleDragEnd}
                >
                  {isExpanded && (
                    <AccountDetails
                      account={account}
                      state={statsById[account.id] ?? { status: "idle" }}
                      onRefresh={() => void loadStats(account.id, { force: true })}
                      onLoadFromClient={lcu.isConnected && lcu.status.loggedIn && canUseLcuFor(account, lcu.status.region) ? () => void loadStats(account.id, { force: true, source: "lcu" }) : undefined}
                      onSaveNotes={(notes, tagList) => saveNotes(account, notes, tagList)}
                    />
                  )}
                </AccountRow>
              </div>
            );
          })}
          {canDrag && visible.length > 1 && <p className="px-1 text-xs text-muted-foreground">Drag rows to reorder. Sorting by anything else keeps this custom order for later.</p>}
        </div>
      )}

      {/* Dialogs */}
      <AccountDialog open={dialogOpen} onOpenChange={setDialogOpen} account={editing} onSave={handleSave} existingTags={tags} prefill={prefill} />

      <AlertDialog open={!!toDelete} onOpenChange={(open) => !open && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {toDelete?.summonerName}?</AlertDialogTitle>
            <AlertDialogDescription>
              The stored credentials, notes and rank history for this account are deleted from this computer. The Riot account itself is not affected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Remove account
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={welcomeOpen} onOpenChange={(open) => !open && dismissWelcome()}>
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle className="font-display">Welcome to Summoner Vault</DialogTitle>
            <DialogDescription>
              Ranks and match history come from the Riot Games API, and Summoner Vault ships no key of its own — a shared one would be rate limited across every player and expire daily. Add yours to sync accounts; one-click login and the League client features work without it.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
              <li>
                Sign in at{" "}
                <a href="https://developer.riotgames.com/" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                  developer.riotgames.com
                </a>
              </li>
              <li>Copy the development key (renewed every 24 h) or register a personal product for a permanent one</li>
              <li>Paste it below — you can change it any time in Settings</li>
            </ol>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="password"
                value={welcomeKey}
                onChange={(e) => setWelcomeKey(e.target.value)}
                placeholder="RGAPI-xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                className="pl-9 font-mono text-sm"
                disabled={savingKey}
                autoFocus
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="ghost" onClick={dismissWelcome} disabled={savingKey}>
              Later
            </Button>
            <Button onClick={saveWelcomeKey} disabled={savingKey || welcomeKey.trim().length < 10}>
              {savingKey ? "Checking…" : "Save key"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {showOnboarding && !welcomeOpen && <OnboardingGuide onComplete={completeOnboarding} />}
    </div>
  );
}
