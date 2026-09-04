import { useEffect, useState } from "react";
import { Copy, Hourglass, Loader2, MessageSquare, Play, Swords, TriangleAlert } from "lucide-react";
import type { CustomPlayer, CustomsLobbySettings } from "@/types/customs";
import type { BalancedSplit } from "@/lib/team-balancer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
import { useCustoms } from "@/state/customs-context";
import { useLcu, useLcuActivity } from "@/state/lcu-context";
import { useToast } from "@/hooks/use-toast";
import { announcementText, invitePlan } from "@/lib/customs";

interface LobbyPanelProps {
  split: BalancedSplit<CustomPlayer> | null;
}

/** Why the lobby actions cannot run right now, or null when they can. */
function blockedReason(available: boolean, connected: boolean, restricted: boolean): string | null {
  if (!available) return "The lobby can only be created from the desktop app.";
  if (restricted) return "Riot does not allow client apps in this region.";
  if (!connected) return "Start the League client and sign in to create the lobby.";
  return null;
}

export function LobbyPanel({ split }: LobbyPanelProps) {
  const { toast } = useToast();
  const lcu = useLcu();
  const { activity } = useLcuActivity();
  const { lobby, setLobby, gameModes, players, pendingAnnouncement, armAnnouncement, updateAnnouncementText, cancelAnnouncement } = useCustoms();
  const api = typeof window !== "undefined" ? window.api : undefined;

  const [busy, setBusy] = useState<null | "create" | "announce" | "start">(null);
  const [confirmReplace, setConfirmReplace] = useState(false);

  const blocked = blockedReason(!!api?.lcuCreateCustomLobby, lcu.isConnected, lcu.isRestricted);
  const plan = invitePlan(players);
  const openLobby = activity.lobby;

  const createAndInvite = async () => {
    if (!api?.lcuCreateCustomLobby) return;
    setBusy("create");
    try {
      const created = await api.lcuCreateCustomLobby({
        name: lobby.name.trim() || "Custom game",
        password: lobby.password,
        queueId: lobby.queueId,
        spectatorPolicy: lobby.spectatorPolicy,
      });

      const { invited } = plan.invitations.length ? await api.lcuInviteToLobby(plan.invitations) : { invited: 0 };

      // The lobby chat room only exists once somebody else is in the lobby, so posting now
      // would always fail. The sheet waits instead, and goes out with the first arrival.
      const armed = lobby.announceInChat && !!split;
      if (armed && split) armAnnouncement(announcementText(split));

      const parts = [`${invited} invitation${invited === 1 ? "" : "s"} sent`];
      if (plan.missing.length) parts.push(`${plan.missing.length} player${plan.missing.length === 1 ? "" : "s"} could not be invited`);
      if (armed) parts.push("the teams go out when the first player joins");
      toast({ title: "Lobby created", description: `${parts.join(" · ")}.` });
    } catch (error) {
      toast({ title: "Lobby not created", description: error instanceof Error ? error.message : "The client refused the request.", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const announce = async () => {
    if (!api?.lcuAnnounceTeams || !split) return;
    setBusy("announce");
    try {
      await api.lcuAnnounceTeams(announcementText(split));
      cancelAnnouncement();
      toast({ title: "Teams posted in the lobby chat" });
    } catch (error) {
      toast({ title: "Nothing posted", description: error instanceof Error ? error.message : "Is the custom lobby open?", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  // Re-balancing while the announcement waits should change what gets posted.
  useEffect(() => {
    if (pendingAnnouncement && split) updateAnnouncementText(announcementText(split));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [split]);

  const startChampSelect = async () => {
    if (!api?.lcuStartChampSelect) return;
    setBusy("start");
    try {
      await api.lcuStartChampSelect();
      toast({ title: "Champion select started" });
    } catch (error) {
      toast({ title: "Could not start", description: error instanceof Error ? error.message : "Everyone has to be in the lobby first.", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const copyTeams = async () => {
    if (!split) return;
    await navigator.clipboard.writeText(announcementText(split));
    toast({ title: "Teams copied", description: "Paste them wherever your group talks." });
  };

  return (
    <section className="rounded-xl border border-border bg-card/60 p-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[180px] flex-1">
          <Label htmlFor="lobby-name" className="eyebrow">
            Lobby name
          </Label>
          <Input id="lobby-name" value={lobby.name} onChange={(e) => setLobby({ name: e.target.value })} placeholder="Friday night custom" className="mt-1 h-9" />
        </div>
        <div className="w-32">
          <Label htmlFor="lobby-password" className="eyebrow">
            Password
          </Label>
          <Input id="lobby-password" value={lobby.password} onChange={(e) => setLobby({ password: e.target.value })} placeholder="optional" className="mt-1 h-9" />
        </div>
        <div className="w-44">
          <Label className="eyebrow">Game mode</Label>
          <Select value={String(lobby.queueId)} onValueChange={(v) => setLobby({ queueId: Number(v) })}>
            <SelectTrigger className="mt-1 h-9" aria-label="Game mode">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(gameModes.length ? gameModes : [{ queueId: lobby.queueId, label: "Tournament draft", mapId: 11, gameMode: "CLASSIC" }]).map((mode) => (
                <SelectItem key={mode.queueId} value={String(mode.queueId)}>
                  {mode.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <label className="flex h-9 cursor-pointer items-center gap-2 text-sm">
          <Switch checked={lobby.announceInChat} onCheckedChange={(v) => setLobby({ announceInChat: v })} aria-label="Announce teams in chat" />
          <span className="text-muted-foreground">Announce in chat</span>
        </label>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button
          onClick={() => (openLobby ? setConfirmReplace(true) : void createAndInvite())}
          disabled={!!blocked || busy !== null}
          title={blocked ?? "Create the custom lobby and invite everyone"}
        >
          {busy === "create" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Swords className="h-4 w-4" />}
          Create lobby &amp; invite
        </Button>
        <Button variant="outline" onClick={() => void announce()} disabled={!!blocked || !split || busy !== null} title={blocked ?? (split ? "Post the teams in the lobby chat" : "Generate the teams first")}>
          {busy === "announce" ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageSquare className="h-4 w-4" />}
          Announce teams
        </Button>
        <Button variant="outline" onClick={() => void startChampSelect()} disabled={!!blocked || busy !== null} title={blocked ?? "Start champion select once everyone is in"}>
          {busy === "start" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
          Start champ select
        </Button>
        <Button variant="ghost" onClick={() => void copyTeams()} disabled={!split} title="Copy the team sheet">
          <Copy className="h-4 w-4" />
          Copy
        </Button>
      </div>

      {pendingAnnouncement && (
        <p className="mt-3 flex items-start gap-1.5 text-xs text-primary">
          <Hourglass className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>Teams ready to post — the lobby chat only opens when the first player joins.</span>
        </p>
      )}

      {blocked && <p className="mt-3 text-xs text-muted-foreground">{blocked}</p>}

      {!blocked && plan.missing.length > 0 && (
        <p className="mt-3 flex items-start gap-1.5 text-xs text-warning">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>
            {plan.missing.length} player{plan.missing.length === 1 ? "" : "s"} cannot be invited — look up{" "}
            {plan.missing.map((p) => p.name || p.riotId || "an unnamed player").join(", ")} from the client first.
          </span>
        </p>
      )}

      <p className="mt-3 text-xs text-muted-foreground">
        Everyone picks their own side once they join: the League client offers no way to move another player between teams.
      </p>

      <AlertDialog open={confirmReplace} onOpenChange={setConfirmReplace}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Replace the lobby you are in?</AlertDialogTitle>
            <AlertDialogDescription>
              You are already in a lobby{openLobby?.customName ? ` (${openLobby.customName})` : ""}. Creating a new custom game leaves it, and everyone in it stays behind.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={() => void createAndInvite()}>Create the custom game</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
