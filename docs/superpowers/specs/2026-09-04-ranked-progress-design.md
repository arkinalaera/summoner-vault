# Summoner Vault — progression classée par partie, jalons et mises à jour (design)

Date : 2026-09-04 · Statut : validé en autonomie (consigne `/goal`) · Portée : module pur `src/lib/progress.ts`, extensions des pages Accounts / Insights / Settings, détection de mises à jour, petites extensions Electron.

## 1. Point de départ

Le coffre enregistre déjà, à chaque synchronisation, un `RankSnapshot { t, tier, division, lp, wins, losses }` par file (`rankHistory`, `flexRankHistory`) et met en cache les résumés de matchs (`MatchSummary`, immuables, jusqu'à 60 par compte). La capture de fin de partie via le client League ajoute un snapshot dans les secondes qui suivent chaque partie du compte connecté. Pourtant l'application ne répond pas aux questions les plus simples d'un joueur classé :

| Question | Aujourd'hui |
|---|---|
| Combien de LP m'a rapporté cette partie ? | Rien par match ; seulement un toast à la fin d'une partie capturée par le client, jamais conservé |
| Quand ai-je été promu / rétrogradé ? | La courbe LP le montre, sans le nommer ; aucun événement, aucune notification |
| Combien de victoires pour la division suivante ? | Rien |
| Qu'ai-je fait aujourd'hui, tous comptes confondus ? | Seulement « LP this week » |
| Une nouvelle version existe-t-elle ? | Rien — l'utilisateur publie une release GitHub par tag |

Le rapport de l'intégration LCU (§ 10) recommandait déjà l'« historique de LP par partie » et un « résumé de session ». Pistes évaluées et écartées pour cette itération : comparaison côte à côte (la ladder d'Insights la couvre déjà en grande partie), badges gamifiés (faible valeur), rangs des adversaires en jeu via le client (impossible à vérifier sans partie réelle), classement TFT (autre API).

## 2. Fonctionnalités

### 2.1 LP par partie

Chaque partie classée (Solo/Duo `queueId` 420 avec `rankHistory`, Flex 440 avec `flexRankHistory`) reçoit le mouvement de LP observé entre les deux snapshots qui l'encadrent. La règle est stricte : on n'affiche un chiffre exact que lorsqu'**une seule** partie sépare deux snapshots (`wins + losses` augmente de 1 et le résultat de la partie correspond au compteur qui a bougé). Quand plusieurs parties ont été observées d'un coup (application fermée, synchro toutes les 10 minutes), les parties du groupe portent le total du groupe (« +38 LP sur 3 parties »), jamais une répartition inventée.

Affichage : une pastille dans la liste des matchs (« +22 LP » vert, « −17 LP » rouge, groupe en gris), avec la mention « Promoted » / « Demoted » quand la partie a fait changer de division ou de palier.

### 2.2 Jalons

Dérivés du seul historique de snapshots, sans stockage nouveau :

| Jalon | Détection |
|---|---|
| Promotion | palier ou division différent entre deux snapshots consécutifs, valeur LP absolue en hausse |
| Rétrogradation | idem, valeur en baisse, avec au moins une partie jouée |
| Decay | baisse de LP sans partie jouée (`wins + losses` inchangé) — inclut la rétrogradation par decay |

Affichés sous la courbe de l'onglet Rank history (liste), sur la courbe (points de repère colorés), et dans une section « Milestones » d'Insights regroupant les jalons des 30 derniers jours de tous les comptes.

Quand une synchronisation (Riot API, client League ou capture de fin de partie) fait changer le palier ou la division d'un compte déjà observé, l'application l'annonce par un toast, et par une notification système si les notifications de résultat de partie sont activées.

### 2.3 Économie de LP et projection

À partir des attributions exactes d'un compte : LP moyens par victoire, par défaite, solde net. Projection vers la prochaine division : `LP manquants / (p × gain − (1 − p) × perte)` où `p` est le winrate de la saison ; nulle quand le gain espéré est négatif (« not climbing at this rate »), quand le compte est en palier apex (Master et au-delà, seuils dynamiques) ou quand l'échantillon compte moins de trois victoires et trois défaites attribuées.

### 2.4 Aujourd'hui

Même mécanique que « LP this week » (`lpDelta`), avec pour référence le dernier snapshot pris avant minuit local : par compte et par file, LP, parties, victoires, défaites. Sur Insights : une tuile « Today » (total du coffre) et une colonne « Today » dans la ladder. Aucun accès au cache des matchs n'est nécessaire — les compteurs des snapshots suffisent.

### 2.5 Mises à jour

Interrogation de `https://api.github.com/repos/arkinalaera/summoner-vault/releases/latest` (dépôt public, vérifié le 2026-09-04 : réponse 200, dernière release `1.3.0`), au plus une fois toutes les 6 heures (résultat en `localStorage`), plus un bouton « Check for updates » dans Settings › About. Comparaison de versions numérique (`2.10.0 > 2.9.1`), tag avec ou sans préfixe `v`, pré-releases et brouillons ignorés. Quand une version plus récente existe : bouton dans le pied de la barre latérale et ligne dans About, tous deux ouvrant la page de la release dans le navigateur système.

Pour cela le main process gagne un `setWindowOpenHandler` : les liens `http(s)` ouverts par le renderer partent vers `shell.openExternal` et la fenêtre Electron est refusée. Cela corrige aussi les liens existants vers developer.riotgames.com, qui ouvraient une fenêtre Electron nue.

### 2.6 « Connect » depuis le tray

Le menu contextuel de l'icône de zone de notification gagne un sous-menu **Connect ▸** avec une entrée par compte du coffre (« Main — Nasus Enjoyer#EUW (EUW) », triées par nom), entre « Open » et « Quit ». Choisir un compte affiche la fenêtre et déclenche la connexion en un clic existante — le main process n'envoie que l'identifiant du compte (`app:tray-login`), le renderer, qui détient déjà les identifiants déchiffrés, exécute `loginAccount`. Le sous-menu est désactivé avec un motif visible quand le coffre est vide ou quand le chemin du Riot Client n'est pas réglé ; il est reconstruit à chaque écriture du fichier des comptes et à chaque changement du chemin client. Le gabarit du menu est une fonction pure (`electron/services/tray-menu.cjs`), testée sans Electron.

## 3. Architecture

| Unité | Responsabilité | Dépend de |
|---|---|---|
| `src/lib/progress.ts` | Fonctions pures : attribution des LP, jalons, économie, projection, bilan du jour, changement de rang entre deux états de compte | `rank`, `rank-history`, `types` |
| `src/lib/updates.ts` | Fonctions pures + `checkForUpdate` : comparaison de versions, lecture d'une release GitHub, cache | `fetch` injecté |
| `src/components/stats/RankProgress.tsx` | Tuiles économie/projection + liste des jalons | `progress` |
| `src/components/stats/LpChart.tsx` | Points de repère des jalons sur la courbe | `progress` |
| `src/components/stats/MatchList.tsx` | Pastille LP par match | `progress` |
| `src/state/client-context.tsx` | État de la vérification de mise à jour | `updates` |
| `src/state/accounts-context.tsx` | Annonce des changements de rang aux trois points d'entrée d'une synchro | `progress` |
| `electron/main.cjs` | `setWindowOpenHandler` → navigateur système ; `refreshTray()` | `tray-menu` |
| `electron/services/tray-menu.cjs` | Gabarit pur du menu du tray | — |

Les calculs restent dans `src/lib` et sont testés sans React ni Electron, conformément à la règle du dépôt.

## 4. Algorithme d'attribution

```ts
attributeLp(history: RankSnapshot[] | undefined, matches: MatchSummary[], queue: "solo" | "flex"): Map<string, LpAttribution>

interface LpAttribution {
  matchId: string;
  queue: "solo" | "flex";
  lp: number | null;                          // exact, échelle LP absolue (lpValue)
  group: { total: number; games: number } | null; // partagé quand plusieurs parties séparent deux snapshots
  before: RankSnapshot;
  after: RankSnapshot;
  change: "promoted" | "demoted" | null;
}
```

1. Parties candidates : file demandée, pas de remake (un remake ne compte ni victoire ni défaite), triées par fin de partie croissante.
2. Snapshots : classés (valeur LP absolue ≥ 0), chronologiques.
3. Pour chaque paire consécutive `(a, b)` : `n = (b.wins + b.losses) − (a.wins + a.losses)`. Si `n ≤ 0` (decay, correction, remise à zéro de saison) : rien à attribuer.
4. Candidates de la paire : non attribuées, terminées après `t(a) − 5 min` (l'entrée de league-v4 peut être en retard sur la fin réelle) et au plus tard à `t(b) + 2 min` (écart d'horloge entre le client et l'application).
5. Choix : les `n` dernières candidates dont la composition victoires/défaites correspond à `(b.wins − a.wins, b.losses − a.losses)` ; si aucune combinaison ne correspond, la paire n'attribue rien (mieux vaut ne rien dire qu'un chiffre faux).
6. `n = 1` → attribution exacte `lpValue(b) − lpValue(a)` ; `n ≥ 2` → attribution de groupe portée par chaque partie retenue, `games = n` même si le cache ne contient pas toutes les parties.
7. `change` : promotion/rétrogradation si `(tier, division)` diffère entre `a` et `b`.

Coût linéaire en nombre de snapshots et de parties ; recalculé par `useMemo` quand l'historique ou les matchs changent.

## 5. Interface

**Liste des matchs** — la pastille LP se place après le résultat. Exact : `+22 LP` (ton win) / `−17 LP` (ton loss). Groupe : `+38 LP /3` en gris, infobulle « Synced after 3 games: +38 LP in total, individual gains unknown ». Changement : `Promoted` en laiton / `Demoted` en gris, infobulle « Emerald IV → Emerald III ».

**Onglet Rank history** — au-dessus de la courbe, une rangée de tuiles : « Per win +24 », « Per loss −18 », « Next: Emerald I · 46 LP ≈ 4 wins at 55 % » (ou la raison de l'absence de projection). Sous la courbe, les jalons du plus récent au plus ancien (icône, libellé, date relative, « after 3W 1L »). Sur la courbe, un point laiton par promotion, rouge par rétrogradation, orange par decay.

**Insights** — la tuile « Accounts » (redondante avec l'en-tête) devient « Today » : `+45 LP` avec « 6 games · 4W 2L · 2 accounts », ou « No ranked game yet today ». La ladder gagne une colonne « Today » avant « 7 days ». Une section « Milestones » pleine largeur, entre la ladder et les cartes existantes : au plus huit jalons des 30 derniers jours, compte, file, date.

**Accounts** — la tuile « LP this week » mentionne « · +12 LP today » quand le jour a bougé.

**Barre latérale** — quand une version plus récente existe, le numéro de version du pied de page est suivi d'un bouton « 2.4.0 available » (icône Download) qui ouvre la release.

**Settings › About** — bouton « Check for updates », ligne d'état : « Up to date · checked 5 min ago », « Version 2.4.0 available — Download », ou l'erreur réseau. **Settings › Notifications** et **Client connection** : la description des notifications de résultat mentionne les promotions et rétrogradations.

## 6. Erreurs et garde-fous

| Situation | Comportement |
|---|---|
| Parties jouées application fermée | Attribution de groupe, jamais de chiffre exact inventé |
| Composition victoires/défaites incohérente | Aucune attribution pour la paire |
| Historique vide ou un seul snapshot | Pastilles absentes, tuiles masquées, projection nulle |
| Compte non classé, palier apex | Pas de projection (respectivement pas de cible, seuils dynamiques) |
| Premier snapshot d'un compte ajouté | Aucun toast « promoted » : seuls les changements entre deux observations sont annoncés |
| GitHub injoignable ou limité (403/404/réseau) | Vérification silencieuse au démarrage ; l'erreur n'apparaît que dans About après un clic sur « Check for updates » |
| `localStorage` indisponible | Vérification refaite à chaque démarrage, sans erreur |
| Version locale supérieure à la release (build de dev) | « Up to date » |

## 7. Tests

| Fichier | Couverture |
|---|---|
| `src/lib/progress.test.ts` | attribution exacte, groupe, composition incohérente, remakes ignorés, filtre par file, retard de l'API, jalons (promotion, rétrogradation, decay, decay avec rétrogradation), économie, projection (normale, non-classé, apex, échantillon trop petit, winrate insuffisant), bilan du jour, changement de rang entre deux comptes |
| `src/lib/rank-history.test.ts` | `wins`/`losses` ajoutés à `LpDelta` |
| `src/lib/updates.test.ts` | comparaison de versions, lecture d'une release (préfixe `v`, pré-release, brouillon), `checkForUpdate` avec `fetch` factice : cache respecté, `force`, erreurs HTTP et réseau |
| `electron/services/tray-menu.test.ts` | ordre Open / Connect / Quit, libellés et tri des comptes, rappel du compte cliqué, états désactivés (coffre vide, chemin client absent) |

Vérification visuelle par `npm run build && npm run smoke` avec des données de démo alignées : le compte principal reçoit des snapshots placés trois minutes après chaque partie classée, une promotion, et un decay sur le smurf.

## 8. Hors périmètre

Pas de stockage nouveau (tout est dérivé), pas de reconstitution des parties antérieures au suivi, pas de téléchargement automatique de l'installeur (le lien suffit), pas de mise à jour du numéro de version ni de tag — l'utilisateur publie lui-même.
