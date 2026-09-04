# Summoner Vault — intégration League Client (LCU) : design

Date : 2026-08-28 · Statut : validé en autonomie (consigne `/goal`) · Portée : couche LCU Electron + renderer.

## 1. Ce que permet la LCU API (synthèse des recherches)

**Connexion** (local uniquement, `https://127.0.0.1:<port>`)

| Élément | Détail vérifié | Source |
|---|---|---|
| Découverte | `lockfile` dans le dossier d'installation (`LeagueClient:<pid>:<port>:<password>:https`) ou ligne de commande de `LeagueClientUx.exe` (`--app-port=`, `--remoting-auth-token=`, `--app-pid=`) | Hextech Docs, league-connect |
| Auth | HTTP Basic `riot:<password>`, mot de passe régénéré à chaque lancement | Hextech Docs |
| TLS | certificat auto-signé émis par « LoL Game Engineering Certificate Authority » (`riotgames.pem`, valide jusqu'en 2043) | developer.riotgames.com |
| Événements | WebSocket `wss://127.0.0.1:<port>/` sous-protocole `wamp` ; `[5,"OnJsonApiEvent_<chemin avec / → _>"]` pour s'abonner ; messages `[8, evt, {data, eventType: Create|Update|Delete, uri}]` | Hextech Docs (websocket) |
| Schéma | 1 313 chemins dans le swagger communautaire (dysolix/hasagi-types, généré depuis `/help`) | swagger.json |

**Statut officiel**

- Riot : « This service is **not officially supported** for use with third party applications. We provide no guarantees of full documentation, service uptime, or change communication. » Il faut déclarer l'usage (nouvelle application ou note sur l'application existante) sur le Developer Portal. Les joueurs en **Corée** ne sont pas autorisés à utiliser des applications LCU (politique 2019, toujours en vigueur sur le support DevRel).
- Vanguard (FAQ Riot) : « Apps developed using the LCU and in-game APIs are still expected to work » ; la lecture mémoire est interdite ; aucune liste blanche.
- Règles communautaires (Hextech / dysolix) : pas d'interaction boutique, chat, authentification ; ne pas automatiser ce que Riot ne veut pas (ready check, picks/bans) ; ne pas exposer les données que Riot cache (noms en champ select classé → `nameVisibilityType`) ; enregistrer l'application.
- **Officiel et documenté** : Live Client Data API (`https://127.0.0.1:2999/liveclientdata/*`) — données de la partie en cours, même certificat racine.

**Capacités utiles pour Summoner Vault** (chemins vérifiés dans le swagger)

| Domaine | Endpoints | Données |
|---|---|---|
| Identité | `GET /lol-summoner/v1/current-summoner`, `GET /riotclient/region-locale`, `GET /lol-login/v1/session` | gameName/tagLine/puuid/niveau/icône, région, état de connexion |
| Gameflow | `GET /lol-gameflow/v1/gameflow-phase`, `GET /lol-gameflow/v1/session` (+ événements) | phase (`None, Lobby, Matchmaking, ReadyCheck, ChampSelect, GameStart, InProgress, Reconnect, WaitingForStats, PreEndOfGame, EndOfGame, …`), file, `gameId`, `isCustomGame`, `map.platformId`, `gameClient.running` |
| Lobby | `GET /lol-lobby/v2/lobby`, `/members`, `/received-invitations` | membres (puuid, nom, niveau, icône, rôles, équipe custom, bots), config custom (`customTeam100/200`, nom, `pickType`) |
| File / ready check | `GET /lol-matchmaking/v1/search`, `GET /lol-matchmaking/v1/ready-check` | état de recherche, temps en file, réponse locale |
| Champ select | `GET /lol-champ-select/v1/session` | phase du timer, `myTeam`/`theirTeam` (cellId, championId, pick intent, position, puuid, `nameVisibilityType`), bans, actions |
| Fin de partie | `GET /lol-end-of-game/v1/eog-stats-block`, `/champion-mastery-updates`, `GET /lol-ranked/v1/current-ranked-stats` | stats complètes des 10 joueurs (dictionnaire `CHAMPIONS_KILLED`, `NUM_DEATHS`, …), résultat, durée, file, **parties custom incluses** ; grade/points de maîtrise ; rang/LP/decay immédiats |
| Historique | `GET /lol-match-history/v1/products/lol/{puuid}/matches?begIndex&endIndex`, `GET /lol-match-history/v1/games/{gameId}` | format proche de match-v4/v5 (`participants[].stats`, `participantIdentities[].player.puuid/gameName/tagLine`), customs inclus |
| Rang / maîtrise d'un joueur | `GET /lol-ranked/v1/ranked-stats/{puuid}`, `GET /lol-summoner/v2/summoners/puuid/{puuid}`, `GET /lol-summoner/v1/alias/lookup?gameName&tagLine`, `POST /lol-champion-mastery/v1/{puuid}/champion-mastery/top` | même région que le client uniquement |
| Client Riot | `POST /riotclient/kill-and-restart-ux`, `POST /riotclient/ux-show`, `GET /lol-patch/v1/products/league_of_legends/state` | redémarrage propre de l'UX, afficher le client, état du patch |
| En jeu (officiel) | `GET /liveclientdata/gamestats`, `/playerlist`, `/activeplayername` | temps de jeu, K/D/A, CS, niveau, champions des 10 joueurs |

