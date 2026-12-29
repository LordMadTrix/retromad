# Moteur de thèmes RetroFE pour RetroMad — Spécification V1

*Document d'étude et de spécification — rédigé le 2026-12-28. Aucun code d'application n'est modifié par ce document : il définit ce qui sera construit, dans quel ordre, et comment on le prouvera.*

## 0. Contexte et objectif

RetroMad est organisé en trois couches :

1. **Couche 1 — Administration** (page F12) : réglages, cœurs, BIOS, dossiers.
2. **Couche 2 — Gestion et Musée** : ludothèque, scraping, encyclopédie des 119 consoles.
3. **Couche 3 — Borne arcade** : l'interface plein écran que voit le joueur.

Décision de l'utilisateur : la couche 3 doit recevoir un **moteur de thèmes compatible RetroFE**, réimplémenté dans RetroMad, pour que les thèmes créés pour RetroFE/CoinOPS s'affichent dans RetroMad au lieu de l'affichage kiosque actuel fait maison.

**Principe juridique directeur** : RetroFE est sous **GNU GPL v3** (fichier `LICENSE.txt` à la racine du dépôt `CoinOPS-Official/RetroFE`). On réimplémente **le format** (structure XML, sémantique des éléments, comportements) à partir de la documentation et de l'observation du comportement — on ne copie **aucune ligne de code** de RetroFE. Copier ou traduire leur code C++ rendrait le résultat dérivé GPL v3, incompatible avec la distribution de RetroMad sous MIT. La compatibilité de format, elle, est l'objectif légitime : un format de fichier n'est pas un code.

Sources de cette étude :

- Dépôt `CoinOPS-Official/RetroFE` cloné le 2026-12-28 dans `D:\DEV\etude-retrofe\RetroFE` (documentation `docs/LAYOUTS.md` lue en entier, parseur `PageBuilder.cpp` sondé).
- Audit complet du code source du moteur par Gemini (rapport `RAPPORT-GEMINI-RETROFE.md`, document externe hors dépôt, 63 Ko, affirmations-clés vérifiées par sondages directs dans le code : balise `statusText` à `PageBuilder.cpp:702`, faute de frappe `easeonoutquintic` à `Tween.cpp:35`).
- Thème « Arcades » livré dans le dépôt, lu en entier (voir §2).
- Site officiel CoinOPS, https://coinops.pages.dev/ (glossaire et FAQ, lus le 2026-12-28).
- Code de RetroMad au commit `c4e59db` (cartographie de la couche 3 faite par lecture directe ; le rapport Claude Code commandé pour cette cartographie n'a pas abouti — voir §7).

---

## 1. Le format RetroFE — ce qu'il faut supporter

### 1.1 Structure d'un thème

Un thème est un dossier contenant :

- `layout.xml` : la scène principale ;
- `splash.xml` : l'écran de démarrage (vidéo d'intro, fondus) ;
- des variantes : `layout <ratio>.xml` (ex. `layout 16x9.xml`), `layout - <n>.xml` (écran `n` en multi-écrans) ;
- des surcharges par collection : `layouts/<thème>/collections/<collection>/layout/` remplace ou complète le layout pour cette collection ;
- des sous-dossiers d'assets : `images/`, `video/`, `sounds/`, `fonts/`, et `collections/_common/medium_artwork/<type>/` pour les images génériques du thème (par type de métadonnée : première lettre, fabricant, année…).

### 1.2 Scène et coordonnées

- `<layout width="1920" height="1080">` définit un **espace virtuel** mis à l'échelle sur l'écran réel ; police par défaut (`font`, `loadFontSize`, `fontColor`) au niveau racine.
- **20 couches** (`layer` 0 à 19), dessinées dans l'ordre.
- Attributs communs des éléments : `x`, `y`, `xOffset`, `yOffset`, `xOrigin`, `yOrigin` (`left/center/right`, `top/center/bottom`), `alpha`, `angle`, `width`, `height` (valeurs absolues, pourcentages ou `stretch`), `minWidth/maxWidth/minHeight/maxHeight`, `backgroundColor`, `layer`, `monitor` (multi-écrans).
- Effets : **reflet** (`reflection`, `reflectionDistance`, `reflectionScale`, `reflectionAlpha`) et **conteneur de rognage** (`containerX/Y/Width/Height` via `<container>` ou attributs).

### 1.3 Éléments

