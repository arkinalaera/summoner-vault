# Summoner Vault — automatisations : autopilot de file, pick & ban par rôle, statut par compte (design)

Date : 2026-09-04 · Statut : validé en autonomie (consigne `/goal`, « surtout des automatisations ») · Portée : nouveaux services Electron sur la connexion LCU partagée, réglages persistés, extensions du renderer, faux client et scénario `smoke:lcu`.

## 1. Point de départ

Les automatisations existantes couvrent le début et le milieu d'une partie : connexion en un clic (saisie simulée, puis bouton *Play* via l'API du Riot Client), auto accept des ready checks, auto pick & ban avec **un** champion à choisir et **un** à bannir, notifications de decay. Entre ces étapes, tout reste manuel : ouvrir le lobby de la bonne file, régler ses rôles, lancer la recherche, revenir au lobby après la partie et relancer. Pour un gestionnaire de comptes dont l'usage typique est « une partie sur tel compte pour sauver son rang », ce sont précisément les clics répétitifs.

Le faux client (`scripts/lcu-mock.cjs`) et le scénario `smoke:lcu` couvrent déjà lobby → file → ready check → champ select → partie → fin de partie ; ils sont étendus plutôt que dupliqués.

## 2. Faisabilité vérifiée sur le client réel

Sondage en lecture seule de `/help?format=Full` le 2026-09-04 (1 468 fonctions), aucune écriture émise :

| Action | Endpoint | Corps |
|---|---|---|
| Ouvrir le lobby d'une file | `POST /lol-lobby/v2/lobby` | `LolLobbyLobbyChangeGameDto { queueId }` |
| Régler ses rôles | `PUT /lol-lobby/v2/lobby/members/localMember/position-preferences` | `{ firstPreference, secondPreference }` (`TOP`, `JUNGLE`, `MIDDLE`, `BOTTOM`, `UTILITY`, `FILL`) |
| Lancer / annuler la recherche | `POST` / `DELETE /lol-lobby/v2/lobby/matchmaking/search` | — |
| État de la recherche | `GET /lol-lobby/v2/lobby/matchmaking/search-state` | `LolLobbyLobbyMatchmakingSearchResource { searchState, errors }` |
| Revenir au lobby après la partie | `POST /lol-lobby/v2/play-again` | — |
| Champions sélectionnables / bannables | `GET /lol-champ-select/v1/pickable-champion-ids`, `…/bannable-champion-ids` | `vector<int32>` |
| Choisir, bannir, valider | `PATCH /lol-champ-select/v1/session/actions/{id}`, `POST …/complete` | déjà utilisés |
| Liste des files et disponibilité | `GET /lol-game-queues/v1/queues` | déjà utilisé pour les customs |
| Statut de présence | `PUT /lol-chat/v1/me` | déjà utilisé |

`Quickplay` (490) demande des champions présélectionnés dans le lobby : exclu. Les files proposées sont Solo/Duo (420), Flex (440), Draft normale (400), Swiftplay (480), Blind (430) et ARAM (450), chacune seulement si le client la déclare `Available` ; les libellés sont ceux du client, déjà traduits.

## 3. Fonctionnalités

### 3.1 Autopilot : file après connexion et enchaînement de parties

Un service du main process, `electron/services/autopilot.cjs`, branché sur les événements de phase de l'`ActivityWatcher`, avec pour réglages persistés (`settings.autopilot`) :

| Réglage | Défaut | Sens |
|---|---|---|
| `queueAfterLogin` | off | lancer la file dès qu'une connexion en un clic est confirmée |
| `queueId` | 420 | la file |
| `primary` / `secondary` | `FILL` / `UNSELECTED` | rôles, pour les files qui en demandent |
| `keepPlaying` | off | revenir au lobby et relancer après chaque partie |
| `games` | 1 | nombre de parties de la session |
| `requeueDelayMs` | 15 000 | temps laissé sur l'écran de fin de partie avant de relancer |