**Contraintes de compatibilité** : `wmic` est déprécié (absent par défaut sur Windows 11 24H2+ — présent sur cette machine mais à ne plus considérer comme acquis) → PowerShell `Get-CimInstance Win32_Process` en priorité, `lockfile` en premier, `wmic` en dernier recours. Les champs changent sans préavis (`summonerName` → `gameName`/`tagLine`, `riotIdGameName`) → tous les champs sont optionnels côté normalisation.

## 2. État existant dans Summoner Vault

| Existant | Constat |
|---|---|
| `ReadyCheckService` | découverte des identifiants via `wmic` toutes les 5 s, polling ready-check 4 s, `current-summoner` toutes les 10 s → statut client + decay uniquement quand le compte change |
| `ChampionSelectService` | même découverte `wmic` dupliquée, polling 1 s de la session champ select |
| `client-refresh.cjs` | tue le processus GPU (`taskkill`) pour rafraîchir l'UX |
| `login-manager.cjs` | ferme les clients, relance, tape les identifiants ; aucune confirmation de la connexion |
| Renderer | `ClientStatusPayload` (client ouvert / connecté / compte) ; rien sur le gameflow, le lobby, la partie en cours ou la fin de partie ; stats uniquement via Riot API (clé requise, customs invisibles) |

## 3. Fonctionnalités — évaluation et décision

