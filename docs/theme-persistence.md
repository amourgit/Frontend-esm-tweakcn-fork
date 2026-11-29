# Persistance, états, versions et propriété des thèmes

Le studio gère lui-même ses thèmes en base PostgreSQL, indépendamment de TokiForge. Le navigateur
(localStorage / IndexedDB) ne sert qu'à la continuité d'édition ; la vérité est en base.

## Modèle « à la GitHub »

| Notion | Table | Équivalent Git | Règle |
|---|---|---|---|
| **État** | `theme_revision` | commit | Chaque enregistrement ajoute un état (1, 2, 3…, sans trou, immuable, `parent_revision`, `message`, auteur). Un contenu identique à l'état courant ne crée rien. |
| **Version** | `theme_version` | tag / release | Étiquette numérotée posée sur **un état précis** (`revision_id`, notes). Un état porte au plus une version ; un numéro n'est jamais réutilisé. |
| **Thème** | `theme` | branche | Identité + instantané de l'état courant (`current_revision`) + dernière version publiée (`current_version`, NULL si aucune). |

Une modification n'est donc **pas forcément une nouvelle version** : elle crée un état ; on pose une
version quand on le décide, sur l'état voulu (le dernier ou un ancien). La **restauration** d'un état
crée un nouvel état (comme `git revert`) : l'historique n'est jamais réécrit.

Invariants (une transaction par écriture, thème verrouillé — `lib/themes/`) : l'instantané du thème
= contenu de l'état courant ; numéros sans trou ; unicité `(theme_id, revision)` et `(theme_id, version)`.

## Propriété et auteurs (projets personnels)

- **Thèmes système** (`source = BUILT_IN`, auteur = le système) : les 42 thèmes livrés + le **thème par
  défaut**. Lisibles par tous, chargés dans le studio quel que soit l'utilisateur, **jamais modifiables**.
- **Thèmes utilisateur** (`source = USER`) : visibles, modifiables, versionnables, restaurables et
  supprimables **uniquement par leur propriétaire**. Toute tentative d'un autre utilisateur est refusée
  comme « introuvable » (on ne révèle pas leur existence).
