# Summoner Vault — refonte UI/UX & nouvelles fonctionnalités (design)

Date : 2026-08-27 · Statut : validé en autonomie (consigne `/goal`) · Portée : renderer React + petites extensions Electron.

## 1. État des lieux

**Produit** : gestionnaire desktop (Electron + React + Tailwind/shadcn) de comptes League of Legends
personnels : identifiants chiffrés (AES-256-GCM, clé liée à la machine), rangs Solo/Flex, decay,
auto-login (nut-js), auto-accept / auto pick-ban / statut (LCU), stats détaillées par compte
(mastery, 30 derniers matchs), thèmes de fond, onboarding.

**Parcours clés** : ajouter un compte → voir ses rangs → se connecter en un clic → surveiller le decay →
(ponctuellement) ouvrir les stats détaillées → régler l'automatisation → Settings.

**Problèmes constatés**

| Zone | Constat |
|---|---|
| Navigation / hiérarchie | `Index.tsx` = 1 467 lignes ; 9 contrôles hétérogènes alignés dans le header (checkbox, combobox, select, 5 boutons icône dont "Quit" en rouge) sans regroupement. |
| Liste de comptes | Ligne à largeurs fixes (`min-w-[440px]`), actions "Edit/Delete" toujours visibles, notes jamais affichées, pas de tri, pas de tags, pas de WR (wins/losses non stockés). |
| Stats | Panneau basique (4 tuiles + top 5 mastery + 10 matchs). 33 appels API à chaque ouverture, aucun cache → limite dev key (100 req / 2 min) atteinte dès 3 ouvertures. `startTime` saison 2025 codé en dur. |
| États | Loader = boîte "Loading…" en bas à droite ; pas de skeleton ; erreurs API brutes ("Summoner not found: 403 Forbidden" alors que 403 = clé expirée). |
| Fiabilité | Réglages auto pick/ban jamais persistés (perdus à chaque lancement) ; dialogue de bienvenue réaffiché à chaque démarrage si "Skip" ; `updatedAt` sert à la fois de "dernière synchro" et de "dernière édition". |
| Design system | Tokens `--rank-*` référencés dans Tailwind mais jamais définis ; `App.css` = boilerplate Vite mort ; meta Lovable dans `index.html` ; police système par défaut ; champions DDragon chargés en `fr_FR` dans une UI anglaise. |
| Responsive | Fenêtre min 1200 px ; rien ne se réorganise en dessous. |

## 2. Direction UI/UX — « Hextech vault »

Un coffre-fort d'invocateur : sobre, dense mais lisible, où seule la *valeur gagnée* (rang, LP, records) brille.

