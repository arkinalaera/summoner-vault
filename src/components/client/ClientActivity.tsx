import { useEffect, useMemo, useState } from "react";
import type { Account } from "@/types/account";
import type { LcuActivity, LcuChampSelectPlayer, LcuGameEnded, LcuLiveGame, LcuLobbyMember } from "@/types/lcu";
import { Ban, Check, Hourglass, Rocket, Skull, Square, Swords, Timer, Trophy, Users } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useLcu, useLcuActivity } from "@/state/lcu-context";
import { useAccounts } from "@/state/accounts-context";
import { useClient } from "@/state/client-context";
import { describeAutopilot } from "@/lib/automation";
import { getChampionById, getChampionIconUrl, getChampionMap, getProfileIconUrl } from "@/lib/ddragon";
import { queueLabel } from "@/lib/riot-api";
import { endOfGameToSummaries, findVaultAccount, matchLobbyMembers, phaseLabel } from "@/lib/lcu";
import { ROLE_LABEL } from "@/lib/stats";
import { formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Contextual card for the sidebar: what the signed-in account is doing right now
 * (lobby, queue, ready check, champion select, live game, post-game). Rendered only while
 * the League client is connected and something is happening.
 */

const POSITION_SHORT: Record<string, string> = { TOP: "Top", JUNGLE: "Jng", MIDDLE: "Mid", BOTTOM: "Bot", UTILITY: "Sup", FILL: "Fill", UNSELECTED: "" };

function positionLabel(position: string | undefined): string {
  if (!position) return "";
  const key = position.toUpperCase();
  return POSITION_SHORT[key] ?? ROLE_LABEL[key as keyof typeof ROLE_LABEL] ?? position;
}

function ChampionFace({ championId, size = 24, className, muted }: { championId: number; size?: number; className?: string; muted?: boolean }) {
  const champion = championId > 0 ? getChampionById(championId) : undefined;
  if (!champion) {
    return <span className={cn("inline-block shrink-0 rounded bg-elevated", className)} style={{ width: size, height: size }} aria-hidden />;
  }
  return <img src={getChampionIconUrl(champion.key)} alt={champion.name} title={champion.name} width={size} height={size} className={cn("shrink-0 rounded object-cover", muted && "opacity-60 grayscale", className)} loading="lazy" />;
}

function VaultBadge({ account }: { account: Account | undefined }) {
  if (!account) return null;
  return (
    <span className="shrink-0 rounded bg-primary/15 px-1 text-[9px] font-semibold uppercase tracking-wide text-primary" title={`${account.summonerName} is in your vault`}>
      Vault
    </span>
  );
}

/** Ticks once per second so queue timers and champ select countdowns stay live between events. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

// ---------------------------------------------------------------- lobby

function LobbyBlock({ activity, accounts }: { activity: LcuActivity; accounts: Account[] }) {
  const lobby = activity.lobby;
  if (!lobby) return <p className="text-[11px] text-muted-foreground">Waiting for the lobby…</p>;
  const matches = matchLobbyMembers(lobby, accounts);
  const inVault = matches.filter((m) => m.account).length;
  const title = lobby.isCustom ? `Custom · ${lobby.customName || queueLabel(0)}` : queueLabel(lobby.queueId, lobby.gameMode);

  const Member = ({ member, account }: { member: LcuLobbyMember; account?: Account }) => (
    <li className={cn("flex items-center gap-2 text-xs", member.isLocal && "font-medium text-foreground")}>
      {member.isBot ? (
        <ChampionFace championId={member.botChampionId} size={20} />
      ) : member.iconId ? (
        <img src={getProfileIconUrl(member.iconId)} alt="" className="h-5 w-5 shrink-0 rounded-full border border-border object-cover" loading="lazy" />
      ) : (
        <span className="h-5 w-5 shrink-0 rounded-full bg-elevated" aria-hidden />
      )}
      <span className="min-w-0 flex-1 truncate">{member.isBot ? `Bot${member.botDifficulty ? ` · ${member.botDifficulty.toLowerCase()}` : ""}` : member.name || "Player"}</span>
      {member.positions.length > 0 && <span className="shrink-0 text-[10px] text-muted-foreground">{member.positions.map(positionLabel).filter(Boolean).join("/")}</span>}
      {member.isLeader && <span className="shrink-0 text-[10px] text-brass" title="Lobby leader">★</span>}
      <VaultBadge account={account} />
    </li>
  );

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="truncate font-medium">{title}</span>
        <span className="shrink-0 text-muted-foreground">
          {matches.length}
          {lobby.maxLobbySize ? `/${lobby.maxLobbySize}` : ""}
          {inVault > 1 ? ` · ${inVault} in vault` : ""}
        </span>
      </div>
      {lobby.isCustom && (lobby.team100.length > 0 || lobby.team200.length > 0) ? (
        <div className="grid grid-cols-1 gap-2">
          {[
            { label: "Blue side", members: lobby.team100 },
            { label: "Red side", members: lobby.team200 },
          ].map((side) => (
            <div key={side.label}>
              <p className="eyebrow pb-1 text-[10px]">{side.label}</p>
              <ul className="space-y-1">
                {side.members.map((m, i) => (
                  <Member key={m.puuid || `${side.label}-${i}`} member={m} account={m.isBot ? undefined : findVaultAccount(accounts, m)} />
                ))}
                {side.members.length === 0 && <li className="text-[11px] text-muted-foreground">Empty</li>}
              </ul>
            </div>
          ))}
          {lobby.spectators.length > 0 && <p className="text-[11px] text-muted-foreground">{lobby.spectators.length} spectator{lobby.spectators.length === 1 ? "" : "s"}</p>}
        </div>
      ) : (
        <ul className="space-y-1">
          {matches.map(({ member, account }, i) => (
            <Member key={member.puuid || `${member.name}-${i}`} member={member} account={account} />
          ))}
        </ul>
      )}
      {activity.matchmaking?.isInQueue && <QueueLine activity={activity} />}
    </div>
  );
}

// ---------------------------------------------------------------- queue / ready check

function QueueLine({ activity }: { activity: LcuActivity }) {
  const search = activity.matchmaking;
  const now = useNow(!!search?.isInQueue);
  if (!search) return null;
  // timeInQueue arrives with every client tick; extrapolate between events so the timer never stalls
  const elapsed = Math.max(0, search.timeInQueue + (now - activity.updatedAt) / 1000);
  return (
    <div className="flex items-center gap-2 text-xs text-primary">
      <Timer className="h-3.5 w-3.5 animate-pulse" />
      <span className="font-medium tnum">{formatDuration(elapsed)}</span>
      {search.estimatedQueueTime > 0 && <span className="text-muted-foreground tnum">est. {formatDuration(search.estimatedQueueTime)}</span>}
    </div>
  );
}

function ReadyCheckBlock({ activity, autoAccept }: { activity: LcuActivity; autoAccept: boolean }) {
  const rc = activity.readyCheck;
  const accepted = rc?.playerResponse === "Accepted";
  return (
    <div className="space-y-1.5">
      <div className={cn("flex items-center gap-2 text-sm font-medium", accepted ? "text-win" : "text-warning")}>
        {accepted ? <Check className="h-4 w-4" /> : <Hourglass className="h-4 w-4 animate-pulse" />}
        {accepted ? "Match accepted" : "Match found"}
      </div>
      <p className="text-[11px] text-muted-foreground">
        {accepted ? "Waiting for the other players…" : autoAccept ? "Auto accept will take it." : "Accept it in the client."}
        {rc && rc.declinerCount > 0 && ` ${rc.declinerCount} declined.`}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- champ select

const CS_PHASE_LABEL: Record<string, string> = { PLANNING: "Planning", BAN_PICK: "Picks & bans", FINALIZATION: "Finalization", GAME_STARTING: "Game starting" };

function ChampSelectBlock({ activity, accounts }: { activity: LcuActivity; accounts: Account[] }) {
  const cs = activity.champSelect;
  const now = useNow(!!cs && !cs.isInfinite);
  if (!cs) return <p className="text-[11px] text-muted-foreground">Entering champion select…</p>;
  const remaining = cs.isInfinite ? null : Math.max(0, cs.timeLeftMs - (now - activity.updatedAt));
  const queue = cs.isCustom ? "Custom" : queueLabel(cs.queueId);

  const Ally = ({ p }: { p: LcuChampSelectPlayer }) => {
    const account = p.puuid || p.name ? findVaultAccount(accounts, { puuid: p.puuid, name: p.name }) : undefined;
    const champion = p.championId || p.pickIntent;
    return (
      <li className={cn("flex items-center gap-2 text-xs", p.isLocal && "font-medium text-foreground")}>
        <ChampionFace championId={champion} size={22} muted={!p.championId} />
        <span className="min-w-0 flex-1 truncate">{p.hidden ? "Ally" : p.name || (p.isLocal ? "You" : "Ally")}</span>
        {p.position && <span className="shrink-0 text-[10px] text-muted-foreground">{positionLabel(p.position)}</span>}
        {p.isLocal && <span className="shrink-0 rounded bg-win/15 px-1 text-[9px] font-semibold uppercase text-win">You</span>}
        {!p.isLocal && <VaultBadge account={account} />}
      </li>
    );
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="truncate font-medium">
          {CS_PHASE_LABEL[cs.phase] ?? cs.phase ?? "Champion select"} · {queue}
        </span>
        {remaining !== null && (
          <span className={cn("shrink-0 tnum", remaining < 10000 ? "text-loss" : "text-muted-foreground")}>
            <Timer className="mr-1 inline h-3 w-3" />
            {Math.ceil(remaining / 1000)}s
          </span>
        )}
      </div>
      {cs.localAction && (
        <p className="text-[11px] font-medium text-primary">{cs.localAction.type === "ban" ? "Your turn to ban" : cs.localAction.type === "pick" ? "Your turn to pick" : "Your turn"}</p>
      )}
      <ul className="space-y-1">
        {cs.myTeam.map((p) => (
          <Ally key={p.cellId} p={p} />
        ))}
      </ul>
      {(cs.theirTeam.some((p) => p.championId) || cs.bans.mine.length > 0 || cs.bans.theirs.length > 0) && (
        <div className="space-y-1.5 border-t border-border pt-2">
          {cs.theirTeam.some((p) => p.championId) && (
            <div className="flex items-center gap-1.5">
              <Swords className="h-3 w-3 shrink-0 text-loss" aria-label="Enemy picks" />
              {cs.theirTeam.map((p) => (
                <ChampionFace key={p.cellId} championId={p.championId} size={20} muted={!p.championId} />
              ))}
            </div>
          )}
          {(cs.bans.mine.length > 0 || cs.bans.theirs.length > 0) && (
            <div className="flex items-center gap-1.5">
              <Ban className="h-3 w-3 shrink-0 text-muted-foreground" aria-label="Bans" />
              {[...cs.bans.mine, ...cs.bans.theirs].map((id, i) => (
                <ChampionFace key={`${id}-${i}`} championId={id} size={18} muted className="rounded-full" />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- in game

function LiveGameBlock({ activity, live }: { activity: LcuActivity; live: LcuLiveGame | null }) {
  const now = useNow(true);
  const queue = activity.gameflow?.isCustom ? "Custom" : activity.gameflow?.queue ? queueLabel(activity.gameflow.queue.id, activity.gameflow.queue.gameMode) : phaseLabel(activity.phase);
  if (!live) {
    return (
      <div className="space-y-1">
        <p className="text-xs font-medium">{queue}</p>
        <p className="text-[11px] text-muted-foreground">{activity.gameflow?.gameClientRunning ? "Loading the game…" : "The game client is starting."}</p>
      </div>
    );
  }
  const gameTime = live.gameTime + (now - live.fetchedAt) / 1000;
  const me = live.players.find((p) => p.isActive);
  const order = live.players.filter((p) => p.team === "ORDER");
  const chaos = live.players.filter((p) => p.team === "CHAOS");
  const kills = (team: typeof order) => team.reduce((s, p) => s + p.kills, 0);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="truncate font-medium">{queue}</span>
        <span className="shrink-0 text-muted-foreground tnum">{formatDuration(gameTime)}</span>
      </div>
      {me && (
        <div className="flex items-center gap-2 rounded-md border border-border bg-background/40 px-2 py-1.5">
          <span className="min-w-0 flex-1 truncate text-xs font-medium">{me.championName || "You"}</span>
          <span className="text-xs font-semibold tnum">
            {me.kills} / <span className="text-loss">{me.deaths}</span> / {me.assists}
          </span>
          <span className="text-[11px] text-muted-foreground tnum">{me.creepScore} cs</span>
          <span className="text-[11px] text-muted-foreground tnum">lv {me.level}</span>
        </div>
      )}
      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
        <span className="tnum">
          <span className="text-info">Blue</span> {kills(order)}
        </span>
        <span className="tnum">
          {kills(chaos)} <span className="text-loss">Red</span>
        </span>
      </div>
      <div className="grid grid-cols-2 gap-1">
        {[order, chaos].map((team, ti) => (
          <ul key={ti} className="space-y-0.5">
            {team.map((p) => (
              <li key={p.riotId || `${ti}-${p.championName}`} className={cn("flex items-center gap-1 text-[11px]", p.isActive && "font-semibold text-foreground")}>
                {p.isDead ? <Skull className="h-3 w-3 shrink-0 text-muted-foreground" aria-label="Dead" /> : <span className="inline-block h-3 w-3 shrink-0" />}
                <span className="min-w-0 flex-1 truncate">{p.championName}</span>
                <span className="shrink-0 text-muted-foreground tnum">
                  {p.kills}/{p.deaths}/{p.assists}
                </span>
              </li>
            ))}
          </ul>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- post game

function PostGameBlock({ lastGame, activity, accounts }: { lastGame: LcuGameEnded | null; activity: LcuActivity; accounts: Account[] }) {
  const summary = useMemo(() => {
    if (!lastGame) return null;
    const localPuuid = lastGame.localPuuid || lastGame.eog.localPuuid;
    const list = endOfGameToSummaries(lastGame, localPuuid ? new Set([localPuuid]) : null, getChampionMap());
    return list[0] ?? null;
  }, [lastGame]);
  const sameGame = !!lastGame && (!activity.gameflow?.gameId || activity.gameflow.gameId === lastGame.eog.gameId);
  if (!summary || !sameGame) {
    return <p className="text-[11px] text-muted-foreground">Collecting the results…</p>;
  }
  const account = findVaultAccount(accounts, { puuid: summary.puuid });
  const mastery = lastGame?.mastery;
  return (
    <div className="space-y-1.5">
      <div className={cn("flex items-center gap-2 text-sm font-semibold", summary.remake ? "text-muted-foreground" : summary.win ? "text-win" : "text-loss")}>
        <Trophy className="h-4 w-4" />
        {summary.remake ? "Remake" : summary.win ? "Victory" : "Defeat"}
      </div>
      <div className="flex items-center gap-2 text-xs">
        <ChampionFace championId={summary.championId} size={24} />
        <span className="min-w-0 flex-1 truncate">{summary.champion}</span>
        <span className="font-semibold tnum">
          {summary.kills} / <span className="text-loss">{summary.deaths}</span> / {summary.assists}
        </span>
      </div>
      <p className="text-[11px] text-muted-foreground">
        {summary.queueLabel} · {formatDuration(summary.duration)}
        {mastery?.grade ? ` · Grade ${mastery.grade}` : ""}
        {mastery && mastery.pointsGained > 0 ? ` · +${mastery.pointsGained} mastery` : ""}
      </p>
      {account ? <p className="text-[11px] text-primary">Saved to {account.accountName || account.summonerName}.</p> : <p className="text-[11px] text-muted-foreground">Not a vault account — nothing saved.</p>}
    </div>
  );
}

// ---------------------------------------------------------------- autopilot

function AutopilotLine({ status, queueLabel: label, onStop }: { status: AutopilotStatus; queueLabel: string; onStop: () => void }) {
  const now = useNow(!!status.nextActionAt);
  const text = describeAutopilot(status, label, now);
  return (
    <div className="mb-2 flex items-center gap-2 rounded-md border border-primary/30 bg-primary/10 px-2 py-1.5 text-[11px]" data-testid="autopilot-line">
      <Rocket className="h-3.5 w-3.5 shrink-0 text-primary" />
      <span className="min-w-0 flex-1 truncate" title={text}>
        <span className="font-semibold text-primary">Autopilot</span>
        {text.slice("Autopilot".length)}
      </span>
      <button type="button" onClick={onStop} className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-medium text-loss hover:bg-loss/10" title="Stop the autopilot">
        <Square className="h-3 w-3" />
        Stop
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- card

export function ClientActivity({ autoAccept }: { autoAccept: boolean }) {
  const { isConnected, status } = useLcu();
  const { activity, live, lastGame } = useLcuActivity();
  const { accounts } = useAccounts();
  const client = useClient();
  const autopilot = client.autopilot.status;
  const phase = activity.phase;

  if (!isConnected || !status.loggedIn) return null;
  if (phase === "None" && !autopilot.active) return null;

  const queueName = client.autopilot.queues.find((q) => q.queueId === autopilot.queueId)?.label ?? "";
  let body: React.ReactNode;
  let icon = Users;
  switch (phase) {
    case "None":
      body = <p className="text-[11px] text-muted-foreground">Between games.</p>;
      break;
    case "Lobby":
      body = <LobbyBlock activity={activity} accounts={accounts} />;
      break;
    case "Matchmaking":
      icon = Timer;
      body = (
        <div className="space-y-2">
          <p className="text-xs font-medium">{activity.lobby ? (activity.lobby.isCustom ? "Custom" : queueLabel(activity.lobby.queueId, activity.lobby.gameMode)) : "Queue"}</p>
          <QueueLine activity={activity} />
        </div>
      );
      break;
    case "ReadyCheck":
      icon = Check;
      body = <ReadyCheckBlock activity={activity} autoAccept={autoAccept} />;
      break;
    case "ChampSelect":
      icon = Swords;
      body = <ChampSelectBlock activity={activity} accounts={accounts} />;
      break;
    case "GameStart":
    case "InProgress":
    case "Reconnect":
      icon = Swords;
      body = <LiveGameBlock activity={activity} live={live} />;
      break;
    case "WaitingForStats":
    case "PreEndOfGame":
    case "EndOfGame":
      icon = Trophy;
      body = <PostGameBlock lastGame={lastGame} activity={activity} accounts={accounts} />;
      break;
    default:
      body = <p className="text-[11px] text-muted-foreground">{phaseLabel(phase)}</p>;
  }
  const Icon = icon;

  return (
    <section className="mt-2 rounded-lg border border-primary/25 bg-primary/5 p-3" aria-live="polite" data-onboarding="client-activity">
      <div className="mb-2 flex items-center gap-2">
        <Icon className="h-3.5 w-3.5 text-primary" />
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="eyebrow cursor-default">{phaseLabel(phase)}</span>
          </TooltipTrigger>
          <TooltipContent side="right">Live from the League client</TooltipContent>
        </Tooltip>
      </div>
      {autopilot.active && <AutopilotLine status={autopilot} queueLabel={queueName} onStop={() => void client.stopAutopilot()} />}
      {body}
    </section>
  );
}
