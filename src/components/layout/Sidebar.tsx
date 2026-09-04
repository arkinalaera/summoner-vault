import { Link, NavLink, useNavigate } from "react-router-dom";
import { useEffect } from "react";
import { BarChart3, Check, Download, Hourglass, LogOut, MonitorCog, PanelLeftClose, PanelLeftOpen, Plus, Power, Rocket, Settings, ShieldAlert, Square, Swords, Users, Vault, Zap } from "lucide-react";
import chestIcon from "/resources/chest.ico";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChampionSelect } from "@/components/common/ChampionSelect";
import { ClientActivity } from "@/components/client/ClientActivity";
import { AVAILABILITY_LABEL, useClient, type Availability } from "@/state/client-context";
import { POSITION_LABEL, PRIMARY_POSITIONS, SECONDARY_POSITIONS } from "@/lib/automation";
import { useLcu, useLcuActivity } from "@/state/lcu-context";
import { useAccounts } from "@/state/accounts-context";
import { getProfileIconUrl } from "@/lib/ddragon";
import { findVaultAccount, isActivePhase, phaseLabel } from "@/lib/lcu";
import { cn } from "@/lib/utils";

interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
}

const NAV = [
  { to: "/", label: "Accounts", icon: Vault, onboarding: "nav-accounts" },
  { to: "/insights", label: "Insights", icon: BarChart3, onboarding: "nav-insights" },
  { to: "/customs", label: "Customs", icon: Users, onboarding: "nav-customs" },
  { to: "/settings", label: "Settings", icon: Settings, onboarding: "settings" },
];

const AVAILABILITY_DOT: Record<Availability, string> = {
  chat: "bg-win",
  away: "bg-loss",
  offline: "bg-muted-foreground",
  mobile: "bg-info",
};

function SectionLabel({ children, collapsed }: { children: string; collapsed: boolean }) {
  if (collapsed) return <div className="mx-auto my-2 h-px w-8 bg-border" aria-hidden />;
  return <p className="eyebrow px-3 pb-1.5 pt-4">{children}</p>;
}