| Balise | Rôle |
|---|---|
| `image` | Image fixe du thème (`src` relatif au thème). |
| `video` | Vidéo fixe du thème (splash, fond animé), `numLoops`, `volume`. |
| `text` | Texte fixe (`value`). |
| `statusText` | Texte d'état du moteur (non documentée dans `docs/LAYOUTS.md`, présente dans le code, `PageBuilder.cpp:702`). |
| `menu` | Liste navigable. Types `custom` et `vertical` ; `itemDefaults` + `item` (avec `selected="true"`, `restart`, offsets) ; `imageType`/`videoType` choisissent le média affiché par item ; `orientation`, `spacing`, `scrollTime`, `scrollAcceleration`, `minScrollTime` règlent le défilement ; `menuIndex` distingue plusieurs menus synchronisés sur la même sélection. |
| `reloadableImage` | Image qui dépend de l'item sélectionné : `type` nommé (métadonnée) ou libre (fichier d'artwork). |
| `reloadableVideo` / `reloadableAudio` | Idem, en vidéo/son. |
| `reloadableText` | Texte de métadonnée de l'item sélectionné. |
| `reloadableScrollingText` | Idem, défilant si trop long. |
| `reloadableHiscores` | Table des meilleurs scores (données `hi2txt`/MAME ; non documentée, `PageBuilder.cpp:850`). |
| `sound` | Sons d'interface par événement : `load`, `unload`, `highlight`, `select`. |

### 1.4 Animations

Chaque élément peut porter des blocs `<onÉvénement>` contenant des `<set duration="s">` **séquentiels**, chacun contenant des `<animate type="propriété" from="…" to="…" algorithm="…"/>` **simultanés**.

- **34 balises d'événements sont parsées, 30 sont réellement émises** par le moteur (audit Gemini, `PageBuilder.cpp:1003-1047`, émissions dans `Page.cpp`) : `onEnter`, `onExit`, `onIdle`, `onMenuIdle`, `onMenuScroll`, `onPlaylistScroll`, `onHighlightEnter`, `onHighlightExit`, `onMenuEnter`, `onMenuExit`, `onGameEnter`, `onGameExit`, `onPlaylistEnter`, `onPlaylistExit`, `onPlaylistNext/PrevEnter/Exit`, `onMenuJumpEnter`, `onMenuJumpExit`, `onAttractEnter`, `onAttract`, `onAttractExit`, `onJukeboxJump`, `onGameInfoEnter/Exit`, `onCollectionInfoEnter/Exit`, `onBuildInfoEnter/Exit`. Les 4 `onMenuAction*` sont parsés mais **jamais émis** : les ignorer est fidèle.
- Filtres sur les blocs : `menuIndex` (`N`, `!N`, `<N`, `>N`, `i` = niveau courant), `playlist="nom1,nom2"` (vu dans le thème Arcades), `setting`.
- **Propriétés animables** : `x`, `y`, `xOrigin`, `yOrigin`, `xOffset`, `yOffset`, `width`, `height`, `maxWidth`, `maxHeight`, `angle`, `alpha`, `fontSize`, `backgroundAlpha`, `layer`, `containerX/Y/Width/Height`, `volume`, `restart`, `nop` (temporisation pure).
- **22 algorithmes d'easing** : `linear` + `easeIn/Out/InOut` × {quadratic, cubic, quartic, quintic, sine, exponential, circular}. Ce sont des fonctions mathématiques standard : le coût d'implémentation des 22 est faible. Pièges relevés dans le code d'origine (à ne pas reproduire, sauf si un thème en dépendait — aucun ne peut en dépendre utilement) : la clé `easeonoutquintic` (faute de frappe, `Tween.cpp:35`) fait retomber `easeInOutQuintic` sur `linear` ; pas de garde `duration = 0` sur sine/exponential/circular.
- `onMenuIdle` ne joue que si `onIdle` est vide et que le menu ne défile pas ; `onIdle` boucle. Sur les `<item>` de menu, le moteur **remplace** `onMenuScroll` par un tween de défilement automatique (`ScrollingList::resetTweens`).

### 1.5 Médias rechargeables et résolution de chemins

