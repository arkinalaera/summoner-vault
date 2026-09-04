import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Bell, BookOpen, Check, Database, Download, ExternalLink, FlaskConical, FolderOpen, Info, KeyRound, MonitorCog, Palette, RefreshCw, Rocket, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { PageHeader } from "@/components/common/PageHeader";
import { ChampionListEditor } from "@/components/common/ChampionListEditor";
import { useToast } from "@/hooks/use-toast";
import { useClient } from "@/state/client-context";
import { PICK_KEY_LABEL, PICK_KEYS } from "@/lib/automation";
import { useLcu, useLcuActivity } from "@/state/lcu-context";
import { useAccounts } from "@/state/accounts-context";
import { phaseLabel } from "@/lib/lcu";
import { describeRiotError, reloadApiKey, RiotApiError, validateApiKey } from "@/lib/riot-api";
import { applyTheme, THEME_PRESETS } from "@/lib/theme";
import { BackupError, createBackup, inspectBackup, readBackup } from "@/lib/backup";
import { cacheFootprint, clearAllStatsCaches } from "@/lib/stats-cache";
import { getDDragonVersion, refreshDDragon } from "@/lib/ddragon";
import { canNotify, decayNotificationsEnabled, ensureNotificationPermission, notify, setDecayNotificationsEnabled } from "@/lib/notifications";
import { RELEASES_PAGE_URL } from "@/lib/updates";
import { formatCompact, formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";

const SECTIONS = [
  { id: "client", label: "Riot client", icon: FolderOpen },
  { id: "lcu", label: "Client connection", icon: MonitorCog },
  { id: "automation", label: "Automation", icon: Rocket },
  { id: "riot-api", label: "Riot API key", icon: KeyRound },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "backup", label: "Backup", icon: Download },
  { id: "data", label: "Data & cache", icon: Database },
  { id: "advanced", label: "Advanced", icon: FlaskConical },
  { id: "about", label: "About", icon: Info },
];