export function Sidebar({ collapsed, onToggle }: SidebarProps) {
  const client = useClient();
  const lcu = useLcu();
  const { activity } = useLcuActivity();
  const navigate = useNavigate();
  const { accounts, refreshConnectedDecay, refreshingDecay } = useAccounts();
  const { status } = lcu;
  const summoner = status.loggedIn ? status.summoner : null;

  const connectedAccount = summoner ? findVaultAccount(accounts, { puuid: summoner.puuid, name: summoner.riotId }) : undefined;
  const connectedName = summoner
    ? summoner.riotId || "Signed in"
    : status.restricted
      ? "Client unavailable here"
      : status.state === "connecting"
        ? "Connecting to the client…"
        : status.clientRunning
          ? "Client open, not signed in"
          : "Client closed";

  const detail = status.restricted
    ? "Riot does not allow client apps in this region"
    : summoner
      ? [connectedAccount ? connectedAccount.accountName || "In your vault" : "Not in your vault", status.region ?? undefined, isActivePhase(activity.phase) ? phaseLabel(activity.phase) : undefined].filter(Boolean).join(" · ")
      : status.patch && !status.patch.isUpToDate
        ? `Patching ${Math.round(status.patch.percentPatched)}%`
        : status.clientRunning
          ? "Waiting for sign-in"
          : "Start it from an account";

  const dotClass = status.restricted
    ? "bg-loss"
    : summoner
      ? "bg-win animate-pulse-dot"
      : status.state === "connecting" || status.clientRunning
        ? "bg-warning"
        : "bg-muted-foreground/50";

  const canAddFromClient = !!summoner && !connectedAccount && !status.restricted;

  const autopilot = client.autopilot;
  const selectedQueue = autopilot.queues.find((q) => q.queueId === autopilot.settings.queueId) ?? autopilot.queues[0];
  const canQueue = !!summoner && !status.restricted && lcu.isConnected;
  const { refreshAutopilotQueues } = client;
  // The client's own queue names and availability, once it is reachable
  useEffect(() => {
    if (lcu.isConnected && status.loggedIn) void refreshAutopilotQueues();
  }, [lcu.isConnected, status.loggedIn, refreshAutopilotQueues]);

  return (
    <aside
      className={cn(
        "flex h-full shrink-0 flex-col border-r border-border bg-card/80 transition-[width] duration-200 motion-reduce:transition-none",
        collapsed ? "w-rail" : "w-sidebar",
      )}
      aria-label="Primary"
    >
      {/* Wordmark */}
      <div className={cn("flex h-16 items-center gap-3 border-b border-border", collapsed ? "justify-center px-2" : "px-4")}>
        <img src={chestIcon} alt="" className="h-9 w-9" />
        {!collapsed && (
          <div className="min-w-0 leading-tight">
            <div className="font-display text-[15px] font-semibold tracking-tight">Summoner Vault</div>
            <div className="text-[11px] text-muted-foreground">{accounts.length} account{accounts.length === 1 ? "" : "s"}</div>
          </div>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden px-2 pb-2">
        {/* Navigation */}
        <nav className="flex flex-col gap-0.5 pt-3" aria-label="Pages">
          {NAV.map(({ to, label, icon: Icon, onboarding }) => (
            <Tooltip key={to}>
              <TooltipTrigger asChild>
                <NavLink
                  to={to}
                  end={to === "/"}
                  data-onboarding={onboarding}
                  className={({ isActive }) =>
                    cn(
                      "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      collapsed && "justify-center px-0",
                      isActive ? "bg-primary/12 text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground",
                    )
                  }
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" />
                  {!collapsed && <span>{label}</span>}
                </NavLink>
              </TooltipTrigger>
              {collapsed && <TooltipContent side="right">{label}</TooltipContent>}
            </Tooltip>
          ))}
        </nav>

        {/* League client */}
        <SectionLabel collapsed={collapsed}>League client</SectionLabel>
        <div data-onboarding="client-status" className={cn("rounded-lg border border-border bg-background/40", collapsed ? "p-2" : "p-3")}>
          <div className={cn("flex items-center gap-2.5", collapsed && "justify-center")}>
            <div className="relative shrink-0">
              {summoner && summoner.profileIconId ? (
                <img src={getProfileIconUrl(summoner.profileIconId)} alt="" className="h-8 w-8 rounded-full border border-border object-cover" />
              ) : (
                <div className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-elevated">
                  {status.restricted ? <ShieldAlert className="h-4 w-4 text-loss" /> : <MonitorCog className="h-4 w-4 text-muted-foreground" />}
                </div>
              )}
              <span className={cn("absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-card", dotClass)} aria-hidden />
            </div>
            {!collapsed && (
              <div className="min-w-0 flex-1 leading-tight">
                <div className="truncate text-sm font-medium" title={connectedName}>
                  {connectedName}
                </div>
                <div className="truncate text-[11px] text-muted-foreground" title={detail}>
                  {detail}
                </div>
              </div>
            )}
            {collapsed && <span className="sr-only">{connectedName}</span>}
          </div>

          {!collapsed && (
            <div className="mt-3 space-y-2">
              {canAddFromClient && (
                <Button size="sm" className="h-8 w-full text-xs" onClick={() => navigate("/", { state: { addFromClient: true } })} title="Create a vault entry for the signed-in account">
                  <Plus className="h-3.5 w-3.5" />
                  Add {summoner?.gameName || "this account"} to the vault
                </Button>
              )}
              <Select value={client.availability} onValueChange={(v) => client.setAvailability(v as Availability)} disabled={!summoner}>
                <SelectTrigger className="h-8 text-xs" aria-label="Availability" data-onboarding="availability">
                  <span className={cn("mr-2 h-2 w-2 shrink-0 rounded-full", AVAILABILITY_DOT[client.availability])} aria-hidden />
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(AVAILABILITY_LABEL) as Availability[]).map((key) => (
                    <SelectItem key={key} value={key}>
                      <span className="flex items-center gap-2">
                        <span className={cn("h-2 w-2 rounded-full", AVAILABILITY_DOT[key])} aria-hidden />
                        {AVAILABILITY_LABEL[key]}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {summoner && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 w-full text-xs"
                  onClick={() => void refreshConnectedDecay()}
                  disabled={refreshingDecay}
                  title="Read the decay countdown of the signed-in account from the client"
                >
                  <Hourglass className={cn("h-3.5 w-3.5", refreshingDecay && "animate-spin")} />
                  {refreshingDecay ? "Reading decay…" : "Refresh decay"}
                </Button>
              )}
              {canQueue &&
                (autopilot.status.active ? (
                  <Button variant="outline" size="sm" className="h-8 w-full text-xs text-loss hover:text-loss" onClick={() => void client.stopAutopilot()} title="Stop the autopilot (leaves the queue, never a game)" data-testid="autopilot-stop">
                    <Square className="h-3.5 w-3.5" />
                    Stop autopilot
                  </Button>
                ) : (
                  <Button size="sm" className="h-8 w-full text-xs" onClick={() => void client.startAutopilot()} title="Open the lobby, set the roles and start the queue" data-testid="autopilot-queue-now">
                    <Rocket className="h-3.5 w-3.5" />
                    Queue now · {selectedQueue?.label ?? "queue"}
                  </Button>
                ))}
              <div className="flex gap-1.5">
                <Button variant="outline" size="sm" className="h-8 flex-1 text-xs" onClick={client.refreshClient} disabled={!status.clientRunning || client.refreshingClient} title="Restart the client interface (fixes a stuck client)">
                  <MonitorCog className={cn("h-3.5 w-3.5", client.refreshingClient && "animate-spin")} />
                  Reload UI
                </Button>
                <Button variant="outline" size="sm" className="h-8 flex-1 text-xs" onClick={client.logoutClient} disabled={!summoner || client.loggingOut} title="Sign the current account out of the client">
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </Button>
              </div>
            </div>
          )}
        </div>

        {!collapsed && <ClientActivity autoAccept={client.autoAccept} />}

        {/* Automation */}
        <SectionLabel collapsed={collapsed}>Automation</SectionLabel>
        <div className="space-y-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <label
                data-onboarding="auto-accept"
                className={cn(
                  "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors hover:bg-accent",
                  collapsed && "justify-center px-0",
                )}
              >
                <Check className={cn("h-[18px] w-[18px] shrink-0", client.autoAccept ? "text-win" : "text-muted-foreground")} />
                {!collapsed && (
                  <>
                    <span className="flex-1">
                      <span className="block font-medium">Auto accept</span>
                      <span className="block text-[11px] text-muted-foreground">Accept ready checks</span>
                    </span>
                    <Switch checked={client.autoAccept} onCheckedChange={(v) => client.setAutoAccept(v)} disabled={client.autoAcceptBusy} aria-label="Auto accept" />
                  </>
                )}
                {collapsed && <span className="sr-only">Auto accept</span>}
              </label>
            </TooltipTrigger>
            {collapsed && <TooltipContent side="right">Auto accept {client.autoAccept ? "on" : "off"}</TooltipContent>}
          </Tooltip>

          <div data-onboarding="auto-pick-ban" className="rounded-lg">
            <Tooltip>
              <TooltipTrigger asChild>
                <label
                  className={cn(
                    "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors hover:bg-accent",
                    collapsed && "justify-center px-0",
                  )}
                >
                  <Swords className={cn("h-[18px] w-[18px] shrink-0", client.autoPickBan.enabled ? "text-primary" : "text-muted-foreground")} />
                  {!collapsed && (
                    <>
                      <span className="flex-1">
                        <span className="block font-medium">Auto pick & ban</span>
                        <span className="block text-[11px] text-muted-foreground">Lock in champion select</span>
                      </span>
                      <Switch checked={client.autoPickBan.enabled} onCheckedChange={(v) => client.setAutoPickBan({ enabled: v })} aria-label="Auto pick and ban" />
                    </>
                  )}
                  {collapsed && <span className="sr-only">Auto pick and ban</span>}
                </label>
              </TooltipTrigger>
              {collapsed && <TooltipContent side="right">Auto pick & ban {client.autoPickBan.enabled ? "on" : "off"}</TooltipContent>}
            </Tooltip>
            {!collapsed && client.autoPickBan.enabled && (
              <div className="px-3 pb-2 pt-1">
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <span className="eyebrow block pb-1 text-[10px]">Pick</span>
                    <ChampionSelect value={client.autoPickBan.pickChampionId} onValueChange={(id) => client.setAutoPickBan({ pickChampionId: id })} placeholder="Champion" className="h-8 w-full text-xs" />
                  </div>
                  <div>
                    <span className="eyebrow block pb-1 text-[10px]">Ban</span>
                    <ChampionSelect value={client.autoPickBan.banChampionId} onValueChange={(id) => client.setAutoPickBan({ banChampionId: id })} placeholder="Champion" className="h-8 w-full text-xs" />
                  </div>
                </div>
                <Link to="/settings#automation" className="mt-1.5 block text-[11px] text-primary hover:underline">
                  Per role, with fallbacks…
                </Link>
              </div>
            )}
          </div>

          {/* Queue autopilot */}
          <div data-onboarding="autopilot" className="rounded-lg">
            <Tooltip>
              <TooltipTrigger asChild>
                <label
                  className={cn(
                    "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors hover:bg-accent",
                    collapsed && "justify-center px-0",
                  )}
                >
                  <Rocket className={cn("h-[18px] w-[18px] shrink-0", autopilot.settings.queueAfterLogin || autopilot.status.active ? "text-primary" : "text-muted-foreground")} />
                  {!collapsed && (
                    <>
                      <span className="flex-1">
                        <span className="block font-medium">Queue after login</span>
                        <span className="block text-[11px] text-muted-foreground">Lobby, roles and queue on their own</span>
                      </span>
                      <Switch checked={autopilot.settings.queueAfterLogin} onCheckedChange={(v) => void client.setAutopilotSettings({ queueAfterLogin: v })} disabled={!autopilot.loaded} aria-label="Queue after login" />
                    </>
                  )}
                  {collapsed && <span className="sr-only">Queue after login</span>}
                </label>
              </TooltipTrigger>
              {collapsed && <TooltipContent side="right">Queue after login {autopilot.settings.queueAfterLogin ? "on" : "off"}</TooltipContent>}
            </Tooltip>
            {!collapsed && (
              <div className="space-y-1.5 px-3 pb-2 pt-1">
                <Select value={String(autopilot.settings.queueId)} onValueChange={(v) => void client.setAutopilotSettings({ queueId: Number(v) })} disabled={!autopilot.loaded}>
                  <SelectTrigger className="h-8 text-xs" aria-label="Queue">
                    <SelectValue placeholder="Queue" />
                  </SelectTrigger>
                  <SelectContent>
                    {autopilot.queues.map((q) => (
                      <SelectItem key={q.queueId} value={String(q.queueId)} disabled={!q.available}>
                        {q.label}
                        {!q.available ? " · unavailable" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {selectedQueue?.needsPositions && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <Select value={autopilot.settings.primary} onValueChange={(v) => void client.setAutopilotSettings({ primary: v as LobbyPosition })}>
                      <SelectTrigger className="h-8 text-xs" aria-label="Primary role">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PRIMARY_POSITIONS.map((p) => (
                          <SelectItem key={p} value={p}>
                            {POSITION_LABEL[p]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select value={autopilot.settings.secondary} onValueChange={(v) => void client.setAutopilotSettings({ secondary: v as LobbyPosition })}>
                      <SelectTrigger className="h-8 text-xs" aria-label="Secondary role">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SECONDARY_POSITIONS.map((p) => (
                          <SelectItem key={p} value={p}>
                            {POSITION_LABEL[p]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                <label className="flex items-center gap-2 text-xs">
                  <Switch checked={autopilot.settings.keepPlaying} onCheckedChange={(v) => void client.setAutopilotSettings({ keepPlaying: v })} aria-label="Keep playing" className="scale-90" />
                  <span className="flex-1">Keep playing</span>
                  <Input
                    type="number"
                    min={1}
                    max={10}
                    value={autopilot.settings.games}
                    onChange={(e) => void client.setAutopilotSettings({ games: Math.max(1, Math.min(10, Number(e.target.value) || 1)) })}
                    disabled={!autopilot.settings.keepPlaying}
                    className="h-7 w-14 px-2 text-xs tnum"
                    aria-label="Games to play"
                  />
                  <span className="text-muted-foreground">games</span>
                </label>
              </div>
            )}
          </div>
        </div>

        {collapsed && (
          <div className="mt-2 flex justify-center">
            <Zap className={cn("h-3.5 w-3.5", client.autoAccept || client.autoPickBan.enabled || autopilot.settings.queueAfterLogin ? "text-primary" : "text-muted-foreground/40")} aria-hidden />
          </div>
        )}
      </div>

      {/* Footer */}
      <div className={cn("flex items-center gap-1 border-t border-border p-2", collapsed ? "flex-col" : "justify-between")}>
        {!collapsed && (
          <span className="flex min-w-0 items-center gap-1.5 px-2 text-[11px] text-muted-foreground tnum">
            <span>{client.appVersion ? `v${client.appVersion}` : ""}</span>
            {client.update.updateAvailable && client.update.latest && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => client.openExternal(client.update.latest!.url)}
                    className="inline-flex items-center gap-1 rounded-md bg-primary/12 px-1.5 py-0.5 font-medium text-primary transition-colors hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    data-testid="update-available"
                  >
                    <Download className="h-3 w-3" />
                    {client.update.latest.version} available
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top">Open the release page in your browser</TooltipContent>
              </Tooltip>
            )}
          </span>
        )}
        <div className={cn("flex items-center gap-1", collapsed && "flex-col")}>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground" onClick={onToggle} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
                {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">{collapsed ? "Expand" : "Collapse"}</TooltipContent>
          </Tooltip>
          {client.isDesktop && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive" onClick={client.quitApp} aria-label="Quit Summoner Vault">
                  <Power className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">Quit (minimizing keeps it in the tray)</TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>
    </aside>
  );
}