| Fonctionnalité | Valeur | Faisabilité | Stabilité | Risque non-officiel | Complexité | Décision |
|---|---|---|---|---|---|---|
| Couche de connexion partagée (lockfile → PowerShell → wmic, TLS avec CA Riot + repli, WebSocket + reconnexion, un seul point de vérité) | Haute | Haute | Haute (protocole stable depuis 2018) | Faible | Moyenne | ✅ |
| Identification instantanée du joueur connecté + région/plateforme (événements) | Haute | Haute | Haute | Faible | Faible | ✅ |
| Suivi du gameflow (phase, file, gameId, partie custom, temps en file, ready check) | Haute | Haute | Haute | Faible | Faible | ✅ |
| Lobby : participants, équipes custom, bots, correspondance avec le coffre | Haute (customs) | Haute | Haute | Faible (lecture) | Moyenne | ✅ |
| Champ select : picks/rôles/bans (noms masqués respectés) | Moyenne | Haute | Moyenne (champs mouvants) | Faible (lecture) | Moyenne | ✅ |
| Capture de fin de partie → `MatchSummary` immédiat (customs inclus) pour tous les comptes du coffre présents, LP/rang/decay immédiats, grade de maîtrise, toast + notification | Très haute | Haute | Moyenne (bloc eog ancien mais stable) | Faible (lecture) | Élevée | ✅ |
| Synchro de secours via LCU quand la clé Riot échoue (rang, niveau, icône, puuid) — comptes de la même région | Haute | Haute | Moyenne | Faible | Moyenne | ✅ |
| Historique via LCU (secours + customs) | Haute | Haute | Moyenne | Faible | Moyenne | ✅ |
| Widget « en jeu » via Live Client Data API (officielle) | Moyenne | Haute | Haute | Nul (officiel) | Faible | ✅ |
| Ajouter au coffre / pré-remplir le formulaire depuis le compte connecté | Haute | Haute | Haute | Faible | Faible | ✅ |
| Confirmation de la connexion one-click (le bon compte s'est connecté) | Haute | Haute | Haute | Faible | Faible | ✅ |
| Redémarrage propre de l'UX (`kill-and-restart-ux`), « Afficher le client » | Moyenne | Haute | Haute | Faible | Faible | ✅ |
| Garde Corée (désactivation des fonctions LCU si `region === KR`) | Conformité | Haute | — | — | Faible | ✅ |
| Auto accept / auto pick-ban plus réactifs via événements (logique existante conservée) | Moyenne | Haute | — | Existant (déjà signalé) | Faible | ✅ (branchement uniquement) |
| Actions d'écriture sur le lobby (créer une custom, inviter, lancer la file, bots) | Moyenne | Haute | Moyenne | Moyen (automatisation) | Moyenne | ⏭ écarté v1 |
| Liste d'amis / présence (`/lol-chat/v1/friends`) | Faible | Haute | Moyenne | Moyen (« pas de chat ») | Faible | ✖ |
| Portefeuille RP/BE, butin (`/lol-inventory`, `/lol-loot`) | Faible | Haute | Moyenne | Moyen (boutique) | Faible | ✖ |
| Honor automatique, spectate, replays | Faible | Haute | Moyenne | Moyen | Moyenne | ✖ |
| Sur-automatisation (dodge, accept/decline auto d'invitations) | Faible | — | — | Élevé | — | ✖ |

## 4. Architecture

### Electron (main)

```
electron/lcu/
  credentials.cjs   découverte : lockfile (chemins dérivés de leaguePath + défauts) → PowerShell CIM → wmic → ps (mac/linux)
                    parseLockfile(), parseCommandLine() purs et testés ; vérification que le pid vit
  transport.cjs     LcuHttp.request({method,path,body,timeout}) — agent TLS avec riotgames.pem (chaîne validée, nom d'hôte ignoré),
                    repli agent non vérifié sur erreur TLS (journalisé une fois) ; LcuError{status, body}
  socket.cjs        LcuSocket (ws, sous-protocole wamp) : subscribe(path), événements typés, ping, fermeture
  connection.cjs    LcuConnection (EventEmitter) : machine d'état disconnected → connecting → connected,
                    polling des identifiants avec backoff quand déconnecté, ré-abonnements après reconnexion,
                    request() / subscribe() pour tous les services, getState()
  normalize.cjs     fonctions pures (testées) : summonerSummary, gameflowSummary, lobbySummary, champSelectSummary,
                    readyCheckSummary, queueSummary, rankedSummary, endOfGameSummary, liveGameSummary, régions/plateformes
  session.cjs       SessionWatcher : summoner courant, région, plateforme, état login, patch → 'status'
  activity.cjs      ActivityWatcher : phase, session gameflow, lobby, champ select, file, ready check → 'activity' (throttlé)
  end-of-game.cjs   EndOfGameWatcher : à EndOfGame (ou événement eog) → eog-stats-block (retries), ranked stats, mastery updates → 'game-ended'
  live-game.cjs     LiveGameWatcher : polling 127.0.0.1:2999 pendant InProgress (10 s) → 'live'
  index.cjs         createLcu({getLeaguePath, getSettings, send}) : instancie tout, enregistre les canaux IPC, expose la connexion aux services existants
  riotgames.pem     certificat racine Riot (téléchargé depuis static.developer.riotgames.com)
```

`ReadyCheckService` et `ChampionSelectService` gardent leur logique mais consomment `connection.request()` et se réveillent sur les événements WebSocket (`/lol-matchmaking/v1/ready-check`, `/lol-champ-select/v1/session`) en plus de leur polling. `client-refresh.cjs` tente `POST /riotclient/kill-and-restart-ux` avant l'ancien repli `taskkill`.

Canaux IPC ajoutés (préfixe `lcu:`) : `status:get` + push `status`, `activity:get` + push `activity`, `live:get` + push `live`, push `game-ended` + `last-game:get`, `summoner:lookup`, `ranked-stats:get`, `match-history:get`, `mastery:get`, `client:show`, `client:restart-ux`, `settings:get/set`. Les canaux existants (`lol:client-status`, …) restent et reçoivent un sur-ensemble.

Réglages persistés (`settings.json › lcu`) : `captureGames` (défaut on), `liveGame` (défaut on), `notifyGameEnd` (défaut on).

### Renderer

```
src/types/lcu.ts            types des charges utiles (LcuStatus, LcuActivity, LobbySummary, ChampSelectSummary, EndOfGameSummary, LiveGameSummary, LcuRankedSummary, LcuMatch)
src/lib/lcu.ts (+tests)     purs : endOfGameToSummaries(eog, puuids, platform) → MatchSummary[] ; lcuMatchToSummary(game, puuid) ;
                            rankedToRiotData() ; phaseLabel() ; matchVaultMembers() ; lcuRegionToRegion() ; canUseLcuFor(account, region)
src/state/lcu-context.tsx   LcuProvider : status, activity, live, lastGame, settings ; actions (show client, restart UX, toggles)
src/state/accounts-context  onGameEnded → écrit les MatchSummary dans les caches, met à jour rang/LP/decay/lastPlayedAt, toast, planifie une synchro Riot ;
                            syncAccount : repli LCU ; loadStats : repli LCU (historique) ; loginAccount : confirmation via statut
src/components/client/ClientActivity.tsx   carte contextuelle (rail) : lobby / file / champ select / en jeu / fin de partie
src/components/account/AccountDialog.tsx   « Use the signed-in account » (Riot ID + région + icône, puuid)
src/components/layout/Sidebar.tsx          état de connexion LCU, région, « Add to vault », activité
src/pages/SettingsPage.tsx                 section « League client » : capture, widget en jeu, notifications, diagnostics (source, région, WS, dernier erreur), afficher le client
src/components/stats/MatchList.tsx         badge « client » pour les matchs capturés (source = lcu)
```

### Flux de données

1. Découverte → connexion HTTPS → `current-summoner` + `region-locale` → WebSocket → abonnements → `status` poussé au renderer.
2. Événements gameflow/lobby/champ-select/matchmaking → `activity` (throttle 250 ms) → carte contextuelle.
3. `InProgress` → polling Live Client Data → `live`.
4. `EndOfGame` → `eog-stats-block` (jusqu'à 8 essais / 20 s) + `current-ranked-stats` + `champion-mastery-updates` → `game-ended` → renderer : `MatchSummary` pour chaque compte du coffre présent (id `<PLATFORM>_<gameId>`, aligné sur match-v5 pour dédupliquer), rang/LP/decay immédiats, toast/notification, synchro Riot différée (90 s) pour les données faisant autorité.
5. Client absent : l'app fonctionne comme aujourd'hui ; les repli LCU ne s'activent que si `status.state === "connected"` et région compatible.

### Gestion d'erreurs

- 401 → identifiants périmés → redécouverte immédiate. `ECONNREFUSED`/fermeture WS → état `disconnected`, backoff 1 s → 10 s. 404 sur eog → retry. Erreur TLS avec CA → repli non vérifié (journalisé). Aucune erreur LCU n'est affichée comme bloquante ; diagnostics dans Settings.
- Région KR → `status.state = "restricted"`, fonctions LCU désactivées avec message.

### Tests

- vitest : `electron/lcu/credentials.test.ts` (parsing lockfile / ligne de commande), `electron/lcu/normalize.test.ts` (résumés), `src/lib/lcu.test.ts` (conversion eog → MatchSummary, historique LCU → MatchSummary, régions, correspondance coffre).
- Bout en bout : `scripts/lcu-mock-server.cjs` (HTTPS + WebSocket WAMP, scénarios lobby → champ select → in game → end of game) piloté par `scripts/screenshot-lcu.cjs` via `SV_LCU_LOCKFILE`, captures d'écran des états.

## 5. Hors périmètre

Aucune nouvelle automatisation (lobby, invitations, file, honor). Pas de lecture chat/boutique/butin. Pas de refonte de `login-manager.cjs`.

## 5 bis. Correctif « Connecté → not signed in » (bug #1, conservé)

- `electron/lcu/connection.cjs` : le dispatcher ne livre plus les URI **enfants** (`/lol-summoner/v1/current-summoner/jwt`, émis périodiquement) au gestionnaire du parent — correspondance exacte, abonnement « préfixe » opt-in.
- `electron/lcu/session.cjs` : les charges partielles sont vérifiées par un GET au lieu de déconnecter ; réessai après `SUCCEEDED` et réconciliation périodique (20 s / 60 s).

## 5 ter. Connexion silencieuse — implémentée puis retirée

Une connexion silencieuse (API du Riot Client + restauration de la session « Rester connecté » `RiotGamesPrivateSettings.yaml`) a été ajoutée puis **retirée à la demande de l'utilisateur** (« cela ne fonctionne pas »). Le login est revenu exactement à la 2.0.0 (relance du Riot Client + saisie). Détail du retrait : rapport § 8 ter.

## 6. Validation (2026-08-28)

- `npm test` : 117 tests dont `electron/lcu/connection.test.ts` (connexion, événements, capture de fin de partie, reconnexion après redémarrage, restriction Corée) contre `scripts/lcu-mock.cjs`.
- `npm run smoke:lcu` : 34 vérifications bout-en-bout dans Electron (rail, lobby custom, file, ready check avec auto accept, champ select avec auto pick, scoreboard live, fin de partie → match capturé pour 3 comptes du coffre + rang mis à jour, historique « From client », diagnostics, ajout depuis le client, client fermé).
- `node scripts/lcu-probe.cjs` contre le **vrai** client (lecture seule) : lockfile détecté, TLS **vérifié** avec `riotgames.pem` (aucun repli), région/locale, summoner, phase, stats classées, WebSocket WAMP avec événements.
- Correction collatérale : le cache de matchs est désormais indexé par `matchId|puuid` (deux comptes du coffre dans la même partie s'écrasaient).
