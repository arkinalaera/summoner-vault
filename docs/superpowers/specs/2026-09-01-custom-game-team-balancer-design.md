# Summoner Vault — onglet « Customs » : équilibrage d'équipes 5v5 et création de lobby

Date : 2026-09-01 · Statut : validé en autonomie (consigne `/goal`), choix de conception confirmés par l'utilisateur · Portée : nouvelle page renderer + module d'équilibrage pur + écritures LCU.

## 1. Objectif

Organiser une partie custom 5v5 entre amis : saisir dix joueurs, leur donner un niveau de 1 à 10, récupérer leur élo pour pré-remplir ce niveau, générer deux équipes équilibrées en tenant compte des rôles souhaités, puis créer le lobby et inviter tout le monde depuis l'application.

## 2. Décisions de conception

Huit questions posées à l'utilisateur, huit réponses qui fixent le cadre :

| Question | Décision |
|---|---|
| Origine des joueurs | Roster indépendant du coffre — les joueurs d'une custom ne sont pas les comptes de l'utilisateur |
| Ce qui pilote l'équilibrage | La note manuelle 1-10 ; l'élo ne fait que la pré-remplir |
| Rôles | Pris en compte : chaque joueur coche les rôles qu'il veut jouer |
| Notation | **Une** note globale par joueur + des rôles préférés (pas de note par rôle) |
| Arbitrage rôles / équilibre | **Équilibre d'abord, rôles ensuite** (lexicographique strict) |
| Taille du roster | Exactement 10 joueurs, pas de banc |
| Bouton « Générer » | Meilleure répartition + alternatives + verrouillage + échange manuel |
| Automatisation du lobby | Créer le lobby, inviter, annoncer les équipes dans le chat |

## 3. Faisabilité vérifiée sur le client réel

Sondage en lecture seule du client en cours d'exécution (`/help?format=Full`, 1 468 endpoints) le 2026-09-01. Aucune écriture émise.

| Action | Endpoint | Verdict |
|---|---|---|
| Créer un lobby custom | `POST /lol-lobby/v2/lobby` — corps `LolLobbyLobbyChangeGameDto { queueId, customGameLobby }`, `queueId` = **la queue custom choisie** (3100/3110/3120/3130), jamais 0 | ✅ vérifié en exécution |
| Configurer la partie | `LolLobbyLobbyCustomGameConfiguration { mapId, gameMode, mutators, spectatorPolicy, teamSize, maxPlayerCount }` | ✅ |
| Inviter | `POST /lol-lobby/v2/lobby/invitations` — vecteur de `LolLobbyLobbyInvitationDto { toSummonerId, toPuuid }` | ✅ |
| Écrire dans le chat du lobby | `POST /lol-chat/v1/conversations/{id}/messages`, conversation de type `customGame` (`…@lol-pre-game.<platform>.pvp.net`) | ✅ |
| Lancer le champion select | `POST /lol-lobby/v1/lobby/custom/start-champ-select` (sans argument) | ✅ |
| Se déplacer soi-même d'équipe | `POST /lol-lobby/v2/lobby/team/{team}` | ✅ |
| Quitter le lobby | `DELETE /lol-lobby/v2/lobby` | ✅ |
| **Déplacer un autre joueur d'équipe** | — | ❌ **inexistant** |

Conséquence directe sur la conception : l'application propose les équipes, **chaque joueur se place lui-même**. Le message posté dans le chat le dit explicitement.

Autres contraintes établies par le sondage :

- `GET /lol-summoner/v1/alias/lookup?gameName&tagLine` répond `200` avec `{"alias":{"gameName":"","tagLine":""},"puuid":""}` pour un Riot ID d'une **autre région** — la recherche par pseudo via le client ne couvre que la région du client. Le code existant ([`electron/lcu/index.cjs`](../../../electron/lcu/index.cjs), `lookupSummoner`) traite déjà ce cas comme `summoner: null`.
- Créer un lobby **remplace** celui en cours : confirmation obligatoire si `activity.lobby` est non nul.
- **`3100`/`3110`/`3120`/`3130` sont des ids de queue, pas des ids de mutator.** `GET /lol-game-queues/v1/queues` les nomme lui-même, déjà traduits : « Faille (partie personnalisée aveugle) », « … draft », « Faille (aléatoire) », « Faille (tournoi draft) ». Envoyer `queueId: 0` fait répondre `500 RPC_ERROR / INVALID_LOBBY`.
- Le même message `INVALID_LOBBY` sert au client pour toute queue indisponible (la 430 désactivée le renvoie aussi) — il ne désigne donc pas un payload malformé.
- **Le salon de chat du lobby n'existe pas toujours** : il n'apparaît pas pour un lobby custom solo créé par l'API, même après 12 s et fenêtre du client au premier plan. L'annonce attend le salon puis échoue proprement, et le bouton « Copy » reste le repli.
- Politiques de spectateur : `AllAllowed`, `LobbyAllowed`, `FriendsAllowed`, `NotAllowed`.