- `type` nommé (métadonnées) : `title`, `year`, `manufacturer`, `developer`, `genre`, `rating`, `score`, `ctrlType`, `numberButtons`, `numberPlayers`, `numberJoyWays`, `firstLetter`, `playCount`, `isFavorite`, `isLastPlayed`, `isLocked`, `isPaused`, `playlist…`, et pour les textes seuls : `collectionName`, `collectionSize`, `collectionIndex`, `collectionIndexSize`, `time`, `timeSpent`, `lastPlayed`, `duration`, `file` (attribut `location`).
- `type` **libre** = type d'artwork : aucun liste fermée. Le fichier est cherché dans `collections/<collection>/medium_artwork/<type>/<nom du jeu>.<ext>`, avec repli sur `system_artwork/`, puis `default.png`. Types créés par défaut par RetroFE : `artwork_back`, `artwork_front`, `bezel`, `logo`, `marquee`, `medium_back`, `medium_front`, `screenshot`, `screentitle`, `video`, `videoPlayer`, `videoSD` (+ `boxart`, `fanart` supportés).
- L'attribut `mode` change la base de résolution : `layout`, `system`, `common`, `systemlayout`, `commonlayout` (+ `menu`, présent dans le code mais inutilisé). Une clé `media.<type>` dans `settings.conf` peut surcharger le chemin d'un type.
- Extensions cherchées pour les images : PNG/JPG et **GIF/WebP animés** ; vidéos : MP4 et autres formats GStreamer.
- **Tolérance du parseur** : RetroFE utilise RapidXML en mode tolérant — les balises fermantes incohérentes sont acceptées (le thème Arcades ferme un `<reloadableText>` par `</text>` et un `<onMenuScroll>` par `</onMenuJumpScroll>`), mais la **casse des attributs est stricte** (le `maxheight` minuscule d'Arcades est silencieusement ignoré). Ces deux comportements font partie du format réel.

### 1.6 Collections, menus, configuration (côté données)

- `settings.conf` global : `layout` (thème actif), `firstCollection` (défaut `Main`), `firstPlaylist`, `cyclePlaylist`, réglages d'affichage et d'attract mode ; variantes `settings1.conf`…`settings15.conf` et `settings_saved.conf`.
- Par collection : `settings.conf` (`list.path`, `list.extensions`, `launcher`, `media.<type>`…), `include.txt`/`exclude.txt`/`exclude_all.txt`, sous-collections `<autre>.sub`, `playlists/*.txt` (dont les spéciales `favorites` et `lastplayed`, gérées automatiquement), `info/<jeu>.conf` (métadonnées libres par jeu), compteurs globaux `collections/playCount.txt` et `collections/timeSpent.txt`.
- Hiérarchie de navigation : **Main → collections (systèmes, catégories) → jeux**, avec profondeur de menu (`menuIndex`) et playlists filtrables (genre, année, fabricant… servent aussi de critères de saut : `letterUp/letterDown` sautent par valeur de métadonnée quand la playlist est triée dessus).
- Métadonnées des jeux : base SQLite interne (`meta.db`, sources HyperList/MAME/EmuArc) + fichiers `info/*.conf`.

---

## 2. Le thème de référence : « Arcades »

Thème livré dans le dépôt (`Package/Environment/Common/layouts/Arcades/`), cible de compatibilité V1. Contenu réel, lu en entier :

**Fichiers** : 10 XML — `layout.xml` (21 Ko, 376 lignes), `layout - 0.xml` (14 Ko, variante écran 0), `layout - 1.xml` (coquille vide de 115 octets), 4 layouts de second écran (~2 Ko : marquee plein écran sur `monitor="1"`), `layout 2nd screen - None.xml` (coquille vide), `splash.xml` (2,7 Ko) ; 22 images PNG ; 10 polices (TTF/OTF) ; 12 sons WAV ; 2 vidéos MP4 (`Intro.mp4`, `splash.mp4`) ; `attract.txt` vide ; `collections/_common/medium_artwork/` : **271 PNG** génériques en 5 types (`firstLetter` : 0-9 + A-Z, `manufacturer`, `playcount`, `playlist7`, `year`).

**`layout.xml`, élément par élément** :

- Racine 1920×1080, police `fonts/standard.ttf` ; 4 `<sound>` (`load`, `highlight`, `select`, `unload`).
- **Splash intégré** : vidéo `video/splash.mp4` plein écran (layer 18) + vignette + 3 images `IntroLogo*.png` (layers 19) qui zooment et s'estompent sur `onMenuIdle` (sets de 0,2 à 2,1 s, `easeinquadratic`).
- **Personnages conditionnels** : 3 images Ryu (layers 11-13, inclinées à 15°) qui n'apparaissent que si la playlist courante est une playlist Street Fighter (filtre `playlist=` sur `onEnter`), puis flottent en boucle sur `onIdle` (2 sets alternés, `x`/`y`/`angle`).
- **Voile d'attract** : `images/attract.png` (layer 19) qui monte à `alpha 0,8` sur `onAttract` et retombe sur `onAttractExit`.
- **Menu principal vidéo** (layer 6) : `menu type="custom"`, horizontal, `imageType="video"`, `videoType="video"` — la vidéo du jeu sélectionné occupe tout l'écran (item central 1980×1080, voisins décalés de ±285 px, `alpha 0`, `restart`) ; animations sur `onPlaylistEnter/Exit`, `onMenuJumpEnter/Exit`, `onMenuScroll` (volume à 0), `onMenuIdle` (volume à 0,5 après 0,3 s), `onGameEnter` (zoom 2475×1350, volume 0), `onGameExit` (retour), `onExit` (fondu volume). Paramètres de défilement : `scrollTime .24`, `scrollAcceleration .025`, `minScrollTime .08`.
- **Menu logos** (layer 10) : second `menu` synchronisé (`menuIndex="0"`, `imageType="logo"`) — roue de logos horizontale, item sélectionné à 500 px de large centré en haut (y=130), voisins à ±430 px, zoom 580 px sur `onPlaylistEnter`/`onMenuJumpEnter`.
- **Menu logos latéraux** (layer 3) : troisième `menu` synchronisé affichant 9 positions (±430 à ±1330 px) qui rétrécissent et s'effacent sur `onMenuIdle` prolongé (sets de 2,6 s puis 0,6 s).
- **Compteur de position** (layer 17, bas-droite) : `reloadableText type="collectionIndex"` + texte fixe `|` + `reloadableText type="collectionSize"`, `alpha 0,5`, masqués pendant `onGameEnter`.
- **Indicateurs de playlist/favori** (layers 17-18, bas-gauche) : 5 `reloadableImage` de types `playlist`, `isFavorite`, `playlist2`…`playlist5` en `mode="commonlayout"` (images génériques du thème), avec pulsations sur `onIdle` et resets sur `onPlaylistExit`.
- **Overlays** : `overlay.png` (alpha 0,85, layer 17) et deux dégradés d'ombre (dont un pivoté à 180°).
- **Transition de lancement** : `reloadableImage type="logo"` géant qui zoome en 4 sets sur `onGameEnter` ; deux images `ShutDown*.png` de 1920×2320 qui glissent verticalement sur `onEnter`/`onGameEnter`/`onGameExit`/`onExit` (effet de rideau au lancement et au retour de jeu).

**`splash.xml`** : vidéo `video/Intro.mp4` plein écran (montée de volume sur `onIdle`), image `Splash.png`, deux halos `Fire.png` pulsants, voile `hide.png` qui se lève puis revient (cycle ~19 s), + un voile dédié au second écran (`monitor="1"`).

**Ce que ce thème exige du moteur, dès la V1** : 3 menus synchronisés sur une même sélection, vidéo plein écran d'item + logos, animations conditionnées par playlist, compteurs de collection, images génériques `commonlayout`, transitions de lancement/retour de jeu, sons d'interface, splash vidéo. C'est un thème exigeant — bon choix de référence : un moteur qui l'affiche correctement couvre l'essentiel du format courant.

---

## 3. Ce que montrent les thèmes CoinOPS réels (au-delà du thème livré)

Source : site officiel https://coinops.pages.dev/ (génération ARISE, « Easter 2026 »).

- **Échelle** : les builds ARISE livrent **15 à 42 thèmes** pour 160 à 1 252 jeux (BP Edition PLUS : 665 jeux, 42 thèmes ; ARISE Max : 1 252 jeux, 15 thèmes ; Micro : 280 jeux, 42 thèmes ; Street Fighter : 15 jeux, 29 thèmes). Un même parc de jeux et d'artwork est donc habillé par des dizaines de thèmes interchangeables : la compatibilité « thèmes » est bien un format, pas un habillage unique.
- **Artwork par jeu** (`collections/<nom>/medium_artwork/<type>/`, fichiers nommés comme la ROM) : logos, **video snaps**, posters, box art, images de borne (cabinet), **bezels**, **marquees**. Les builds haut de gamme multiplient les types par jeu.
- **Types de vidéos multiples** : `video` (snap standard), `videoFULL`, `videoCAB`, `videoSD`, `videoATTRACT`, `videoDELUXE` (vidéo composite : jeu + artwork fusionnés), `videoANGLED`. Les thèmes choisissent le type qu'ils affichent.
- **Collections et playlists** : catégories par genre/contrôles/fabricant affichées dans les thèmes ; `include.txt`/`exclude.txt` par collection ; playlists texte (sous-vues filtrées) ; collections spéciales `favorites`/`lastplayed` automatiques ; `firstCollection` et launchers multiples (un même build offre plusieurs « vues » via des fichiers de réglages différents).
- **Fonctions d'ambiance** : attract mode (défilement automatique des vidéos après inactivité), marquees animés (images animées, PNG animés, vidéos) y compris **pendant le jeu**, vidéos simultanées, **double écran** (marquee/hi-scores sur le second), lecteur musical intégré (InigoBeats), splash screens vidéo au démarrage (8 variantes).
- **Public** : bornes d'arcade (contrôles XInput, ServoStik 4/8 voies, LEDBlinky) autant que PC de salon.

Conséquence pour le périmètre : le format « vivant » dépasse le seul thème Arcades — types de vidéos étendus, playlists et catégories comme collections de premier rang, double écran et marquees animés sont des usages réels et répandus. La V1 vise le format du dépôt officiel (thème Arcades) ; la diversité CoinOPS dimensionne les V2/V3 (§5).

---

## 4. Cartographie RetroMad : acquis et manques

### 4.1 Ce que la couche 3 actuelle fait déjà

- `src/components/KioskArcadeView.tsx` (~2 000 lignes) : parcours **Firmes → Systèmes → Jeux** en plein écran, barre supérieure (crédits, hasard, roulette défi, projecteur, aide, administration), jeu du jour, fonds vidéo par firme (`CompanyBackgroundVideo`, vidéos hébergées dans `media/company-videos/`), musique chiptune d'ambiance, verrouillage kiosque et plein écran via la commande Rust `set_kiosk_mode` (permission `core:window:allow-set-fullscreen` accordée).
- Navigation : clavier complet (flèches, Entrée, Échap/Retour) et **manette** (`src/hooks/useGamepad.ts`, consommé par la vue kiosque) ; retour Administration par F12 ou déverrouillage PIN.
- Lancement de jeu et retour : chaîne existante (lanceur Rust), avec le raccourci universel Select+Start pour quitter l'émulateur.
- Médias servis au WebView par un **protocole personnalisé** (`src-tauri/src/media_protocol.rs`, `retromad-media.localhost`) : le moteur de thèmes pourra servir les assets des thèmes par le même canal.

### 4.2 Données disponibles par jeu et par système

Modèles dans `src/types/core.ts` (miroir Rust dans `src-tauri/src/models.rs`) :

- **Game** : `title`, `cleanTitle`, `path`, `filename`, `region`, `favorite`, `playCount`, `lastPlayed`, `playTimeMinutes`, `crc32`, `md5`.
- **GameMetadata** : `releaseDate`, `developer`, `publisher`, `genres[]`, `players` (chaîne), `rating`, `synopsis`, `esrbOrPegi`, `coop`.
- **GameMedia** : `boxart2d`, `boxart3d`, `snap`, `titleScreen`, `wheel`, `video`, `manual`, `fanart` — **réellement alimentés** par le scraper Rust (`src-tauri/src/scraper.rs`) : ScreenScraper fournit vidéo MP4 (`media/videos/<id>.mp4`), boîte 3D, wheel, fanart, snap, manuel ; Libretro-Thumbnails fournit jaquette 2D, snap et écran-titre ; le scan local détecte aussi les fichiers posés près des ROMs (`<dossier roms>/videos/<rom>.mp4`, `wheels/<rom>.png`, `boxarts3d/…`). Stockage : `.retromad_data/media/{boxarts,boxarts3d,snaps,titles,wheels,videos,fanarts,manuals,company-videos}/` (arborescence créée par `src-tauri/src/storage.rs`).
- **System** : `name`, `manufacturer`, `releaseYear`, `generation`, `logoUrl`, specs, exposition musée ; 119 systèmes et 19 firmes en données usine (`src-tauri/data/*.json`).
- État réel constaté sur la machine de référence (Administration) : **bibliothèque de l'utilisateur complète, scraping à 100 % (toutes les jaquettes présentes)**.

### 4.3 Correspondance RetroFE ↔ RetroMad

| Type RetroFE | Source RetroMad | État |
|---|---|---|
| `title` | `Game.title` | ✅ |
| `year` | `GameMetadata.releaseDate` (année) | ✅ |
| `manufacturer` | `System.manufacturer` (+ `metadata.publisher` par jeu) | ✅ |
| `developer` | `GameMetadata.developer` | ✅ |
| `genre` | `GameMetadata.genres` | ✅ |
| `numberPlayers` | `GameMetadata.players` | ✅ (chaîne, ex. « 1-2 ») |
| `rating` | `GameMetadata.rating` | ✅ |
| `logo` | `GameMedia.wheel` (clear logo) | ✅ scrapé |
| `screenshot` | `GameMedia.snap` | ✅ |
| `screentitle` | `GameMedia.titleScreen` | ✅ |
| `artwork_front` / `boxart` | `GameMedia.boxart2d` | ✅ |
| `artwork_back` | — | ❌ pas de média « dos de boîte » |
| `medium_front` | `GameMedia.boxart3d` | ✅ (équivalent raisonnable) |
| `fanart` | `GameMedia.fanart` | ✅ |
| `video` | `GameMedia.video` | ✅ vidéo snap MP4 |
| `videoSD`, `videoPlayer` | repli sur `video` | ⚠️ un seul flux vidéo par jeu |
| `videoFULL`, `videoCAB`, `videoATTRACT`, `videoDELUXE`, `videoANGLED` | — | ❌ types CoinOPS étendus absents |
| `marquee` | — | ❌ aucun champ (ni jeu ni système) |
| `bezel` | — | ❌ (le BezelStudio de RetroMad est un outil d'édition, pas un média par jeu consommable) |
| `story` (texte) | `GameMetadata.synopsis` | ✅ en texte |
| `firstLetter` | dérivé de `Game.title` | ✅ calculable |
| `playCount` | `Game.playCount` | ✅ |
| `isFavorite` | `Game.favorite` | ✅ |
| `isLastPlayed` / `lastPlayed` / `timeSpent` | `Game.lastPlayed`, `Game.playTimeMinutes` | ✅ |
| `collectionName/Size/Index` | calculés par le moteur | ✅ |
| `playlist…` | favoris + `lastPlayed` ; playlists nommées : partielles (voir §4.4) | ⚠️ |
| `ctrlType`, `numberButtons`, `numberJoyWays` | — | ❌ ScreenScraper les connaît, RetroMad ne les stocke pas |
| `score` / hiscores (`reloadableHiscores`) | — | ❌ aucune donnée de high-scores |

### 4.4 Manques à combler (hors moteur ou en périphérie)

1. **Marquee par jeu** (et idéalement par système) : aucun champ, aucun scraping. Bloquant pour les layouts second écran et les thèmes qui affichent un marquee sur l'écran principal.
2. **Métadonnées de contrôles** (`ctrlType`, `numberButtons`, `joyWays`) : à ajouter à `GameMetadata` et au scraper ScreenScraper (chantier données séparé, petit).
3. **Playlists nommées** : RetroFE filtre une collection en playlists (par genre, année, fabricant, libres). RetroMad a favoris, historique et tris, mais pas d'objet « playlist nommée persistée » équivalent ; le moteur V1 peut générer les playlists dont Arcades a besoin (favoris) et traiter le reste en V2.
4. **Types de vidéos étendus CoinOPS** (`videoFULL`, `videoCAB`…) : pas de source dans RetroMad ; repli sur `video` acceptable.
5. **Hiscores** : aucune donnée ; `reloadableHiscores` restera sans contenu (élément à parser, jamais alimenté) tant qu'un chantier « scores MAME » n'existe pas.
6. **Lecture de fichiers de thèmes** : le frontend ne lit aujourd'hui que ses propres médias via le protocole maison. Il faut un accès contrôlé au dossier du thème (nouvelle commande Tauri de lecture d'assets ou extension du protocole média) — point d'architecture, §6.3.

---

## 5. Périmètres

### 5.1 V1 — le minimum prouvable (thème Arcades reconnaissable et navigable)

Objectif : charger le thème **Arcades** tel quel, afficher son écran principal et son splash, naviguer **Main → système → jeux → retour**, lancer un jeu et revenir, avec les animations principales jouées.

**Format supporté en V1** :

- Parseur XML **tolérant** (balises fermantes incohérentes acceptées, casse des attributs respectée à la RetroFE : un attribut mal casé est ignoré, pas corrigé), variantes `layout.xml` + `splash.xml` (variantes de ratio et d'écran : V2).
- Scène virtuelle mise à l'échelle, 20 couches, origines et offsets, pourcentages et `stretch`, `min/max`.
- Éléments : `image`, `video`, `text`, `menu`, `reloadableImage`, `reloadableText`, `sound`. (`statusText`, `reloadableScrollingText`, `reloadableVideo`, `reloadableAudio`, `reloadableHiscores`, `container` : V2.)
- Menus : `type="custom"` horizontal, `itemDefaults`/`item`, `selected`, `restart`, offsets, `imageType`/`videoType`, **plusieurs menus synchronisés** (`menuIndex`), paramètres de défilement (`scrollTime`, `scrollAcceleration`, `minScrollTime`).
- Rechargeables : types nommés du tableau §4.3 marqués ✅, types libres résolus vers les médias RetroMad (`logo`, `screenshot`, `screentitle`, `boxart`/`artwork_front`, `fanart`, `video`), modes `commonlayout` et `system` (les autres modes : V2), repli « média absent → élément invisible » (équivalent fonctionnel du `default.png` quand RetroMad n'a pas l'artwork).
- Animations : déclencheurs `onEnter`, `onExit`, `onIdle`, `onMenuIdle`, `onMenuScroll`, `onHighlightEnter/Exit`, `onMenuEnter/Exit`, `onGameEnter`, `onGameExit`, `onPlaylistEnter/Exit`, `onMenuJumpEnter/Exit`, `onAttractEnter/Attract/Exit` ; sets séquentiels ; propriétés `x`, `y`, `xOffset`, `yOffset`, `width`, `height`, `maxWidth`, `maxHeight`, `alpha`, `angle`, `volume`, `layer`, `nop` ; filtres `playlist=` et `menuIndex` ; **les 22 easings** (fonctions standard, faible coût) — validation prioritaire sur `linear` et `easeinquadratic`, les seuls qu'Arcades utilise massivement.
- Sons d'interface (`load`, `highlight`, `select`, `unload`) en Web Audio.
- Navigation clavier + manette (réutilisation de l'existant), playlists : collection complète + **favoris** ; compteur `collectionIndex/collectionSize`.
- Splash : `splash.xml` joué au démarrage de la couche 3 (vidéo + fondus), skippable par une touche.

**Critère d'acceptation V1** : les captures comparatives du §7 montrent le même écran (disposition, médias, textes) dans RetroFE réel et dans RetroMad, et le parcours complet de navigation fonctionne au clavier et à la manette.

### 5.2 V2 — fidélité élargie

- `reloadableScrollingText`, `reloadableVideo`, `reloadableAudio`, `statusText`, reflet, conteneur de rognage, GIF/WebP animés.
- Modes de résolution complets (`layout`, `common`, `systemlayout`, `commonlayout`, surcharges `media.<type>`), surcharges de layout par collection, variantes de ratio (`layout 16x9.xml`, `fixedResLayouts`), images génériques libres complètes (`manufacturer`, `year`, `playcount`… en `medium_artwork`).
- Menus `vertical`, playlists complètes (générées par métadonnée, `cyclePlaylist`, sauts par lettre/métadonnée), `firstLetter` en image, tris RetroFE (`list.menuSort`, `sortType`).
- Attract mode complet (cycles de playlists/collections selon les réglages `attractMode*`).
- Pages d'information (`onGameInfo*`, `onCollectionInfo*`) et jukebox si les thèmes cibles l'exigent.

### 5.3 V3 — fonctions avancées et chantiers données

- **Second écran** : attribut `monitor`, layouts `layout - <n>.xml`, marquee plein écran (exige le chantier données « marquee », §4.4-1).
- `reloadableHiscores` si un chantier « high-scores MAME » voit le jour.
- Métadonnées de contrôles dans le scraper (§4.4-2) pour alimenter `ctrlType`/`numberButtons`.
- Types de vidéos étendus CoinOPS (repli amélioré, puis support réel si une source apparaît).
- Sous-collections `.sub`, collections fusionnées, `info/*.conf` par jeu (métadonnées libres des thèmes).

---

## 6. Architecture proposée dans RetroMad

### 6.1 Module moteur (TypeScript pur, testable)

Nouveau dossier `src/theme-engine/` (aucune dépendance à React dans le cœur) :

- `parser.ts` — XML → arbre du thème. **Point dur** : les parseurs XML du WebView sont stricts ; le format réel exige la tolérance de RapidXML. Stratégie : pré-analyse réparatrice ciblée (réconcilier les balises fermantes orphelines connues : `</text>` pour `reloadableText`, fermetures `</on…>` croisées) puis parsing, ou parseur XML tolérant dédié. Le parseur ne doit **jamais** échouer sur un thème entier : élément illisible = élément ignoré + journal.
- `model.ts` — modèle de scène : éléments (propriétés de base issues de `ViewInfo`), tweens par événement, menus et leurs items, résolution des héritages `itemDefaults`.
- `runtime.ts` — machine à événements du moteur (enter/exit/idle/menuIdle/scroll/highlight/playlist/game…), horloge unique `requestAnimationFrame`, évaluation des tweens (sets séquentiels, `animate` simultanés, easings, boucles `onIdle`), gestion des volumes vidéo et des sons.
- `mediaResolver.ts` — `(collection, item, type, mode)` → URL affichable : correspondance du §4.3 vers les médias RetroMad (servis par le protocole `retromad-media.localhost`), cascade de repli (média du jeu → média système → image générique du thème en `commonlayout` → invisible).
- `collectionsProvider.ts` — adapte les données RetroMad (firmes/systèmes/jeux, favoris, historique) au modèle « collections / items / playlists » du moteur : Main → systèmes → jeux, playlist favoris.
- `easings.ts` — les 22 fonctions.

### 6.2 Rendu

Composant React `src/components/RetroFEThemeView.tsx` : la scène est montée en **DOM absolu** (un élément = une `div`/`img`/`video` positionnée dans le repère virtuel mis à l'échelle par transformation du conteneur). Choix DOM plutôt que canvas : texte et polices du thème (`@font-face` sur les TTF du thème, servis par le protocole média) y sont natifs, la vidéo aussi (`<video>`), et WebView2 décode les vidéos en matériel. Le runtime écrit les propriétés animées en styles/transforms ; React ne re-rend que sur changement de sélection ou de collection, pas à chaque frame.

### 6.3 Accès aux fichiers du thème

Le thème vit dans un dossier (décision §8-1). Le frontend ne peut pas lire un dossier arbitraire : deux options, à trancher à l'implémentation — (a) nouvelle commande Tauri `read_theme_file` limitée au dossier des thèmes déclaré dans les réglages ; (b) extension du protocole média existant pour servir aussi le dossier des thèmes. Dans les deux cas, aucun accès hors du dossier des thèmes.

### 6.4 Intégration à la couche 3

- Un réglage « Moteur de thèmes RetroFE » (activation + choix du thème) dans l'Administration ; quand il est actif, l'entrée en mode kiosque ouvre `RetroFEThemeView` au lieu de `KioskArcadeView`.
- La vue actuelle reste le **repli intégré** (aucun thème installé = comportement actuel inchangé).
- Le lancement de jeu depuis le moteur réutilise la chaîne existante ; `onGameEnter` joue avant le lancement, `onGameExit` au retour — exactement la sémantique des transitions d'Arcades.
- Plein écran et verrouillage : inchangés (commande `set_kiosk_mode`).

---

## 7. Stratégie de preuve

1. **Référence** : faire tourner le vrai RetroFE (binaire du dépôt cloné) avec le thème Arcades et une petite collection de test contrôlée (quelques jeux avec artwork complet : logo, snap, vidéo, jaquette). Captures de référence : splash, accueil au repos, défilement, sélection, transition de lancement, retour de jeu, attract.
2. **Même thème, mêmes données** dans RetroMad (les jeux de test importés dans RetroMad et scrapés) : mêmes captures, mêmes instants (états **finaux** des animations plutôt que frames intermédiaires, non reproductibles à l'image près).
3. **Grille de comparaison** : disposition et proportions des éléments (tolérance ~2 % de l'écran virtuel), médias affichés identiques, textes et compteurs identiques, sons déclenchés aux mêmes événements, navigation complète au clavier puis à la manette.
4. **Tests unitaires Vitest** sur le cœur : le `layout.xml` d'Arcades se parse sans perte (comptages d'éléments, de menus, d'animations attendus), résolution de chemins sur cas types, valeurs d'easing à t connu, tolérance (le fichier contient de vraies balises fermantes incohérentes : c'est un cas de test gratuit).
5. **Non-régression** : batterie habituelle (tsc, Vitest, cargo) et lancement réel de l'application à chaque lot.

*Limite de la présente étude* : la cartographie RetroMad (§4) repose sur la lecture directe du code au commit `c4e59db` par le coordinateur. Le rapport Claude Code commandé en parallèle n'a pas abouti (deux lancements sans rapport produit : le premier mort sur une erreur de modèle FreeLLM, le second relancé proprement mais resté sans sortie) ; les affirmations du §4 ont donc été vérifiées dans le code source directement, fichiers et lignes cités dans les notes d'étude. L'audit Gemini du moteur RetroFE, lui, a abouti et ses points-clés ont été re-vérifiés par sondage.

---

## 8. Décisions qui appartiendront à l'utilisateur

1. **Emplacement des thèmes** : dossier géré par RetroMad (dans ses données) ou dossier libre choisi par l'utilisateur (pratique pour déposer des thèmes CoinOPS téléchargés) ?
2. **Thème par défaut** : aucun thème livré (l'utilisateur apporte les siens), ou un thème maison au format RetroFE écrit pour RetroMad et livré avec ?
3. **Sort de la vue kiosque actuelle** : repli permanent sélectionnable, ou remplacement à terme quand le moteur sera prouvé ?
4. **Priorité V1** : fidélité visuelle d'Arcades d'abord, ou navigation/données d'abord avec animations simplifiées dans un premier temps ?
5. **Second écran (marquee)** : dans la feuille de route (V3) ou abandonné ?
6. **Chantiers données** (§4.4) : lancer l'enrichissement ScreenScraper (marquee, contrôles) en parallèle du moteur, ou après la V1 ?
7. **Nom de la fonction** dans l'interface (ex. « Thèmes RetroFE ») et son emplacement de réglage (Administration, pilier Borne & Ambiance).

---

## Annexe A — Fidélité visée par mécanisme (synthèse)

| Mécanisme | V1 | V2 | V3 |
|---|---|---|---|
| Scène virtuelle, couches, origines, % / stretch | ● | | |
| `image`, `video`, `text` fixes | ● | | |
| `menu` custom horizontal, multi-menus synchronisés | ● | | |
| `menu` vertical | | ● | |
| `reloadableImage` / `reloadableText` (types ✅ du §4.3) | ● | | |
| `reloadableScrollingText`, `reloadableVideo/Audio`, `statusText` | | ● | |
| `reloadableHiscores` | | | ● (si données) |
| Animations : déclencheurs cœur (enter/idle/scroll/game/playlist/jump/attract) | ● | | |
| Animations : info/jukebox, reflet, container | | ● | |
| Easings (22) | ● | | |
| Modes de résolution `commonlayout`, `system` | ● | | |
| Modes `layout`, `common`, `systemlayout`, surcharges `media.*` | | ● | |
| Playlists favoris | ● | | |
| Playlists complètes, sauts par métadonnée | | ● | |
| Splash (`splash.xml`) | ● | | |
| Variantes de ratio, surcharges par collection | | ● | |
| Attract mode complet | | ● | |
| Second écran / marquee | | | ● |
| Sons d'interface | ● | | |
| Tolérance du parseur (thèmes « sales ») | ● | | |

## Annexe B — Références

- Dépôt RetroFE : `D:\DEV\etude-retrofe\RetroFE` — `docs/LAYOUTS.md`, `RetroFE/Source/Graphics/PageBuilder.cpp`, `Page.cpp`, `Graphics/Animate/Tween.cpp`, `Graphics/Component/ReloadableMedia.cpp`, `LICENSE.txt` (GPL v3).
- Audit Gemini : `RAPPORT-GEMINI-RETROFE.md` (document externe, hors dépôt).
- Thème de référence : `Package/Environment/Common/layouts/Arcades/` dans le dépôt.
- Site officiel CoinOPS : https://coinops.pages.dev/ (glossaire : Artwork, Collection, medium_artwork, Video Types, Playlist, settings.conf ; FAQ builds ARISE).
- RetroMad : `src/components/KioskArcadeView.tsx`, `src/types/core.ts`, `src/hooks/useGamepad.ts`, `src-tauri/src/scraper.rs`, `src-tauri/src/storage.rs`, `src-tauri/src/media_protocol.rs`, `src-tauri/src/commands.rs` (`set_kiosk_mode`).
