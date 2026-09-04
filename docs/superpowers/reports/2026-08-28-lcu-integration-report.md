# Summoner Vault — intégration League Client (LCU) : rapport

Date : 2026-08-28 · Version de base : 2.0.0 (`d2c378b`) · Travail non commité au moment du rapport.

## 1. Résumé

Summoner Vault dialogue désormais avec le client League of Legends à travers une couche dédiée
(`electron/lcu/`) : détection automatique du client (lockfile puis processus), transport HTTPS épinglé
sur le certificat racine Riot, WebSocket WAMP pour les événements, machine d'état avec reconnexion, et
quatre observateurs (session, activité, fin de partie, partie en cours). Le renderer en tire :
identification du compte connecté (+ ajout au coffre en un clic, confirmation de la connexion one-click),
une carte d'activité en direct (lobby, file, ready check, champ select, scoreboard en jeu, résultat),
la **capture automatique de chaque partie terminée** — parties custom incluses, pour tous les comptes
du coffre présents, avec rang/LP/decay mis à jour immédiatement — et des replis via le client quand la
clé Riot échoue (rang, niveau, icône, historique, maîtrises). L'application fonctionne exactement comme
avant quand League n'est pas lancé.

Vérifications : 117 tests vitest (dont une intégration contre un faux client), 34 contrôles bout-en-bout
dans Electron, et une sonde en lecture seule contre le **vrai** client (TLS vérifié, région, summoner,
événements).

## 2. Ce que permet la LCU API

### 2.1 Mécanique de connexion (vérifiée)

| Élément | Détail |
|---|---|
| Découverte | `lockfile` dans le dossier d'installation : `LeagueClient:<pid>:<port>:<password>:https` ; sinon ligne de commande de `LeagueClientUx.exe` (`--app-port`, `--remoting-auth-token`, `--app-pid`) via PowerShell `Get-CimInstance Win32_Process` (wmic est déprécié, absent par défaut sur Windows 11 24H2+) |
| Authentification | HTTP Basic `riot:<password>` ; le mot de passe change à chaque lancement |
| TLS | certificat émis par « LoL Game Engineering Certificate Authority » (`riotgames.pem`, valide jusqu'en 2043) ; validation de chaîne possible en ignorant le nom d'hôte (127.0.0.1) — **confirmé sur le vrai client** |
| Événements | `wss://127.0.0.1:<port>/` sous-protocole `wamp` ; `[5,"OnJsonApiEvent_lol-gameflow_v1_gameflow-phase"]` pour s'abonner à un chemin (`/` → `_`), `[6,…]` pour se désabonner, réception `[8, nom, {data, eventType: Create|Update|Delete, uri}]` |
| Schéma | 1 313 chemins dans le swagger communautaire généré depuis `/help` (dysolix/hasagi-types) ; `/swagger/v3/openapi.json` sur le client |

### 2.2 Statut officiel, stabilité, contraintes

- **Non supporté officiellement** : Riot indique que la League Client API « is not officially supported for use with third party applications » sans garantie de documentation, de disponibilité ni de communication des changements. L'usage doit être déclaré sur le Developer Portal (nouvelle application ou note sur l'application existante).
- **Corée** : Riot n'autorise pas les joueurs coréens à utiliser des applications LCU (politique de janvier 2019, toujours affichée par le support DevRel). L'intégration se désactive quand `region-locale.region === "KR"`.
- **Vanguard** : « Apps developed using the LCU and in-game APIs are still expected to work » ; seule la lecture mémoire est prohibée ; aucune liste blanche.
- **Règles communautaires** (Hextech Docs / dysolix) : ne pas toucher à la boutique, au chat, à l'authentification ; ne pas automatiser ce que Riot ne veut pas (ready check, picks/bans) ; ne pas exposer ce que Riot masque (noms en champ select classé, champ `nameVisibilityType`) ; enregistrer l'application.
- **Politique 2025** : bannissement du suivi des ultimes ennemis (mars 2025) et obligation d'anonymiser les adversaires en champ select classé (« Ally #1 »).
- **Stabilité** : les chemins des plugins utilisés (`lol-gameflow`, `lol-lobby/v2`, `lol-champ-select/v1`, `lol-end-of-game/v1`, `lol-match-history/v1`, `lol-summoner`, `lol-ranked/v1`, `riotclient`) sont stables depuis des années, mais les **champs** bougent (`summonerName` → `gameName`/`tagLine`, `riotIdGameName`). Toute la normalisation traite chaque champ comme optionnel.
- **Local uniquement** : 127.0.0.1, mot de passe éphémère, certificat auto-signé ; rien ne quitte la machine.
- **Officiel** : la Live Client Data API (`https://127.0.0.1:2999/liveclientdata/*`) est documentée par Riot et partage le même certificat racine.