Une session démarre par `start()` (après une connexion confirmée, ou par le bouton **Queue now**) : ouvrir le lobby de la file si le client n'y est pas déjà, régler les rôles quand la file les demande, lancer la recherche. Puis, tant que la session est active : `InProgress` compte la partie en cours (une fois par `gameId`) ; `EndOfGame` déclenche, après le délai, `play-again` puis, une fois revenu dans le lobby, une nouvelle recherche — jusqu'à atteindre `games`, où la session se termine avec une notification. `stop()` annule les minuteries et quitte la file si la recherche est en cours ; **jamais** la sélection de champion ni une partie.

État publié au renderer (`lol:autopilot-status`) : `{ active, stage, gamesPlayed, gamesTarget, queueId, message, nextActionAt }` avec `stage` ∈ `idle · lobby · queue · champ-select · in-game · post-game · requeue · done · error`. Le message d'erreur reprend celui du client (file indisponible, restriction de rang, joueur en pénalité) sans le maquiller.

Garde-fous : rien ne part si le client n'est pas connecté ou est restreint (Corée) ; si le client se ferme, la session passe en erreur ; le lobby courant n'est remplacé que s'il n'est pas déjà celui de la file demandée ; un ready check refusé par un autre joueur ramène en file naturellement, la session continue.

### 3.2 Auto pick & ban par rôle, avec repli

Les réglages deviennent des listes ordonnées : `picks` par rôle assigné (`TOP`, `JUNGLE`, `MIDDLE`, `BOTTOM`, `UTILITY`) plus `DEFAULT` (blind, ARAM, custom, rôle sans liste), et `bans`. La décision est une fonction pure (`electron/services/champion-select-logic.cjs`) :

- **Pick** : liste du rôle assigné si elle existe, sinon `DEFAULT` ; premier champion présent dans `pickable-champion-ids` (possédé, non banni, non pris) ; à défaut de liste réponse du client, on écarte les bans des deux équipes et les champions déjà choisis ou déclarés par les coéquipiers.
- **Ban** : premier champion de `bans` présent dans `bannable-champion-ids`, en écartant ce qu'un coéquipier a déclaré vouloir jouer (`championPickIntent`) — bannir le champion d'un allié est la faute classique.
- **Pré-sélection** : le premier candidat est déclaré dès la planification, comme aujourd'hui.

Les anciens réglages `{ pickChampionId, banChampionId }` sont migrés en `{ picks: { DEFAULT: [pick] }, bans: [ban] }` au chargement ; les deux formes sont acceptées par l'IPC.

### 3.3 Statut de présence par compte

Champ optionnel `preferredAvailability` sur le compte (`chat`, `away`, `offline`, `mobile`), réglé dans la boîte de dialogue du compte. Appliqué par le renderer au moment où une connexion en un clic est confirmée pour ce compte, via l'action de statut existante. Un smurf peut ainsi apparaître hors ligne à chaque connexion sans y penser.

## 4. Architecture

| Unité | Responsabilité | Dépend de |
|---|---|---|
| `electron/lcu/queue.cjs` | Écritures de file : lobby d'une file, rôles, recherche, rejouer, files disponibles | connexion LCU, `LcuError` |
| `electron/services/champion-select-logic.cjs` | Décisions pures pick / ban / migration des réglages | rien |
| `electron/services/champion-select.cjs` | Boucle existante, réécrite autour des listes et des ids sélectionnables | `champion-select-logic`, connexion |
| `electron/services/autopilot.cjs` | Machine à états de la session, minuteries, publication de l'état | `queue`, `ActivityWatcher`, connexion |
| `electron/main.cjs` | Persistance des réglages, IPC `lol:autopilot:*`, `lol:champion-select:*` v2 | les précédents |
| `src/state/client-context.tsx` | État et actions autopilot / pick & ban v2 côté renderer | IPC |
| `src/components/layout/Sidebar.tsx`, `ClientActivity.tsx` | Interrupteurs, résumé, ligne d'état de la session, *Queue now* / *Stop* | contextes |
| `src/pages/SettingsPage.tsx` | Section « Champion select » : listes par rôle et bans | `ChampionListEditor` |
| `src/components/account/AccountDialog.tsx` | Statut de présence par compte | — |
| `src/state/accounts-context.tsx` | Après confirmation de connexion : statut, puis autopilot | contextes |

