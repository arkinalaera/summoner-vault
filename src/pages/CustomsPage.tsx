import { useCallback, useMemo, useState } from "react";
import { Loader2, Plus, Scale, Search, Shuffle, UserPlus, Users } from "lucide-react";
import type { CustomPlayer } from "@/types/customs";
import { PageHeader } from "@/components/common/PageHeader";
import { EmptyState } from "@/components/common/EmptyState";
import { Button } from "@/components/ui/button";
import { PlayerRow } from "@/components/customs/PlayerRow";
import { TeamCard } from "@/components/customs/TeamCard";
import { LobbyPanel } from "@/components/customs/LobbyPanel";
import { useCustoms } from "@/state/customs-context";
import { useLcu, useLcuActivity } from "@/state/lcu-context";
import { useToast } from "@/hooks/use-toast";
import { ROSTER_SIZE, generateSplits, swapPlayers, type BalancedSplit } from "@/lib/team-balancer";

/**
 * Ten players in, two balanced teams out, then the lobby.
 *
 * The page owns the generated proposals; the roster and everything that leaves the
 * renderer live in the customs context, and the balancing itself in `@/lib/team-balancer`.
 */
export default function CustomsPage() {
  const { toast } = useToast();
  const { players, loaded, isComplete, lookingUp, addPlayer, updatePlayer, removePlayer, lookUpPlayer, lookUpEveryone, lobbyImport, importFromLobby } = useCustoms();
  const lcu = useLcu();
  const { activity } = useLcuActivity();

  const [splits, setSplits] = useState<BalancedSplit<CustomPlayer>[]>([]);
  const [index, setIndex] = useState(0);
  const [swapCandidate, setSwapCandidate] = useState<string | null>(null);
  const [lookingUpAll, setLookingUpAll] = useState(false);
  const [importing, setImporting] = useState(false);

  const split = splits[index] ?? null;
  const missingCount = ROSTER_SIZE - players.length;

  /** Why the lobby cannot be imported right now, or null when it can. */
  const importBlocked = !lcu.isConnected
    ? "Start the League client and sign in to import your lobby."
    : !activity.lobby
      ? "You are not in a lobby."
      : lobbyImport.toAdd.length === 0
        ? players.length >= ROSTER_SIZE
          ? "The roster is already full."
          : "Everyone in your lobby is already in the roster."
        : null;

  const generate = useCallback(() => {
    try {
      const next = generateSplits(players);
      setSplits(next);
      setIndex(0);
      setSwapCandidate(null);
    } catch (error) {
      toast({ title: "Cannot balance", description: error instanceof Error ? error.message : "Unknown error.", variant: "destructive" });
    }
  }, [players, toast]);

  const nextProposal = useCallback(() => {
    if (splits.length < 2) return;
    setIndex((current) => (current + 1) % splits.length);
    setSwapCandidate(null);
  }, [splits.length]);

  /** First click arms the swap, second click on the other side performs it. */
  const handleSwapClick = useCallback(
    (playerId: string) => {
      if (!split) return;
      if (!swapCandidate) {
        setSwapCandidate(playerId);
        return;
      }
      if (swapCandidate === playerId) {
        setSwapCandidate(null);
        return;
      }
      try {
        const swapped = swapPlayers(split, swapCandidate, playerId);
        setSplits((current) => current.map((s, i) => (i === index ? swapped : s)));
        setSwapCandidate(null);
      } catch (error) {
        toast({ title: "Cannot swap", description: error instanceof Error ? error.message : "Unknown error.", variant: "destructive" });
        setSwapCandidate(null);
      }
    },
    [index, split, swapCandidate, toast],
  );

  /** Pinning reads the side the player is on right now, so the pin means what it shows. */
  const toggleLock = useCallback(
    (playerId: string) => {
      const player = players.find((p) => p.id === playerId);
      if (!player) return;
      if (player.lockedTeam) {
        updatePlayer(playerId, { lockedTeam: undefined });
        return;
      }
      const team = split?.teams.find((t) => t.slots.some((s) => s.player.id === playerId));
      if (team) updatePlayer(playerId, { lockedTeam: team.teamId });
    },
    [players, split, updatePlayer],
  );

  const runImport = useCallback(async () => {
    setImporting(true);
    try {
      await importFromLobby();
    } finally {
      setImporting(false);
    }
  }, [importFromLobby]);

  const lookUpAll = useCallback(async () => {
    setLookingUpAll(true);
    try {
      await lookUpEveryone();
    } finally {
      setLookingUpAll(false);
    }
  }, [lookUpEveryone]);

  // The stored roster is the source of truth for ratings and roles, so a proposal built
  // before an edit would show stale numbers. Drop it rather than lie.
  const rosterSignature = useMemo(
    () => players.map((p) => `${p.id}:${p.rating}:${p.roles.join("/")}:${p.lockedTeam ?? ""}`).join("|"),
    [players],
  );
  const [signature, setSignature] = useState(rosterSignature);
  if (signature !== rosterSignature) {
    setSignature(rosterSignature);
    if (splits.length) {
      setSplits([]);
      setIndex(0);
      setSwapCandidate(null);
    }
  }

  if (!loaded) {
    return (
      <div className="flex h-64 items-center justify-center text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customs"
        description="Rate your ten players, let the balancer split them, then open the lobby."
        actions={
          <>
            <Button variant="outline" onClick={() => void lookUpAll()} disabled={lookingUpAll || players.length === 0}>
              {lookingUpAll ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              Look up ranks
            </Button>
            <Button onClick={generate} disabled={!isComplete} title={isComplete ? "Balance the two teams" : `Add ${missingCount} more player${missingCount === 1 ? "" : "s"}`}>
              <Scale className="h-4 w-4" />
              Generate teams
            </Button>
          </>
        }
      />

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {/* Roster */}
        <section className="rounded-xl border border-border bg-card/60 p-4">
          <div className="flex items-center justify-between gap-2 pb-3">
            <h2 className="font-display text-sm font-semibold tracking-tight">Roster</h2>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={() => void runImport()}
                disabled={!!importBlocked || importing}
                title={importBlocked ?? `Add the ${lobbyImport.toAdd.length} player${lobbyImport.toAdd.length === 1 ? "" : "s"} standing in your lobby`}
              >
                {importing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}
                Import from lobby{lobbyImport.toAdd.length > 0 ? ` (${lobbyImport.toAdd.length})` : ""}
              </Button>
              <span className="text-xs text-muted-foreground tnum">{players.length} / {ROSTER_SIZE}</span>
            </div>
          </div>

          {players.length === 0 ? (
            <EmptyState
              icon={Users}
              compact
              title="No players yet"
              description="Add the ten people playing tonight. A Riot ID is optional — it fetches their rank and lets the app invite them."
              action={
                <Button onClick={addPlayer}>
                  <Plus className="h-4 w-4" />
                  Add a player
                </Button>
              }
            />
          ) : (
            <div className="space-y-2">
              {players.map((player, i) => (
                <PlayerRow
                  key={player.id}
                  player={player}
                  index={i}
                  looking={lookingUp.includes(player.id)}
                  onChange={(patch) => updatePlayer(player.id, patch)}
                  onLookUp={() => void lookUpPlayer(player.id)}
                  onRemove={() => removePlayer(player.id)}
                />
              ))}
            </div>
          )}

          {players.length > 0 && players.length < ROSTER_SIZE && (
            <Button variant="outline" className="mt-3 w-full" onClick={addPlayer}>
              <Plus className="h-4 w-4" />
              Add a player ({missingCount} to go)
            </Button>
          )}
        </section>

        {/* Teams — pinned so they stay readable while the roster scrolls */}
        <section className="space-y-3 xl:sticky xl:top-0 xl:self-start">
          {split ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card/60 px-4 py-2.5">
                <div className="text-sm">
                  <span className="text-muted-foreground">Difference </span>
                  <span className="font-semibold tnum">{split.gap}</span>
                  <span className="text-muted-foreground"> · {split.autofills === 0 ? "everyone on a chosen role" : `${split.autofills} autofill${split.autofills === 1 ? "" : "s"}`}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground tnum">
                    {index + 1} / {splits.length}
                  </span>
                  <Button variant="outline" size="sm" onClick={nextProposal} disabled={splits.length < 2}>
                    <Shuffle className="h-3.5 w-3.5" />
                    Other proposal
                  </Button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {split.teams.map((team) => (
                  <TeamCard key={team.teamId} team={team} swapCandidate={swapCandidate} onSwapClick={handleSwapClick} onToggleLock={toggleLock} />
                ))}
              </div>

              {swapCandidate && <p className="px-1 text-xs text-primary">Pick a player on the other side to complete the swap.</p>}
            </>
          ) : (
            <div className="rounded-xl border border-border bg-card/60">
              <EmptyState
                icon={Scale}
                compact
                title={isComplete ? "Ready to balance" : `${missingCount} player${missingCount === 1 ? "" : "s"} to go`}
                description={
                  isComplete
                    ? "The balancer checks every possible split, keeps the closest one, and hands out roles inside it."
                    : "The generator needs exactly ten players."
                }
                action={
                  isComplete ? (
                    <Button onClick={generate}>
                      <Scale className="h-4 w-4" />
                      Generate teams
                    </Button>
                  ) : undefined
                }
              />
            </div>
          )}
        </section>
      </div>

      <LobbyPanel split={split} />
    </div>
  );
}