### 2.3 Capacités par domaine (chemins vérifiés dans le swagger)

| Domaine | Endpoints | Utilisation dans Summoner Vault |
|---|---|---|
| Identité | `GET /lol-summoner/v1/current-summoner`, `GET /riotclient/region-locale`, `GET /lol-login/v1/session`, `GET /lol-patch/v1/products/league_of_legends/state` | statut du rail, région/plateforme, état du patch |
| Gameflow | `GET /lol-gameflow/v1/gameflow-phase`, `GET /lol-gameflow/v1/session` + événements | phase, file, `gameId`, custom, `map.platformId` |
| Lobby | `GET /lol-lobby/v2/lobby` (+ `/members`, `/received-invitations`) | membres, équipes custom, bots, correspondance coffre |
| File / ready check | `GET /lol-matchmaking/v1/search`, `GET /lol-matchmaking/v1/ready-check`, `POST …/accept` | timer de file, ready check, auto accept (existant) |
| Champ select | `GET /lol-champ-select/v1/session`, `PATCH …/actions/{id}`, `POST …/complete`, `PATCH …/my-selection` | carte champ select (noms masqués respectés), auto pick/ban (existant) |
| Fin de partie | `GET /lol-end-of-game/v1/eog-stats-block`, `GET /lol-end-of-game/v1/champion-mastery-updates`, `GET /lol-ranked/v1/current-ranked-stats` | capture des 10 joueurs, grade/points de maîtrise, rang/LP/decay immédiats |
| Historique | `GET /lol-match-history/v1/products/lol/{puuid}/matches`, `GET /lol-match-history/v1/games/{gameId}` | « From client », repli sans clé API, customs inclus |
| Joueur quelconque (même région) | `GET /lol-summoner/v1/alias/lookup`, `GET /lol-summoner/v2/summoners/puuid/{puuid}`, `GET /lol-ranked/v1/ranked-stats/{puuid}`, `POST /lol-champion-mastery/v1/{puuid}/champion-mastery/top` | synchro de secours, ajout de compte sans clé |
| Client Riot | `POST /riotclient/kill-and-restart-ux`, `POST /riotclient/ux-show` | redémarrage propre de l'UX (remplace le kill du processus GPU), afficher le client |
| En jeu (officiel) | `GET /liveclientdata/gamestats`, `/playerlist`, `/activeplayername` | scoreboard live |
| Disponibles, non utilisés | `/lol-chat/v1/friends`, `/lol-inventory/v1/wallet`, `/lol-loot/v1/player-loot`, `/lol-honor-v2/v1/ballot`, `/lol-spectator/v1/spectate/launch`, `/lol-replays/v1/rofls/{gameId}/download`, `/lol-perks/v1/pages`, `/lol-lobby/v2/lobby/invitations` (POST), `/lol-lobby/v2/lobby/matchmaking/search` (POST), `/lol-lobby/v1/lobby/custom/bots` (POST) | voir § 6 |

## 3. Sources utilisées