- **Dériver** : enregistrer une modification d'un thème système (ou « Save as a new theme ») crée un
  thème **appartenant à l'utilisateur**, auteur = cet utilisateur, avec `derivedFrom`
  (thème, état et version d'origine, relevés par le serveur).
- **Auteurs dans les métadonnées** : `metadata.author = { type: "system"|"user", id, name }` sur le thème
  et sur chaque état (l'auteur de CETTE modification). Les clés `author`, `derivedFrom`,
  `restoredFromRevision` sont réservées au serveur : le client ne peut pas les fournir.
- Les règles sont centralisées dans `lib/themes/permissions.ts` : quand la notion de **projet** arrivera,
  c'est là que seront branchées les permissions de projet (qui modifie, qui crée des versions…).

## Données personnalisées : rien ne se perd

Un thème peut porter plus que `light`, `dark` et les groupes de `tokens` du catalogue :

- **Groupes de tokens personnalisés** (`tokens.<groupe>.…`, ex. `brand`) et **`tokens.meta` structurée** : acceptés et conservés ; les variables CSS sont produites (`--<groupe>-<chemin>`).
- **Clés d'extension de premier niveau** (nom `a-z` + chiffres/`-`/`_`, valeur JSON pure, 256 Ko au total pour tout le thème) : conservées à la sauvegarde (le schéma ne les supprime plus), au chargement dans l'éditeur, dans les états/versions, l'export/import `egen-tokens.json` (clé `extensions`), l'API v1 et la synchronisation vers TokiForge. Jamais rendues en CSS.
- Code : `utils/extensions.ts` (mêmes règles que le noyau TokiForge). L'éditeur n'a pas encore de panneau pour ces données : elles se gèrent par import/API et sont préservées quand on édite le reste.
- Limite : tweakcn ne revalide pas la grammaire des valeurs de tokens (TokiForge le fait, et l'audit `/v1/sync/audit` signale un thème refusé).

## Sessions fictives (mode invité)

Tant que le backend de session n'est pas branché, le studio s'utilise **sans connexion** : en l'absence de
vraie session, l'appelant est rattaché à un **utilisateur fictif** (`guest-alice`, `guest-bob`,
`guest-carol`), créé en base à la demande (idempotent) pour respecter propriété et auteurs.

- Actif par défaut ; `STUDIO_GUEST_MODE=0|false|off` (lu à l'exécution) le désactive : la connexion redevient exigée.
- Point d'entrée serveur unique : `lib/session.ts` (`getAppSession`) ; côté client : `hooks/use-session.ts`
  (remplace `authClient.useSession()`). Une vraie session better-auth est toujours prioritaire.
- `GET /api/guest/session` : session courante + utilisateurs fictifs ; `POST` `{ userId }` : bascule (cookie
  `egen_guest_user`). Menu profil → « Fictive sessions » pour changer d'utilisateur et tester la propriété.
- Les comptes fictifs ne peuvent pas être supprimés. Le flux OAuth (`/oauth/authorize`) accepte aussi la
  session fictive : TokiForge peut obtenir un jeton lié à l'utilisateur fictif courant (pull `GET /api/v1/themes`).
- Branchement futur du backend : remplacer la résolution dans `getAppSession` et `GET /api/guest/session`
  (le contrat côté client ne change pas), puis passer `STUDIO_GUEST_MODE=0`.

## Thème par défaut

Un thème système comme les autres (`id = "default"`), repéré par l'attribut **`is_default`** (au plus
un, garanti par un index unique partiel). Le studio prend par défaut celui dont l'attribut est coché
(`defaultPresetId` dans le store) ; changer l'attribut change le thème par défaut.

## Seed des thèmes système

`utils/theme-presets.ts` est la **source du seed**, plus un chargement à l'exécution. Au démarrage
(`node migrate.cjs` dans le conteneur, `pnpm db:migrate` / `pnpm db:seed` en dev) : 42 thèmes + le thème
par défaut, chacun en **état 1 + version 1**. Idempotent (clé primaire = slug, `ON CONFLICT DO NOTHING`,
verrou consultatif, une transaction) ; un thème déjà présent n'est **jamais réécrit**. Les 19 presets
sans date sont ancrés au 2025-04-01 (`metadata.seed.createdAtEstimated`).

## Studio

- **Enregistrer** : sur son thème → « Save a state » (nom, description, *What changed?*, case « Also
  create version N ») ou « Save as a new theme » ; sur un thème système → copie dérivée.
- **History** : onglet *States* (ouvrir dans l'éditeur sans enregistrer, restaurer, créer une version sur
  un état) et onglet *Versions*. Les thèmes système y sont en lecture seule.
- **Theme details** (panneau de gauche, sous le sélecteur) : nom, type, auteur, version (+ états non
  publiés), versions, état courant, dates de création/modification, provenance, description, métadonnées.
- Code : `components/editor/theme-history/`, `components/editor/theme-info/`, `hooks/themes/`.

## API

- Server actions (`actions/themes.ts`) : `getSystemThemes`, `getThemes`, `getTheme`, `getThemeForEditor`,
  `getThemeDetails`, `getThemeRevisions`, `getThemeRevision`, `getThemeVersions`, `createTheme`,
  `saveThemeState`, `createThemeVersion`, `restoreThemeRevision`, `deleteTheme`.
- `GET /r/themes/<id>.json` : état courant depuis la base (thème par défaut compris), 404 si inconnu.
- `GET /api/v1/themes[/<id>]` : ajoute `description`, `version`, `revision`, `metadata` ; seulement les
  thèmes de l'utilisateur autorisé (pas les thèmes système).

## Tests

`__tests__/themes/` (PGlite, toutes les migrations) : reprise d'une base existante (0000→0002), seed,
états, versions, propriété/dérivation, fiche d'identité, store, lignes affichées.