**Palette (dark-first, l'app reste sombre)**

| Rôle | Valeur | Usage |
|---|---|---|
| Ground | `#0B0F1A` | fond application |
| Surface / Surface-2 | `#121A2B` / `#182238` | cartes, rail, popovers |
| Ink / Ink-muted | `#EAF0FA` / `#94A0B8` | texte |
| Primary (hextech teal) | `#22B8CF` | actions, focus, liens, série 1 des graphiques |
| Brass (laiton) | `#D6B35E` | ce qui est gagné : LP, records, MVP, top account — avec retenue |
| Win / Loss | `#3CCB7F` / `#F0595E` | résultat, toujours accompagné d'un libellé (W/L) |
| Decay | `#F59E0B` (≤ 7 j) / `#F0595E` (≤ 3 j) | pastilles decay, icône + texte |
| Tiers | couleurs d'identité du jeu (iron → challenger) | spine de ligne, chips de rang |

Les 6 thèmes existants (dark, darker, blue, purple, green, custom) sont conservés : ils décalent
la teinte du ground/surfaces uniquement.

**Typographie** : `Sora` (variable, self-hosted) pour le wordmark, titres de page et valeurs héros ;
`Inter` (variable, self-hosted) pour tout le reste ; `tabular-nums` uniquement dans les colonnes
alignées (LP, tableaux, ticks).

**Layout**

```
┌─ rail 256 px (→ 72 px) ─┬──────────────────────────────────────────────┐
│ ◆ Summoner Vault        │ Accounts · 5 accounts · 2 need attention      │
│ Accounts / Insights /   │ [search ⌘K] [rank ▾] [region ▾] [tag ▾] [sort]│
│ Settings                │ ┌ tiles: Top account · Ranked games · WR · Decay ┐│
│ ── League client ──     │ ┃ avatar  Name#TAG  [Main]   ◈ Emerald II 54 LP ▂▃▅ +34 │
│ ● Connected · Name#TAG  │ ┃ lvl · region · synced    58 % · 120 g     [Connect] ⋯ ⌄│
│ status ▾  · sign out    │ ┃ …                                             │
│ ── Automation ──        │                                                │
│ ⏻ auto accept           │                                                │
│ ⏻ auto pick/ban [pick][ban]                                              │
│ v1.4.0            quit  │                                                │
└─────────────────────────┴──────────────────────────────────────────────┘
```

**Signature** : la ligne de compte porte une *spine* colorée par tier (l'information la plus
importante du produit) et, dès qu'un historique existe, une sparkline LP + delta 7 j — le coffre
montre la trajectoire, pas seulement l'état.

**Motion** : expansion de ligne animée, stepper de connexion avec barre de progression, apparition
des lignes en cascade au chargement (une fois), tout sous `motion-safe`.

**Copy** : sentence case, verbes d'action ("Connect", "Sync all", "Add account", "Export backup"),
erreurs qui disent quoi faire ("Riot API key expired or invalid. Update it in Settings.").

## 3. Fonctionnalités — évaluation

| Feature | Valeur | Complexité | Décision |
|---|---|---|---|
| Overview strip (tuiles : top account, ranked games, WR moyen, alertes decay) | Haute | Faible | ✅ v1 |
| WR / wins-losses / niveau / hot-streak / veteran / fresh-blood sur la fiche (données déjà renvoyées par l'API) | Haute | Faible | ✅ v1 |
| Historique de rang & LP (snapshot à chaque synchro, sparkline, graphique, delta 7 j) | Haute | Moyenne | ✅ v1 |
| Tri (rang, LP, nom, decay, dernière synchro) + ordre manuel conservé | Haute | Faible | ✅ v1 |
| Tags par compte + filtre | Moyenne | Faible | ✅ v1 |
| Copier login / mot de passe, révéler | Haute | Faible | ✅ v1 |
| Cache de matchs immuable + stale-while-revalidate des stats | Haute (rate limit) | Moyenne | ✅ v1 |
| Forme récente (streaks, 10 derniers W/L), perf par champion, par rôle | Haute | Faible (post-cache) | ✅ v1 |
| Records / highlights & score MVP par game | Moyenne | Faible | ✅ v1 |
| Duos fréquents (coéquipiers récurrents) | Moyenne | Faible | ✅ v1 |
| Page Insights (ladder de mes comptes, distribution par tier, watchlist decay, records) | Haute | Moyenne | ✅ v1 |
| Statut client en direct (compte connecté surligné, "Active"), sign-out LCU | Haute | Faible | ✅ v1 |
| Persistance auto pick/ban, fix dialogue bienvenue, erreurs API lisibles | Haute | Faible | ✅ v1 |
| Sauvegarde export/import chiffrée par passphrase | Haute | Moyenne | ✅ v1 |
| Notifications decay (OS) | Moyenne | Faible | ✅ v1 (opt-in) |
| Raccourcis clavier (⌘K, ⌘N, ⌘R) | Moyenne | Faible | ✅ v1 |
| Comparaison côte-à-côte de deux comptes | Moyenne | Moyenne | ⏭ v-next |
| Achievements / badges gamifiés | Faible-moyenne | Moyenne | ⏭ v-next |
| Automatisations Discord | Faible (outil local) | Haute | ✖ |
| Rivalités / synergies inter-équipe | Faible (pas d'équipe suivie) | Haute | ✖ |

## 4. Architecture cible (renderer)

```
src/
  state/    accounts-context.tsx (comptes, synchro, login, stats)  · client-context.tsx (LCU, automation)
  lib/      riot-api.ts (+puuid, +wins/losses, erreurs typées, matchs enrichis)
            stats-cache.ts · stats.ts · rank.ts · rank-history.ts · format.ts · backup.ts · notifications.ts
  components/layout/   AppShell · Sidebar
             account/  AccountRow · AccountDetails (tabs) · AccountDialog · LoginProgress · RankChip · DecayPill
             stats/    StatTile · FormDots · LpChart · ChampionTable · MatchList · RecordsGrid
             common/   EmptyState · ErrorState · PageHeader · OnboardingGuide
  pages/    AccountsPage · InsightsPage · SettingsPage
```

Electron : persistance pick/ban dans `settings.json`, canal `lol:client-status` (push + get),
`lol:client:logout`, `app:version:get`, `setAppUserModelId` pour les notifications.

Tests : vitest sur la logique pure (stats, rank, rank-history, decay, backup, erreurs API).

## 5. Hors périmètre

Pas de changement de `productName`/`appId` (impact installateur), pas de light mode, pas de
refonte des services d'automatisation (login-manager, champion-select).