- Hextech Docs — Getting started with the LCU API : https://hextechdocs.dev/getting-started-with-the-lcu-api/
- Hextech Docs — Getting started with the LCU websocket : https://hextechdocs.dev/getting-started-with-the-lcu-websocket/
- Riot Developer Portal — League of Legends (Game Client API / Live Client Data API, statut de la League Client API, certificat) : https://developer.riotgames.com/docs/lol et https://static.developer.riotgames.com/docs/lol/riotgames.pem
- Riot DevRel — Changes to the LCU API Policy (2019, Corée, déclaration) : https://www.riotgames.com/en/DevRel/changes-to-the-lcu-api-policy
- Riot DevRel — Vanguard FAQ for Third Party Applications : https://www.riotgames.com/en/DevRel/vanguard-faq
- Riot Developer Relations — League of Legends policies (support) : https://support-developer.riotgames.com/hc/en-us/articles/22698698001939-League-of-Legends
- Riot DevRel (X, juillet 2024) — historique des parties custom accessible uniquement via clients RSO, pas via clé produit : https://x.com/RiotGamesDevRel/status/1813983125376016853
- riot-api-libraries — LCU : https://riot-api-libraries.readthedocs.io/en/latest/lcu.html
- dysolix — swagger LCU (`swagger.json`, 1 313 chemins) et Swagger UI : https://github.com/dysolix/hasagi-types · https://swagger.dysolix.dev/lcu/
- dysolix/hasagi-extended (événements sémantiques usuels) : https://github.com/dysolix/hasagi-extended
- league-connect (découverte via PowerShell/wmic/ps, agent TLS, WebSocket) : https://github.com/junlarsen/league-connect
- Structure du bloc de fin de partie : https://gist.github.com/xadamxk/8b3c795d98773d0879eb1b02742bee0e
- Structure de la session de champ select : https://gist.github.com/xadamxk/8cb5d21d24bb78d63c5241e97087bb23
- Structure du lobby (LeagueCustomLobby) : https://github.com/XHXIAIEIN/LeagueCustomLobby/wiki/lol-lobby
- Overwolf — League launcher events (phases, champ select, lobby) : https://dev.overwolf.com/ow-native/live-game-data-gep/supported-games/league-of-legends-launcher/
- Synthèse des règles 2025-2026 pour les applications tierces : https://buildzcrank.com/en/blog/riot-api-and-third-party-apps-what-is-allowed/

## 4. Comparaison avec l'existant