function Section({ id, title, description, icon: Icon, children }: { id: string; title: string; description?: string; icon: typeof Info; children: React.ReactNode }) {
  return (
    <section id={id} className="surface scroll-mt-6 p-5">
      <div className="mb-4 flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/12">
          <Icon className="h-4 w-4 text-primary" />
        </div>
        <div>
          <h2 className="font-display text-base font-semibold">{title}</h2>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function DiagnosticRow({ label, value, tone }: { label: string; value: React.ReactNode; tone?: "win" | "warning" | "loss" }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-xs">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className={cn("truncate text-right font-medium", tone === "win" && "text-win", tone === "warning" && "text-warning", tone === "loss" && "text-loss")}>{value}</dd>
    </div>
  );
}

export default function SettingsPage() {
  const client = useClient();
  const lcu = useLcu();
  const { activity } = useLcuActivity();
  const { accounts, importAccounts } = useAccounts();
  const { toast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();

  const [leaguePath, setLeaguePathInput] = useState(client.leaguePath);
  const [savingPath, setSavingPath] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [apiKeyLoaded, setApiKeyLoaded] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [theme, setTheme] = useState("dark");
  const [customColor, setCustomColor] = useState("#0b0f1a");
  const [notifyDecay, setNotifyDecay] = useState(decayNotificationsEnabled());
  const [exportPass, setExportPass] = useState("");
  const [exporting, setExporting] = useState(false);
  const [pendingImport, setPendingImport] = useState<{ text: string; encrypted: boolean; count: number } | null>(null);
  const [importPass, setImportPass] = useState("");
  const [importing, setImporting] = useState(false);
  const [footprint, setFootprint] = useState(cacheFootprint());
  const [refreshingDDragon, setRefreshingDDragon] = useState(false);
  const [lcuResult, setLcuResult] = useState<string | null>(null);
  const [testingLcu, setTestingLcu] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => setLeaguePathInput(client.leaguePath), [client.leaguePath]);

  useEffect(() => {
    const api = window.api;
    (async () => {
      try {
        const key = await api?.getRiotApiKey?.();
        setApiKey(key ?? "");
        const bg = await api?.getBackground?.();
        if (bg) {
          setTheme(bg.theme);
          setCustomColor(bg.customColor);
        }
      } finally {
        setApiKeyLoaded(true);
      }
    })();
  }, []);

  useEffect(() => {
    const id = location.hash.replace("#", "");
    if (!id) return;
    const el = document.getElementById(id);
    if (el) requestAnimationFrame(() => el.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, [location.hash]);

  // ---- client path -------------------------------------------------------
  const savePath = async (value: string) => {
    setSavingPath(true);
    try {
      await client.setLeaguePath(value.trim());
      toast({ title: "Client path saved", description: value.trim() ? "One-click login is ready." : "One-click login is disabled until a path is set." });
    } catch (error) {
      toast({ title: "Path not saved", description: error instanceof Error ? error.message : "Unknown error.", variant: "destructive" });
    } finally {
      setSavingPath(false);
    }
  };

  const browsePath = async () => {
    setSavingPath(true);
    try {
      const selected = await client.selectLeaguePath();
      if (selected) {
        setLeaguePathInput(selected);
        toast({ title: "Client path saved", description: selected });
      }
    } finally {
      setSavingPath(false);
    }
  };

  // ---- api key ----------------------------------------------------------
  const saveKey = async () => {
    const api = window.api;
    if (!api?.setRiotApiKey) return;
    const next = apiKey.trim();
    setSavingKey(true);
    try {
      // Check it with Riot first: a mistyped or expired key is refused here rather than
      // breaking every sync later on.
      if (next) await validateApiKey(next);
      await api.setRiotApiKey(next);
      await reloadApiKey();
      await client.refreshApiKeyPresence();
      toast(
        next
          ? { title: "API key saved", description: "Riot accepted it — every request now uses your key." }
          : { title: "API key removed", description: "Ranks and match history stay unavailable until you add one.", variant: "destructive" },
      );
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

  // ---- theme ------------------------------------------------------------
  const changeTheme = async (id: string, color = customColor) => {
    setTheme(id);
    applyTheme(id, color);
    try {
      await window.api?.setBackground?.({ theme: id, customColor: color });
    } catch (error) {
      console.error("Failed to save theme:", error);
    }
  };

  // ---- notifications ------------------------------------------------------
  const toggleNotifications = async (enabled: boolean) => {
    if (enabled) {
      const ok = await ensureNotificationPermission();
      if (!ok) {
        toast({ title: "Notifications blocked", description: "The system did not grant permission to show notifications.", variant: "destructive" });
        return;
      }
    }
    setDecayNotificationsEnabled(enabled);
    setNotifyDecay(enabled);
    if (enabled) notify("Summoner Vault", "Decay alerts are on. You will be warned 3 days before an account decays.", "sv-test");
  };

  // ---- backup -------------------------------------------------------------
  const exportBackup = async () => {
    setExporting(true);
    try {
      const text = await createBackup(accounts, exportPass || undefined);
      const blob = new Blob([text], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `summoner-vault-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast({ title: "Backup exported", description: exportPass ? "Encrypted with your passphrase." : "Not encrypted — credentials are readable in the file." });
    } catch (error) {
      toast({ title: "Export failed", description: error instanceof Error ? error.message : "Unknown error.", variant: "destructive" });
    } finally {
      setExporting(false);
    }
  };

  const pickImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const meta = inspectBackup(text);
      setPendingImport({ text, encrypted: meta.encrypted, count: meta.accountCount ?? 0 });
      setImportPass("");
      if (!meta.encrypted) await runImport(text, undefined);
    } catch (error) {
      toast({ title: "Cannot read backup", description: error instanceof BackupError ? error.message : "This file is not a Summoner Vault backup.", variant: "destructive" });
    }
  };

  const runImport = async (text: string, passphrase: string | undefined) => {
    setImporting(true);
    try {
      const list = await readBackup(text, passphrase);
      const result = await importAccounts(list);
      toast({
        title: result.added > 0 ? `${result.added} account${result.added === 1 ? "" : "s"} imported` : "Nothing new to import",
        description: result.skipped > 0 ? `${result.skipped} already in your vault.` : undefined,
      });
      setPendingImport(null);
    } catch (error) {
      toast({ title: "Import failed", description: error instanceof Error ? error.message : "Unknown error.", variant: "destructive" });
    } finally {
      setImporting(false);
    }
  };

  // ---- data ---------------------------------------------------------------
  const clearCaches = () => {
    clearAllStatsCaches();
    setFootprint(cacheFootprint());
    toast({ title: "Statistics cache cleared", description: "Match data will be fetched again the next time you open an account." });
  };

  const refreshChampions = async () => {
    setRefreshingDDragon(true);
    try {
      await refreshDDragon();
      toast({ title: "Game data refreshed", description: `Data Dragon ${getDDragonVersion()}` });
    } finally {
      setRefreshingDDragon(false);
    }
  };

  const testLcu = async () => {
    const api = window.api;
    if (!api?.getRankedStats) {
      toast({ title: "Unavailable", description: "The LCU test needs the desktop app.", variant: "destructive" });
      return;
    }
    setTestingLcu(true);
    setLcuResult(null);
    try {
      const result = await api.getRankedStats();
      setLcuResult(JSON.stringify(result, null, 2));
    } catch (error) {
      setLcuResult(`Error: ${error instanceof Error ? error.message : "Unknown error"}`);
      toast({ title: "LCU request failed", description: "Is the League client open and signed in?", variant: "destructive" });
    } finally {
      setTestingLcu(false);
    }
  };

  const restartGuide = () => {
    localStorage.removeItem("onboarding-completed");
    localStorage.removeItem("sv_welcome_dismissed");
    navigate("/");
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" description="Everything is stored on this computer." />

      <div className="grid gap-6 xl:grid-cols-[200px_1fr]">
        <nav className="hidden xl:block" aria-label="Settings sections">
          <ul className="sticky top-2 space-y-0.5">
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(`#${s.id}`, { replace: true });
                  }}
                  className={cn(
                    "flex items-center gap-2 rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground",
                    location.hash === `#${s.id}` && "bg-primary/12 text-primary",
                  )}
                >
                  <s.icon className="h-4 w-4" />
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="min-w-0 space-y-4">
          <Section id="client" title="Riot client" description="Path to RiotClientServices.exe — required for one-click login." icon={FolderOpen}>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                placeholder="C:\Riot Games\Riot Client\RiotClientServices.exe"
                value={leaguePath}
                onChange={(e) => setLeaguePathInput(e.target.value)}
                onBlur={() => leaguePath.trim() !== client.leaguePath && savePath(leaguePath)}
                disabled={savingPath}
                className="font-mono text-xs"
                spellCheck={false}
              />
              <Button type="button" variant="outline" onClick={browsePath} disabled={savingPath || !client.isDesktop}>
                <FolderOpen className="h-4 w-4" />
                Browse
              </Button>
            </div>
            <p className={cn("text-xs", client.leaguePath ? "text-win" : "text-warning")}>
              {client.leaguePath ? "One-click login is ready." : "Not set — the Connect button stays disabled until a path is chosen."}
            </p>
          </Section>

          <Section
            id="lcu"
            title="Client connection"
            description="Summoner Vault talks to the running League client on this computer (the League Client API). It is detected automatically; nothing is sent anywhere."
            icon={MonitorCog}
          >
            <div className="grid gap-4 md:grid-cols-2">
              <dl className="space-y-1.5 rounded-lg border border-border p-4">
                <DiagnosticRow
                  label="Connection"
                  value={lcu.status.restricted ? "Disabled in this region" : lcu.status.state === "connected" ? "Connected" : lcu.status.state === "connecting" ? "Connecting…" : "Client not running"}
                  tone={lcu.status.restricted ? "loss" : lcu.status.state === "connected" ? "win" : lcu.status.state === "connecting" ? "warning" : undefined}
                />
                <DiagnosticRow label="Signed in as" value={lcu.status.summoner ? lcu.status.summoner.riotId : "—"} />
                <DiagnosticRow label="Region" value={lcu.status.rawRegion ? `${lcu.status.rawRegion}${lcu.status.platformId ? ` · ${lcu.status.platformId}` : ""}` : "—"} />
                <DiagnosticRow label="Activity" value={lcu.status.loggedIn ? phaseLabel(activity.phase) : "—"} />
                <DiagnosticRow label="Credentials" value={lcu.status.source ? `${lcu.status.source}${lcu.status.port ? ` · port ${lcu.status.port}` : ""}` : "—"} />
                <DiagnosticRow label="Events" value={lcu.status.wsConnected ? "WebSocket live" : "—"} tone={lcu.status.wsConnected ? "win" : undefined} />
                <DiagnosticRow label="TLS" value={lcu.status.tlsMode === "verified" ? "Riot root certificate" : "Unverified (fallback)"} tone={lcu.status.tlsMode === "verified" ? undefined : "warning"} />
                {lcu.status.patch && !lcu.status.patch.isUpToDate && <DiagnosticRow label="Patch" value={`${lcu.status.patch.action} · ${Math.round(lcu.status.patch.percentPatched)}%`} tone="warning" />}
                {lcu.status.lastError && <DiagnosticRow label="Last error" value={lcu.status.lastError} tone="warning" />}
              </dl>
              <div className="space-y-2">
                <label className="flex items-center justify-between gap-4 rounded-lg border border-border px-4 py-3">
                  <span>
                    <span className="block text-sm font-medium">Capture games</span>
                    <span className="block text-xs text-muted-foreground">Save every finished game of a vault account straight from the client — custom games included — and update its rank instantly.</span>
                  </span>
                  <Switch checked={lcu.settings.captureGames} onCheckedChange={(v) => lcu.updateSettings({ captureGames: v })} disabled={!lcu.available || !lcu.settingsLoaded} aria-label="Capture games" />
                </label>
                <label className="flex items-center justify-between gap-4 rounded-lg border border-border px-4 py-3">
                  <span>
                    <span className="block text-sm font-medium">Live scoreboard</span>
                    <span className="block text-xs text-muted-foreground">Show the in-game score in the sidebar (official Live Client Data API).</span>
                  </span>
                  <Switch checked={lcu.settings.liveGame} onCheckedChange={(v) => lcu.updateSettings({ liveGame: v })} disabled={!lcu.available || !lcu.settingsLoaded} aria-label="Live scoreboard" />
                </label>
                <label className="flex items-center justify-between gap-4 rounded-lg border border-border px-4 py-3">
                  <span>
                    <span className="block text-sm font-medium">Game result notifications</span>
                    <span className="block text-xs text-muted-foreground">System notification with the result, KDA and LP change after each captured game, and whenever an account is promoted or demoted.</span>
                  </span>
                  <Switch checked={lcu.settings.notifyGameEnd} onCheckedChange={(v) => lcu.updateSettings({ notifyGameEnd: v })} disabled={!lcu.available || !lcu.settingsLoaded} aria-label="Game result notifications" />
                </label>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button variant="outline" size="sm" onClick={lcu.showClient} disabled={!lcu.isConnected}>
                    Show the client window
                  </Button>
                  <Button variant="outline" size="sm" onClick={lcu.restartClientUx} disabled={!lcu.isConnected}>
                    Restart the client interface
                  </Button>
                </div>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              The League Client API is not officially supported by Riot Games and may change with any patch; Summoner Vault keeps working without it. Riot does not allow client apps for players in Korea, so these features switch off there.
            </p>
          </Section>

          <Section id="automation" title="Automation" description="What the app does in the League client for you: the champion select lists and the queue autopilot." icon={Rocket}>
            <div className="space-y-3 rounded-lg border border-border p-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-medium">Auto pick &amp; ban</p>
                  <p className="text-xs text-muted-foreground">
                    Ordered lists: the first champion is tried, the next ones are fallbacks when it is banned, taken or not owned. A role without a list uses Default, which also serves blind pick, ARAM and custom games. Bans skip whatever an ally declared.
                  </p>
                </div>
                <Switch checked={client.autoPickBan.enabled} onCheckedChange={(v) => void client.setAutoPickBan({ enabled: v })} aria-label="Auto pick and ban" />
              </div>
              {PICK_KEYS.map((key) => (
                <div key={key} className="grid gap-2 sm:grid-cols-[96px_1fr] sm:items-start">
                  <span className="pt-1.5 text-xs font-medium">{PICK_KEY_LABEL[key]}</span>
                  <ChampionListEditor value={client.autoPickBan.picks[key]} onChange={(ids) => void client.setAutoPickBan({ picks: { [key]: ids } as Partial<Record<ChampionPickKey, number[]>> })} aria-label={`${PICK_KEY_LABEL[key]} picks`} />
                </div>
              ))}
              <div className="grid gap-2 border-t border-border pt-3 sm:grid-cols-[96px_1fr] sm:items-start">
                <span className="pt-1.5 text-xs font-medium text-loss">Bans</span>
                <ChampionListEditor value={client.autoPickBan.bans} onChange={(ids) => void client.setAutoPickBan({ bans: ids })} placeholder="Add a ban…" aria-label="Bans" />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border px-4 py-3 text-sm">
              <span className="text-muted-foreground">Autopilot · time left on the post-game screen before playing again</span>
              <div className="ml-auto flex items-center gap-2">
                <Input
                  type="number"
                  min={3}
                  max={120}
                  value={Math.round(client.autopilot.settings.requeueDelayMs / 1000)}
                  onChange={(e) => void client.setAutopilotSettings({ requeueDelayMs: Math.max(3, Math.min(120, Number(e.target.value) || 15)) * 1000 })}
                  className="h-8 w-20 text-xs tnum"
                  aria-label="Seconds before playing again"
                />
                <span className="text-xs text-muted-foreground">seconds</span>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              The queue, roles and number of games live in the sidebar under Automation. Like auto accept, these features automate actions in the League client; Riot asks apps not to automate what it does not want automated — use them at your own risk.
            </p>
          </Section>

          <Section id="riot-api" title="Riot API key" description="Required. Summoner Vault ships no key of its own, so ranks and match history need yours." icon={KeyRound}>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                type="password"
                placeholder="RGAPI-xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                disabled={!apiKeyLoaded || savingKey}
                className="font-mono text-xs"
                autoComplete="off"
              />
              <Button type="button" onClick={saveKey} disabled={!apiKeyLoaded || savingKey}>
                {savingKey ? "Checking…" : "Save key"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Get one at{" "}
              <a href="https://developer.riotgames.com/" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                developer.riotgames.com
              </a>
              . Development keys expire every 24 hours; a registered personal product gives a permanent key. The key is checked with Riot before it is saved, and never leaves your machine except in requests to Riot.
            </p>
            <p className={cn("text-xs", client.hasApiKey ? "text-win" : "text-warning")}>
              {client.hasApiKey ? "Using your key." : "No key set — ranks, match history and player search are unavailable. League client features still work."}
            </p>
          </Section>

          <Section id="appearance" title="Appearance" description="Pick the ground colour of the vault." icon={Palette}>
            <div className="flex flex-wrap gap-3">
              {THEME_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => changeTheme(preset.id)}
                  className={cn(
                    "group relative h-20 w-24 overflow-hidden rounded-xl border-2 text-left transition-all",
                    theme === preset.id ? "border-primary shadow-glow" : "border-border hover:border-muted-foreground",
                  )}
                  style={{ backgroundColor: preset.color }}
                  title={preset.hint}
                >
                  <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2 pb-1.5 pt-4 text-[11px] font-medium text-white">{preset.name}</span>
                  {theme === preset.id && <Check className="absolute right-1.5 top-1.5 h-4 w-4 text-primary" />}
                </button>
              ))}
              <label
                className={cn(
                  "relative flex h-20 w-24 cursor-pointer flex-col justify-end overflow-hidden rounded-xl border-2 transition-all",
                  theme === "custom" ? "border-primary shadow-glow" : "border-border hover:border-muted-foreground",
                )}
                style={{ backgroundColor: customColor }}
                title="Custom colour"
              >
                <input
                  type="color"
                  value={customColor}
                  onChange={(e) => {
                    setCustomColor(e.target.value);
                    changeTheme("custom", e.target.value);
                  }}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  aria-label="Custom colour"
                />
                <span className="pointer-events-none bg-gradient-to-t from-black/70 to-transparent px-2 pb-1.5 pt-4 text-[11px] font-medium text-white">Custom</span>
                {theme === "custom" && <Check className="pointer-events-none absolute right-1.5 top-1.5 h-4 w-4 text-primary" />}
              </label>
            </div>
          </Section>

          <Section id="notifications" title="Notifications" description="System notifications from Summoner Vault." icon={Bell}>
            <label className="flex items-center justify-between gap-4 rounded-lg border border-border px-4 py-3">
              <span>
                <span className="block text-sm font-medium">Decay alerts</span>
                <span className="block text-xs text-muted-foreground">Once a day, 3 days before an account starts losing LP. Needs decay data from a login.</span>
              </span>
              <Switch checked={notifyDecay} onCheckedChange={toggleNotifications} disabled={!canNotify()} aria-label="Decay alerts" />
            </label>
          </Section>

          <Section id="backup" title="Backup" description="Export your vault to move it to another computer or keep a copy. Credentials are included." icon={Download}>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2 rounded-lg border border-border p-4">
                <Label htmlFor="export-pass">Passphrase (recommended)</Label>
                <Input id="export-pass" type="password" value={exportPass} onChange={(e) => setExportPass(e.target.value)} placeholder="Leave empty for a plain file" autoComplete="new-password" />
                <Button onClick={exportBackup} disabled={exporting || accounts.length === 0} className="w-full">
                  <Download className="h-4 w-4" />
                  Export {accounts.length} account{accounts.length === 1 ? "" : "s"}
                </Button>
                <p className="text-xs text-muted-foreground">{exportPass ? "AES-256 encrypted. Without the passphrase the file is useless." : "Without a passphrase the file contains readable passwords."}</p>
              </div>
              <div className="space-y-2 rounded-lg border border-border p-4">
                <Label>Import a backup</Label>
                <input ref={fileInput} type="file" accept="application/json,.json" className="hidden" onChange={pickImport} />
                <Button variant="outline" onClick={() => fileInput.current?.click()} disabled={importing} className="w-full">
                  <Upload className="h-4 w-4" />
                  Choose a file…
                </Button>
                {pendingImport?.encrypted && (
                  <div className="space-y-2 pt-1">
                    <p className="text-xs text-muted-foreground">
                      Encrypted backup with {pendingImport.count} account{pendingImport.count === 1 ? "" : "s"}. Enter its passphrase.
                    </p>
                    <div className="flex gap-2">
                      <Input type="password" value={importPass} onChange={(e) => setImportPass(e.target.value)} placeholder="Passphrase" autoComplete="off" onKeyDown={(e) => e.key === "Enter" && runImport(pendingImport.text, importPass)} />
                      <Button onClick={() => runImport(pendingImport.text, importPass)} disabled={importing || !importPass}>
                        Import
                      </Button>
                    </div>
                  </div>
                )}
                <p className="text-xs text-muted-foreground">Accounts already in the vault (same id or Riot ID) are skipped.</p>
              </div>
            </div>
          </Section>

          <Section id="data" title="Data & cache" description="Match summaries are cached so re-opening an account does not cost API requests." icon={Database}>
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border px-4 py-3 text-sm">
              <span className="text-muted-foreground">
                <span className="font-medium text-foreground tnum">{footprint.matches}</span> matches for{" "}
                <span className="font-medium text-foreground tnum">{footprint.accounts}</span> accounts · {formatCompact(footprint.bytes)} B
              </span>
              <Button variant="outline" size="sm" className="ml-auto" onClick={clearCaches} disabled={footprint.matches === 0 && footprint.accounts === 0}>
                Clear statistics cache
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border px-4 py-3 text-sm">
              <span className="text-muted-foreground">
                Champion data · Data Dragon <span className="font-medium text-foreground tnum">{getDDragonVersion()}</span>
              </span>
              <Button variant="outline" size="sm" className="ml-auto" onClick={refreshChampions} disabled={refreshingDDragon}>
                {refreshingDDragon ? "Refreshing…" : "Refresh game data"}
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border px-4 py-3 text-sm">
              <span className="text-muted-foreground">Guided tour of the interface</span>
              <Button variant="outline" size="sm" className="ml-auto" onClick={restartGuide}>
                <BookOpen className="h-4 w-4" />
                Restart the tour
              </Button>
            </div>
          </Section>

          <Section id="advanced" title="Advanced" description="Diagnostics for the League client connection (LCU)." icon={FlaskConical}>
            <Button variant="outline" onClick={testLcu} disabled={testingLcu}>
              <FlaskConical className="h-4 w-4" />
              {testingLcu ? "Querying…" : "Query ranked endpoints"}
            </Button>
            {lcuResult && <pre className="max-h-80 overflow-auto rounded-lg border border-border bg-background/60 p-3 font-mono text-[11px] leading-relaxed text-muted-foreground">{lcuResult}</pre>}
          </Section>

          <Section id="about" title="About" icon={Info}>
            <p className="text-sm text-muted-foreground">
              Summoner Vault {client.appVersion ? `v${client.appVersion}` : ""} · Data stays on this computer: accounts are encrypted with a key derived from this machine, nothing is sent anywhere except to the Riot Games API and, for the update check, GitHub.
            </p>
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border px-4 py-3 text-sm">
              <span className={cn("text-muted-foreground", client.update.updateAvailable && "text-foreground")}>
                {!client.isDesktop || !client.appVersion
                  ? "Update checks need the desktop app."
                  : client.update.error
                    ? `Could not check for updates: ${client.update.error}`
                    : client.update.updateAvailable && client.update.latest
                      ? `Version ${client.update.latest.version} is available${client.update.latest.publishedAt ? ` · released ${formatRelative(client.update.latest.publishedAt)}` : ""}.`
                      : client.update.checkedAt
                        ? `Up to date · checked ${formatRelative(client.update.checkedAt)}`
                        : client.update.checking
                          ? "Checking…"
                          : "Not checked yet."}
              </span>
              <div className="ml-auto flex flex-wrap gap-2">
                {client.update.updateAvailable && client.update.latest && (
                  <Button size="sm" onClick={() => client.openExternal(client.update.latest!.url)}>
                    <Download className="h-4 w-4" />
                    Download {client.update.latest.version}
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={() => void client.checkForUpdates(true)} disabled={client.update.checking || !client.isDesktop || !client.appVersion}>
                  <RefreshCw className={cn("h-4 w-4", client.update.checking && "animate-spin")} />
                  {client.update.checking ? "Checking…" : "Check for updates"}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => client.openExternal(RELEASES_PAGE_URL)}>
                  <ExternalLink className="h-4 w-4" />
                  All releases
                </Button>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Summoner Vault is not endorsed by Riot Games and does not reflect the views or opinions of Riot Games or anyone officially involved in producing or managing League of Legends. Automated login uses input simulation and may
              conflict with Riot's terms of service — use it at your own risk.
            </p>
          </Section>
        </div>
      </div>
    </div>
  );
}