Le main process reste seul à connaître les endpoints ; le renderer ne demande que « démarrer », « arrêter », « réglages ».

## 5. Interface

- **Barre latérale › Automation** : sous *Auto pick & ban*, les deux sélecteurs actuels restent (ils éditent `DEFAULT[0]` et `bans[0]`) avec un lien *Per role…* vers Settings. Nouveau bloc *Autopilot* : interrupteur *Queue after login*, file (liste lue à chaud du client, repli sur les libellés connus quand il est fermé), rôles principal/secondaire, interrupteur *Keep playing* avec le nombre de parties.
- **Carte d'activité** : quand une session est active, une ligne « Autopilot · game 1 of 3 · re-queue in 12 s » avec *Stop* ; quand le client est connecté et inactif, un bouton *Queue now*.
- **Settings › Champion select** : un éditeur par rôle (Default, Top, Jungle, Mid, Bot, Support) et un pour les bans : pastilles ordonnées avec suppression, ajout par le sélecteur de champion existant. Rappel de la politique de Riot sur l'automatisation, comme dans About.
- **Boîte de dialogue du compte** : sélecteur *Status after login*.

## 6. Erreurs et garde-fous

| Situation | Comportement |
|---|---|
| Client fermé / non connecté / Corée | Actions désactivées avec motif ; une session en cours passe en `error` |
| File indisponible ou interdite (rang, pénalité) | Message du client dans l'état, session en `error`, rien de retenté en boucle |
| Déjà dans le lobby de la file | Réutilisé, pas recréé |
| Déjà dans un lobby d'une autre file | Remplacé — la session a été demandée explicitement |
| Ready check refusé par un autre joueur | Le client relance la file seul ; la session suit sans compter de partie |
| Champion de la liste banni / pris / non possédé | Suivant de la liste ; sans candidat, rien n'est fait et le joueur choisit lui-même |
| Coéquipier qui a déclaré un champion présent dans `bans` | Ignoré pour le ban |
| `Stop` pendant la sélection ou en partie | Minuteries annulées seulement ; aucune sortie forcée |
| Réglages v1 sur disque | Migrés au chargement, sans perte |

## 7. Tests

| Fichier | Couverture |
|---|---|
| `electron/lcu/queue.test.ts` | corps des requêtes (queueId, préférences), file déjà ouverte non recréée, erreurs du client propagées avec leur message, filtrage des files disponibles |
| `electron/services/champion-select-logic.test.ts` | choix par rôle, repli `DEFAULT`, ordre respecté, champions bannis/pris/non possédés écartés, ban évitant l'intention d'un allié, migration v1 → v2, nettoyage des réglages |
| `electron/services/autopilot.test.ts` | machine à états avec connexion et watcher factices et minuteries simulées : démarrage, comptage par `gameId`, rejouer après délai puis nouvelle recherche, fin à `games`, `stop` en file, erreur à la fermeture du client |
| `scripts/screenshot-lcu.cjs` | scénario étendu : autopilot lancé, lobby créé par l'app, rôles envoyés, file, pick par rôle avec repli sur un champion banni, fin de partie, rejouer, seconde partie, fin de session |

## 8. Hors périmètre

Sélection automatique des sorts d'invocateur et des runes (aucune source officielle de recommandations), Quickplay, invitations et groupes, esquive automatique, honneur automatique, rotation automatique entre comptes (la connexion par saisie simulée est trop fragile pour être enchaînée sans surveillance).