| Avant | Après |
|---|---|
| Deux services découvraient les identifiants chacun de leur côté via `wmic` toutes les 5 s, TLS non vérifié, polling pur (ready check 4 s, champ select 1 s, compte connecté 10 s) | une connexion partagée (lockfile → PowerShell → wmic → ps), TLS épinglé sur le certificat Riot avec repli journalisé, événements WebSocket + polling de sécurité, reconnexion avec backoff, vérification que le processus vit |
| Statut : client ouvert / connecté / compte (avec 10 s de latence) | statut instantané + région/plateforme + état du patch + phase ; `lol:client-status` conservé (sur-ensemble) |
| Aucune notion de gameflow, lobby, champ select, partie, fin de partie | carte d'activité en direct dans le rail ; capture des parties ; scoreboard live |
| Stats uniquement via la Riot API (clé requise ; customs invisibles ; 30 min de TTL) | capture immédiate de chaque partie (customs incluses) ; « From client » ; replis rang/niveau/icône/maîtrises/historique via le client |
| Connexion one-click sans confirmation | confirmation du compte réellement connecté (ou avertissement si ce n'est pas le bon), puuid adopté, synchro déclenchée |
| Rafraîchissement du client par kill du processus GPU (`wmic` + `taskkill`) | `POST /riotclient/kill-and-restart-ux`, ancien mécanisme en repli |
| Cache de matchs indexé par `matchId` | indexé par `matchId|puuid` — deux comptes du coffre dans la même partie ne s'écrasent plus |

## 5. Fonctionnalités ajoutées

| Fonctionnalité | Valeur | Stabilité / risque | Où |
|---|---|---|---|
| Couche de connexion LCU (découverte, TLS, WS, état, reconnexion, garde Corée) | Haute | protocole stable ; API non supportée | `electron/lcu/credentials.cjs`, `transport.cjs`, `socket.cjs`, `connection.cjs` |
| Identification instantanée du compte connecté, région, plateforme, patch | Haute | faible | `electron/lcu/session.cjs`, rail |
| Suivi du gameflow : phase, file (timer + estimation), ready check, lobby (custom : équipes, bots), champ select (picks, rôles, bans, tour local, noms masqués respectés) | Haute | champs mouvants → tout optionnel | `electron/lcu/activity.cjs`, `normalize.cjs`, `src/components/client/ClientActivity.tsx` |
| Capture de fin de partie → `MatchSummary` pour chaque compte du coffre (id `<PLATFORM>_<gameId>` aligné sur match-v5), rang/LP/decay immédiats, grade de maîtrise, un toast + notification par partie, synchro Riot différée (90 s) | Très haute | bloc eog ancien mais stable ; multi-kills approximés (seul le plus grand est fourni) | `electron/lcu/end-of-game.cjs`, `src/lib/lcu.ts`, `accounts-context.tsx` |
| Scoreboard en jeu (Live Client Data API officielle, 10 s) | Moyenne | officiel | `electron/lcu/live-game.cjs` |
| Synchro de secours via le client (rang, niveau, icône, puuid) quand la Riot API échoue ; ajout de compte vérifié via le client | Haute | même région requise | `accounts-context.tsx` (`syncFromClient`), `AccountDialog.tsx` |
| Historique via le client (« From client », repli automatique), maîtrises | Haute (customs, sans clé) | `/lol-match-history` peut refuser un profil privé d'un autre joueur | `accounts-context.tsx` (`loadStatsFromClient`), `AccountDetails.tsx` |
| « Add … to the vault » et « Use the signed-in account » (Riot ID, région, icône, niveau, puuid pré-remplis) | Haute | faible | `Sidebar.tsx`, `AccountsPage.tsx`, `AccountDialog.tsx` |
| Confirmation de la connexion one-click | Haute | faible | `accounts-context.tsx` |
| Auto accept / auto pick-ban branchés sur les événements (réaction immédiate) — logique inchangée | Moyenne | risque existant, non étendu | `electron/services/ready-check.cjs`, `champion-select.cjs` |
| Redémarrage propre de l'UX, « Show the client window » | Moyenne | faible | `client-refresh.cjs`, `lcu/index.cjs` |
| Réglages : capture des parties, scoreboard, notifications de résultat ; diagnostics (source, port, région, WS, TLS, erreur, patch) | Moyenne | — | `SettingsPage.tsx` |
| Badge « Client » sur les matchs capturés, mention « From client » | Faible | — | `MatchList.tsx`, `AccountDetails.tsx` |
| Outils : faux client (`scripts/lcu-mock.cjs`), scénario bout-en-bout (`smoke:lcu`), sonde lecture seule (`lcu:probe`), contrôle réel (`smoke:real`) | — | — | `scripts/` |

## 6. Fonctionnalités écartées et pourquoi

| Idée | Raison |
|---|---|
| Actions d'écriture sur le lobby (créer une custom, inviter des comptes du coffre, lancer la file, ajouter des bots, « play again ») | automatisation supplémentaire côté client : valeur moyenne pour un gestionnaire de comptes, risque politique (Riot : « don't automate anything Riot doesn't want you to ») ; à reconsidérer si l'usage custom se confirme |
| Liste d'amis / présence (`/lol-chat/v1/friends`, hovercard) | règle « no interacting with chat » et données personnelles de tiers |
| Portefeuille RP/BE, butin, boutique | règle « no interacting with shop », faible valeur |
| Honor automatique, spectate d'un autre compte, téléchargement de replays | faible valeur, automatisation ou fonctions annexes |
| Dodge automatique, accept/decline automatique d'invitations | contraire à l'esprit des règles |
| Exposition des noms masqués en champ select classé | explicitement interdit (obfuscation `nameVisibilityType`) — la carte affiche « Ally » |
| ~~Horodatage exact du decay~~ | **branché le 2026-08-31** : `decayInMs` → `soloDecayAt`/`flexDecayAt` sur le compte, utilisé tel quel par `getDecayInfo` (plus d'estimation quand le client a donné l'instant). Gardé seulement si les deux lectures du client concordent à ± 1 jour (`decayInstant`), sinon repli sur l'estimation. |

## 7. Fichiers

**Ajoutés** : `electron/lcu/{credentials,transport,socket,connection,normalize,session,activity,end-of-game,live-game,index}.cjs`, `electron/lcu/riotgames.pem`, `electron/lcu/{credentials,normalize,connection}.test.ts`, `electron/services/client-actions.cjs`, `src/types/lcu.ts`, `src/lib/lcu.ts` (+ test), `src/lib/stats-cache.test.ts`, `src/state/lcu-context.tsx`, `src/components/client/ClientActivity.tsx`, `scripts/lcu-mock.cjs`, `scripts/demo-data.cjs`, `scripts/screenshot-lcu.cjs`, `scripts/lcu-probe.cjs`, `scripts/lcu-real-check.cjs`, `docs/superpowers/specs/2026-08-28-lcu-integration-design.md`, ce rapport.

**Modifiés** : `electron/main.cjs` (câblage, réglages `lcu`, arrêt propre), `electron/preload.cjs` (canaux `lcu:*`), `electron/services/{ready-check,champion-select,client-refresh}.cjs`, `src/App.tsx` (`LcuProvider`), `src/state/accounts-context.tsx`, `src/components/layout/Sidebar.tsx`, `src/components/account/{AccountDialog,AccountDetails}.tsx`, `src/components/stats/MatchList.tsx`, `src/components/common/OnboardingGuide.tsx`, `src/pages/{AccountsPage,SettingsPage}.tsx`, `src/lib/{riot-api,stats-cache}.ts`, `src/types/{account,stats}.ts`, `src/vite-env.d.ts`, `vitest.config.ts`, `package.json` (dépendance `ws`, scripts), `scripts/screenshot.cjs` (données de démo partagées, `SV_LCU_DISABLED`), `README.md`.

## 8. Vérifications

- `npm run typecheck` ✔ · `npm run lint` ✔ (0 erreur) · `npm run build` ✔
- `npm test` : 13 fichiers, 117 tests ✔ — dont `electron/lcu/connection.test.ts` (découverte, repli TLS sur certificat non-Riot, événements lobby/champ select, capture de fin de partie avec rang, reconnexion après redémarrage du client, restriction Corée) contre le faux client.
- `npm run smoke:lcu` : 34/34 contrôles ✔ (captures dans `screenshots/lcu/`).
- `npm run smoke` : smoke visuel d'origine toujours fonctionnel (isolé du vrai client).
- `npm run lcu:probe` contre le vrai client (lecture seule) : lockfile, **TLS vérifié**, région EUW, summoner, phase, 404 hors partie, stats classées, WebSocket avec événements ✔.
- `npm run smoke:real` : app complète (données jetables, automatisations désactivées) contre le vrai client.

## 8 bis. Retours après le premier installeur (28/08, après-midi)

| Retour | Cause trouvée | Correctif |
|---|---|---|
| « Connecté » → « Client open, not signed in » après *Jouer* | Le client émet périodiquement `Update /lol-summoner/v1/current-summoner/jwt` (un JWT texte, sans `puuid`) et le dispatcher livrait les URI **enfants** au gestionnaire du parent → summoner considéré absent alors que le GET répondait 200. Même faille latente pour `/lol-lobby/v2/lobby/*`, `/lol-champ-select/v1/session/*`. | Correspondance exacte des URI (`prefix` opt-in), charges partielles vérifiées par GET, boucle de réessai après `SUCCEEDED`, réconciliation périodique (20 s / 60 s). Test de régression contre le faux client. |
| Il faut cliquer *Jouer* après la connexion | `RiotClientServices.exe --launch-product=…` ne lance rien quand le Riot Client tourne déjà (il ne fait que le focaliser) ; sur un démarrage à froid, le launcher lance League ~17 s après le login, après le message « Credentials sent ». | Après connexion (confirmée via l'API du Riot Client `rso-auth/v1/authorization/userinfo`), attente de 20 s puis `POST /product-launcher/v1/products/league_of_legends/patchlines/live` (= *Jouer*) si `LeagueClient.exe` n'apparaît pas. |
| Connexion sans focus/saisie | Le login par API du Riot Client (`rso-authenticator` / `riot-identity`) exige un hCaptcha (« dev flow only when captcha is known ») ; en revanche le launcher **restaure de lui-même** une session « Rester connecté » (`RiotGamesPrivateSettings.yaml`, cookies `ssid`/`tdid`) — mécanisme des switchers de comptes. | Une **connexion silencieuse** (capture/restauration de cette session) a été implémentée puis **retirée à la demande de l'utilisateur** (« cela ne fonctionne pas ») : le login est revenu exactement au comportement d'avant (relance du Riot Client + saisie des identifiants). Voir § 8 ter. |

Observation : un Riot Client relancé < 1 s après un kill forcé meurt aussitôt (UX code 9, verrou de profil), et sur cette machine **aucune connexion n'avait jamais été faite avec « Rester connecté »** (`loginType: noLongLivedSession`) — la restauration silencieuse ne pouvait donc pas être exercée de bout en bout. Le correctif #1 (événements enfants), lui, reste en place.

## 8 ter. Retrait de la connexion silencieuse (28/08, soir)

À la demande de l'utilisateur, toute la fonctionnalité de connexion silencieuse a été retirée et le login est revenu à l'identique de la 2.0.0.

- **Supprimés** : `electron/services/riot-client.cjs`, `electron/services/session-vault.cjs` (+ test), `electron/utils/process.cjs`.
- **Restaurés à l'original (git checkout)** : `electron/services/login-manager.cjs` (saisie des identifiants, sans API Riot Client ni auto-lancement de League), `src/components/account/LoginProgress.tsx`, `src/components/account/AccountRow.tsx` (bouton *Connect* sans icône bouclier ni « Forget session »), `src/state/client-context.tsx`.
- **Nettoyés chirurgicalement** : `electron/main.cjs`, `electron/preload.cjs` (canaux `riot:session*` / `app:silent-login*` retirés), `src/vite-env.d.ts`, `src/state/accounts-context.tsx`, `src/pages/AccountsPage.tsx`, `src/pages/SettingsPage.tsx` (réglage *Silent login* retiré).
- **Conservé** : le correctif #1 (dispatch des événements enfants + réconciliation dans `electron/lcu/{connection,session}.cjs`) qui corrigeait « Connecté → Client open, not signed in ».
- Vérifié : typecheck ✔, lint 0 erreur ✔, 118 tests ✔, build ✔, smoke:lcu 34/34 ✔, installeur 2.1.0 reconstruit (login-manager empaqueté = original, fichiers silent-login absents de l'asar).

## 8 quater. Auto-lancement de League après login (option B, demandé ensuite)

L'utilisateur a constaté que `RiotClientServices.exe --launch-product=league_of_legends --launch-patchline=live` ouvre le Riot Client et connecte, mais **ne lance pas toujours League** : l'intention de lancement est lue au boot pré-login et n'est pas rejouée de façon fiable après le login RSO (le client retombe sur l'accueil). Sur demande, ajout d'un **rattrapage** :

- **Nouveau** `electron/services/riot-client.cjs` (+ test) : client minimal de l'API locale du **Riot Client** (lockfile `%LOCALAPPDATA%\Riot Games\Riot Client\Config\lockfile`, même CA/transport que la LCU). `signedInPuuid()` (lit `/rso-auth/v1/authorization`, repli `userinfo`), `waitForSignIn()`, `launchLeague()` = `POST /product-launcher/v1/products/league_of_legends/patchlines/live` (bouton *Jouer*). **Uniquement le lancement** — aucune capture/restauration de session (rien à voir avec la connexion silencieuse retirée).
- `login-manager.cjs` : après l'appui sur Entrée → `ensureLeagueLaunched()` = attendre la connexion via l'API (`waitForSignIn`, 120 s max) → laisser 18 s au launcher pour démarrer League seul → sinon **appuyer sur *Jouer*** via l'API → attendre `LeagueClientUx.exe` (45 s). Double-lancement évité (vérifie `LeagueClient.exe`). Si non connecté (2FA/captcha/mauvais mot de passe), on garde l'ancien message « credentials sent ».
- `main.cjs` : instancie `RiotClientApi` et le passe au `LoginManager`. `LoginProgress.tsx` : étapes « Waiting for sign-in » + « Starting League of Legends ».
- Validé en lecture seule contre le **vrai** Riot Client (puuid lu, `waitForSignIn` immédiat) ; `launchLeague` (`POST …/patchlines/live`) confirmée `200` lors d'un test antérieur. Non exercé de bout en bout (le login tapé exige les vrais identifiants + le focus fenêtre). typecheck ✔, lint 0 erreur ✔, **145 tests** ✔, build ✔, installeur 2.1.0 reconstruit (riot-client.cjs empaqueté, test exclu).

## 9. Risques connus

1. **API non supportée** : un patch peut renommer un champ ou un chemin ; la normalisation tolère l'absence de champs et l'app continue sans le client, mais une fonctionnalité peut se dégrader silencieusement (diagnostics dans Settings › Client connection).
2. **Automatisations existantes** (auto accept, auto pick/ban, connexion par saisie simulée) : toujours contraires aux recommandations Riot ; inchangées, signalées dans le README.
3. **Multi-kills** du bloc de fin de partie approximés (seul `LARGEST_MULTI_KILL` existe) et `firstBlood` absent ; la synchro Riot différée (90 s) remplace ces données pour les parties non custom.
4. **Historique d'un autre joueur** via `/lol-match-history` : peut être refusé (profil privé) — utilisé uniquement pour les comptes du coffre, en repli.
5. **Certificat Riot** : si Riot change de CA, le transport passe en mode non vérifié (comportement antérieur) et le signale.
6. **Ports** : la Live Client Data API est fixée à 2999 par Riot (surchargeable via `SV_LIVE_CLIENT_PORT` pour les tests).
7. Le compte de la partie capturée est rapproché du coffre par puuid puis par Riot ID ; un compte sans puuid ni nom exact n'est pas capturé (il l'est après sa première synchro).

## 10. Recommandations

- Déclarer l'usage de la League Client API sur l'application du Developer Portal (liste des endpoints du § 2.3).
- Publier une version (2.1.0 selon la convention de tags sans `v`) après un test manuel sur une vraie partie : vérifier la capture (toast, match « Client », LP), puis l'écrasement par la synchro Riot.
- Suites possibles : création/invitation de lobby custom pour les comptes du coffre (si l'usage custom se confirme et après relecture des règles), historique de LP par partie (delta LP stocké sur chaque `MatchSummary` capturé), résumé « session du soir » (parties capturées depuis l'ouverture), export des parties custom.
- Surveiller le swagger dysolix à chaque patch majeur pour les champs utilisés (`riotIdGameName`, `nameVisibilityType`, `detectedTeamPosition`, `warnings.daysUntilDecay`).