## 4. Architecture

Quatre unités, chacune avec une frontière nette :

| Unité | Responsabilité | Dépend de |
|---|---|---|
| `src/lib/team-balancer.ts` | Fonction pure : 10 joueurs notés → répartitions classées, rôles assignés | rien |
| `src/lib/customs.ts` | Helpers purs : palier → note, parsing Riot ID, éligibilité aux invitations, texte d'annonce | `rank`, `types` |
| `electron/lcu/lobby.cjs` | Écritures vers le client : créer, inviter, annoncer, démarrer, quitter | couche LCU existante |
| `src/state/customs-context.tsx` | Roster, persistance, recherches d'élo, orchestration du lobby | IPC, `riot-api`, `lcu-context` |
| `src/pages/CustomsPage.tsx` + `src/components/customs/*` | L'interface | les précédentes |

Le balancer ignore React et le client League : c'est ce qui permet de le tester exhaustivement sans mock.

**Alternatives écartées**

- *Pont générique `lcu:request(path, method, body)` depuis le renderer* : bien plus rapide à écrire, mais casse l'invariant actuel selon lequel le main process est seul à connaître les endpoints, et expose une écriture arbitraire vers le client au code du renderer.
- *Algorithme glouton (snake draft)* : plus simple, mais sous-optimal et incapable de produire des alternatives cohérentes. Inutile de s'en contenter — l'exhaustif coûte environ 30 000 opérations.

## 5. Algorithme d'équilibrage

### Entrée

```ts
interface BalancerPlayer {
  id: string;
  rating: number;        // 1-10, entier
  roles: Role[];         // sous-ensemble de TOP/JUNGLE/MIDDLE/BOTTOM/UTILITY ; vide = « fill »
  lockedTeam?: 100 | 200; // épinglage optionnel
}
```

### Recherche

Exactement 10 joueurs. `C(10,5)/2 = 126` répartitions ; le joueur d'index 0 est fixé dans l'équipe 100 pour éliminer la symétrie. Pour chaque répartition, les rôles de chaque équipe sont assignés en testant les `5! = 120` permutations. Coût total : `126 × 2 × 120 ≈ 30 000` opérations — instantané et **exact**, ce n'est pas une heuristique.

Les répartitions violant un `lockedTeam` sont rejetées avant évaluation.

### Coût des rôles

Pour un joueur `p` assigné au rôle `x` :

- `roles` vide → coût `0` quel que soit `x` (le joueur est « fill », il absorbe les autofills à la place des autres) ;
- `x ∈ roles` → coût `0` ;
- sinon → coût `1` (autofill, signalé dans l'UI).

Le coût d'une équipe est la somme minimale sur les 120 permutations.

### Objectif lexicographique

Conforme au choix « équilibre d'abord, rôles ensuite » :

1. **`gap`** = `|somme(A) − somme(B)|` — minimiser
2. **`autofills`** = nombre total de joueurs hors de leurs rôles — minimiser
3. **`autofillSpread`** = `|autofills(A) − autofills(B)|` — minimiser (évite 3 autofills d'un côté et 0 de l'autre)
4. **`id` de la première équipe** — départage déterministe, pour que deux exécutions identiques donnent le même résultat

Toutes les répartitions sont triées selon cet ordre. `generate()` renvoie la liste complète classée ; l'UI affiche la première et « Autre proposition » avance dans la liste. C'est le remplacement du curseur équilibre/rôles : si le meilleur résultat a une compo médiocre, la proposition suivante échange typiquement un point d'écart contre une compo complète, et l'utilisateur choisit en connaissance de cause.

### Sortie

```ts
interface BalancedTeam {
  teamId: 100 | 200;
  slots: { player: BalancerPlayer; role: Role; autofilled: boolean }[]; // 5, ordonnés TOP→UTILITY
  total: number;
  autofills: number;
}
interface BalancedSplit { teams: [BalancedTeam, BalancedTeam]; gap: number; autofills: number; autofillSpread: number; }
```

`generate()` lève une erreur explicite si le roster ne compte pas exactement 10 joueurs, ou si les verrous rendent toute répartition impossible (par exemple 6 joueurs épinglés à la même équipe).

**Échange manuel** : intervertir deux joueurs entre les équipes est une opération sur le résultat, pas une régénération. Les rôles de l'équipe touchée sont réassignés de façon optimale ; `gap` et `autofills` sont recalculés. L'utilisateur voit donc immédiatement le coût de son échange.

## 6. Données et persistance

```ts
interface CustomPlayer {
  id: string;
  name: string;                        // libellé affiché, saisi librement
  riotId?: string;                     // "Pseudo#TAG"
  region?: Region;
  rating: number;                      // 1-10 — la seule valeur utilisée par l'algorithme
  ratingSource: "manual" | "rank";     // "rank" tant que l'utilisateur n'a pas touché la note
  roles: Role[];                       // vide = fill
  lockedTeam?: 100 | 200;

  // renseigné par la recherche d'élo, jamais saisi à la main
  puuid?: string;                      // espace Riot API
  lcuPuuid?: string;                   // espace client — les deux ne sont jamais interchangeables
  summonerId?: number;
  summonerLevel?: number;
  rankTier?: RankTier;
  rankDivision?: RankDivision;
  leaguePoints?: number;
  iconUrl?: string;
  lookedUpAt?: string;
  lookupError?: string;
}

interface CustomsState {
  players: CustomPlayer[];             // au plus 10
  lobby: {
    name: string;
    password: string;
    mutatorId: number;                 // mode de pick
    spectatorPolicy: string;
    announceInChat: boolean;
  };
  updatedAt: string;
}
```

Persistance dans `customs.json` du répertoire `userData`, via un IPC `customs:get` / `customs:save` calqué sur `accounts:get` / `accounts:save` de [`electron/main.cjs`](../../../electron/main.cjs). Le roster ne contient **aucun secret** (pas d'identifiants de connexion), contrairement aux comptes du coffre : pas de chiffrement.

La distinction `puuid` / `lcuPuuid` reprend l'invariant déjà établi pour les comptes : le client et la Riot API utilisent deux espaces d'identifiants différents, jamais comparés entre eux.

## 7. Recherche d'élo

Deux sources, dans cet ordre :

1. **Client League** — `lcu:summoner:lookup` puis `lcu:ranked-stats:get`, tous deux déjà exposés. Gratuit, sans clé API, mais limité à la région du client.
2. **Riot API** — `fetchSummonerData(riotId, region)` de [`src/lib/riot-api.ts`](../../../src/lib/riot-api.ts) en secours : client fermé, région restreinte (KR), ou joueur d'une autre région.

Chaque recherche est indépendante : l'échec d'un joueur n'annule pas les autres, et se matérialise par un `lookupError` affiché sur sa ligne.

**Palier → note par défaut**, via `tierIndex` de [`src/lib/rank.ts`](../../../src/lib/rank.ts) :

| Iron | Bronze | Silver | Gold | Platinum | Emerald | Diamond | Master | Grandmaster | Challenger | Unranked |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | inchangé |

Le palier suffit : la note est un entier de 1 à 10 et n'est qu'une proposition. Dès que l'utilisateur modifie la note, `ratingSource` passe à `manual` et aucune recherche ultérieure ne l'écrase. Un joueur non classé garde sa note manuelle (par défaut 5).

## 8. Interface

Nouvelle entrée de navigation « Customs » dans [`src/components/layout/Sidebar.tsx`](../../../src/components/layout/Sidebar.tsx) (`NAV`), route `/customs` dans [`src/App.tsx`](../../../src/App.tsx).

```
┌─ Roster ───────────────────┐  ┌─ Équipes ─────────────────────────┐
│ 10/10 · [Chercher les élos]│  │  BLEU  34         ROUGE  34  (0)  │
│                            │  │  TOP  Kayn    7   TOP  Zed     8  │
│ ≡ Kayn#EUW  D2  [7]        │  │  JGL  Ash     6   JGL  Lux     5  │
│   TOP JGL MID ADC SUP      │  │  MID  Nid     8   MID  Yi   ⚠ 7  │
│ ≡ …                        │  │  …                                │
└────────────────────────────┘  │  [Générer] [Autre] [Échanger]     │
                                └───────────────────────────────────┘
┌─ Lobby ────────────────────────────────────────────────────────────┐
│ Nom [Custom du vendredi]  MdP [1234]  Mode [Tournament draft ▾]     │
│ [Créer le lobby et inviter]  [Annoncer dans le chat]  [Champ select]│
└────────────────────────────────────────────────────────────────────┘
```

- **Roster** : une ligne par joueur — nom / Riot ID, pastille de rang (`RankChip` existant) après recherche, sélecteur de note 1-10, groupe de bascules pour les cinq rôles, suppression. En-tête : compteur `n/10` et bouton de recherche groupée.
- **Équipes** : deux cartes, total et écart en tête, cinq lignes ordonnées TOP→UTILITY. Le `⚠` marque un autofill. Épingler un joueur le verrouille sur son équipe pour les générations suivantes.
- **Lobby** : nom, mot de passe, mode de pick (liste lue à chaud depuis le client), politique de spectateur. Les actions sont désactivées avec un motif visible quand elles ne sont pas possibles.

Le roster et l'équilibrage restent pleinement utilisables client fermé ; seul le bloc Lobby se désactive.

## 9. Modes de jeu

La liste vient de `GET /lol-game-queues/v1/queues`, filtrée sur `isCustom && mapId === 11 && gameMode === "CLASSIC" && queueAvailability === "Available"`. Les libellés sont ceux du client, **déjà traduits** dans la langue du joueur ; `QUEUE_LABELS` de `electron/lcu/lobby.cjs` ne sert que de repli pour une queue laissée sans nom, et une queue inconnue s'affiche sous son numéro plutôt que de disparaître. Le filtre sur `queueAvailability` évite de proposer un mode que Riot a désactivé. Défaut : `3130`, le tournoi draft avec bans, standard des customs organisées.

## 10. Erreurs et garde-fous

| Situation | Comportement |
|---|---|
| Client fermé ou non connecté | Bloc Lobby désactivé, motif affiché. Roster et équilibrage inchangés. |
| Région KR (`status.restricted`) | Idem, motif propre à la politique Riot. Réutilise le drapeau existant. |
| Riot ID non résolu / autre région | Le joueur est listé comme « ne sera pas invité » **avant** le clic, pas après. |
| Lobby déjà ouvert | Confirmation explicite : la création écrase le lobby en cours. |
| Moins de 10 joueurs | Bouton « Générer » désactivé, compteur `n/10` visible. |
| Verrous impossibles | Message explicite plutôt qu'un résultat silencieusement faux. |
| Échec d'une recherche d'élo | Isolé au joueur concerné, `lookupError` sur sa ligne. |
| Conversation de chat absente | L'annonce échoue proprement ; le bouton reste, un bouton « copier » offre le repli. |

Le message posté dans le chat rappelle que chacun doit se placer lui-même, puisque le client ne permet pas de déplacer les autres joueurs.

## 11. Tests

| Fichier | Couverture |
|---|---|
| `src/lib/team-balancer.test.ts` | Minimalité de l'écart (vérifiée contre une recherche exhaustive naïve), optimalité de l'assignation des rôles, ordre lexicographique des critères, déterminisme, respect des verrous, rejet hors de 10 joueurs, joueurs « fill », recalcul après échange manuel |
| `src/lib/customs.test.ts` | Palier → note, parsing des Riot ID (avec/sans tag, casse, espaces), éligibilité aux invitations, texte d'annonce |
| `electron/lcu/lobby.test.ts` | Construction des payloads de création et d'invitation, normalisation des réponses, propagation des erreurs — contre un transport factice, comme [`electron/lcu/normalize.test.ts`](../../../electron/lcu/normalize.test.ts) |

Le balancer est le cœur du risque et se teste entièrement sans mock. Vérification manuelle finale contre le vrai client selon le pattern `smoke:lcu` existant.

## 12. Hors périmètre

Volontairement exclus de cette version : bancs de remplaçants et rosters de plus de dix joueurs, formats autres que 5v5, notes par rôle, historique des customs jouées, ajout de bots pour compléter une équipe, curseur de pondération équilibre/rôles (remplacé par la liste d'alternatives).
