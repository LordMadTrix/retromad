import { describe, it, expect } from 'vitest';
import { parseLayout } from '../../theme-engine/parser';
import { ThemeMediaResolver } from '../../theme-engine/mediaResolver';
import {
  buildCompanyItems,
  buildGameItems,
  buildMainItems,
  buildPlaylistDefs,
  gameOfItem,
  LibraryData,
} from '../../theme-engine/collectionsProvider';
import { Company, Game, System } from '../../types/core';

const ctx = {
  themeBaseUrl: 'http://retromad-media.localhost/themes/Arcades/',
  collectionName: 'Super Nintendo',
  playlistName: 'all',
  collectionSize: 3,
  collectionIndex: 1,
};

const item = {
  id: 'game:g1',
  name: 'Chrono Trigger',
  metadata: {
    title: 'Chrono Trigger',
    year: '1995',
    manufacturer: 'Square',
    firstLetter: 'C',
    playCount: '7',
    isFavorite: 'true',
    numberPlayers: '1',
    fileBase: 'ct',
  },
  media: {
    logo: 'http://x/wheel.png',
    artwork_front: 'http://x/box.png',
    video: 'http://x/video.mp4',
  },
};

describe('mediaResolver', () => {
  const resolver = new ThemeMediaResolver(() => ctx);

  it('asset du thème : URL encodée sous la base du thème', () => {
    expect(resolver.themeAssetUrl('images/Game Shadow Degrade.png')).toBe(
      'http://retromad-media.localhost/themes/Arcades/images/Game%20Shadow%20Degrade.png'
    );
  });

  it('reloadableText : compteurs de collection calculés', () => {
    const el = parseLayout('<layout><reloadableText type="collectionIndex"/></layout>').elements[0];
    expect(resolver.resolveReloadable(el, item)).toEqual({ kind: 'text', text: '2' });
    const el2 = parseLayout('<layout><reloadableText type="collectionSize"/></layout>').elements[0];
    expect(resolver.resolveReloadable(el2, item)).toEqual({ kind: 'text', text: '3' });
    const el3 = parseLayout('<layout><reloadableText type="title"/></layout>').elements[0];
    expect(resolver.resolveReloadable(el3, item)).toEqual({ kind: 'text', text: 'Chrono Trigger' });
  });

  it('reloadableImage : types média du jeu résolus directement', () => {
    const el = parseLayout('<layout><reloadableImage type="logo"/></layout>').elements[0];
    expect(resolver.resolveReloadable(el, item)).toEqual({ kind: 'image', url: 'http://x/wheel.png' });
    const elv = parseLayout('<layout><reloadableImage type="video"/></layout>').elements[0];
    expect(resolver.resolveReloadable(elv, item)).toEqual({ kind: 'video', url: 'http://x/video.mp4' });
  });

  it('reloadableImage : types génériques vers medium_artwork du thème', () => {
    const el = parseLayout('<layout><reloadableImage type="isFavorite" mode="commonlayout"/></layout>').elements[0];
    expect(resolver.resolveReloadable(el, item)).toEqual({
      kind: 'image',
      url: 'http://retromad-media.localhost/themes/Arcades/collections/_common/medium_artwork/isFavorite/true.png',
    });
    const ely = parseLayout('<layout><reloadableImage type="year" mode="commonlayout"/></layout>').elements[0];
    expect(resolver.resolveReloadable(ely, item)?.kind).toBe('image');
  });

  it('reloadableImage : type vidéo étendu CoinOPS replie sur video', () => {
    const el = parseLayout('<layout><reloadableImage type="videoFULL"/></layout>').elements[0];
    expect(resolver.resolveReloadable(el, item)).toEqual({ kind: 'video', url: 'http://x/video.mp4' });
  });

  it('reloadableScrollingText : même résolution texte que reloadableText', () => {
    const el = parseLayout('<layout><reloadableScrollingText type="title"/></layout>').elements[0];
    expect(resolver.resolveReloadable(el, item)).toEqual({ kind: 'text', text: 'Chrono Trigger' });
  });

  it('textFormat et préfixes singulier/pluriel', () => {
    const one = parseLayout(
      '<layout><reloadableText type="numberPlayers" singlePostfix=" Player" pluralPostfix=" Players"/></layout>'
    ).elements[0];
    expect(resolver.resolveReloadable(one, item)).toEqual({ kind: 'text', text: '1 Player' });
    const two = { ...item, metadata: { ...item.metadata, numberPlayers: '2' } };
    expect(resolver.resolveReloadable(one, two)).toEqual({ kind: 'text', text: '2 Players' });
    const fmt = parseLayout('<layout><reloadableText type="year" textFormat="(%s)"/></layout>').elements[0];
    expect(resolver.resolveReloadable(fmt, item)).toEqual({ kind: 'text', text: '(1995)' });
  });

  it('reloadableVideo : vidéo du jeu, repli imageType si absente', () => {
    const el = parseLayout('<layout><reloadableVideo type="video" imageType="logo"/></layout>').elements[0];
    expect(resolver.resolveReloadable(el, item)).toEqual({ kind: 'video', url: 'http://x/video.mp4' });
    const sansVideo = { ...item, media: { logo: 'http://x/wheel.png' } };
    expect(resolver.resolveReloadable(el, sansVideo)).toEqual({ kind: 'image', url: 'http://x/wheel.png' });
  });

  it('reloadableAudio mode layout : fichier côté thème par nom de fichier du jeu', () => {
    const el = parseLayout('<layout><reloadableAudio type="music" mode="layout"/></layout>').elements[0];
    expect(resolver.resolveReloadable(el, item)).toEqual({
      kind: 'audio',
      url: 'http://retromad-media.localhost/themes/Arcades/collections/Super%20Nintendo/medium_artwork/music/ct.mp3',
    });
  });

  it('reloadableImage : repli developer -> manufacturer pour les artwork génériques', () => {
    const el = parseLayout('<layout><reloadableImage type="developer" mode="commonlayout"/></layout>').elements[0];
    expect(resolver.resolveReloadable(el, item)).toEqual({
      kind: 'image',
      url: 'http://retromad-media.localhost/themes/Arcades/collections/_common/medium_artwork/developer/Square.png',
    });
  });

  it('menu : vidéo prioritaire, sinon chaîne de repli artwork', () => {
    const menuVideo = parseLayout(
      '<layout><menu type="custom" imageType="video" videoType="video"><item selected="true"/></menu></layout>'
    ).elements[0].menu!;
    expect(resolver.resolveMenuItemMedia(menuVideo, item)).toEqual({ kind: 'video', url: 'http://x/video.mp4' });
    const sansVideo = { ...item, media: { artwork_front: 'http://x/box.png' } };
    expect(resolver.resolveMenuItemMedia(menuVideo, sansVideo)).toEqual({
      kind: 'image',
      url: 'http://x/box.png',
    });
    const menuLogo = parseLayout(
      '<layout><menu type="custom" imageType="logo"><item selected="true"/></menu></layout>'
    ).elements[0].menu!;
    expect(resolver.resolveMenuItemMedia(menuLogo, item)).toEqual({ kind: 'image', url: 'http://x/wheel.png' });
    const vide = { ...item, media: {} };
    expect(resolver.resolveMenuItemMedia(menuLogo, vide)).toBeNull();
  });
});

const company: Company = {
  id: 'nintendo',
  name: 'Nintendo',
  country: 'Japon',
  founded: 1889,
  logoText: 'Nintendo',
  accentColor: '#e60012',
  description: '',
  famousFranchises: [],
  consoles: [],
};
const snes: System = {
  id: 'snes',
  name: 'Super Nintendo',
  shortName: 'SNES',
  companyId: 'nintendo',
  manufacturer: 'Nintendo',
  releaseYear: 1990,
  generation: '16-bit',
  specs: { cpu: '', gpuOrAudio: '', resolution: '', media: '' },
  extensions: ['.sfc'],
  libretroSystemName: 'Nintendo - SNES',
  defaultCoreLinux: '',
  defaultCoreWindows: '',
  subfolder: 'snes',
  icon: '',
  themeColor: '#000',
  logoUrl: 'logos/snes.png',
  biosList: [],
};
const nes: System = { ...snes, id: 'nes', name: 'NES', releaseYear: 1983 };
const game = (id: string, title: string, favorite = false): Game => ({
  id,
  systemId: 'snes',
  title,
  cleanTitle: title,
  path: `roms/${id}.sfc`,
  filename: `${id}.sfc`,
  extension: '.sfc',
  size: 1,
  favorite,
  playCount: 0,
  metadata: { releaseDate: '1995-03-11', developer: 'Square', genres: ['RPG'], players: '1' },
  media: { wheel: 'wheels/ct.png', boxart2d: 'box/ct.png', video: 'videos/ct.mp4' },
});

const data: LibraryData = {
  companies: [company],
  systems: [snes, nes],
  games: [game('g2', 'Zelda', true), game('g1', 'Chrono Trigger')],
};

describe('collectionsProvider', () => {
  it('Main : firmes ayant des jeux, compteurs justes', () => {
    const items = buildMainItems(data);
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe('company:nintendo');
    expect(items[0].metadata.collectionSize).toBe('2');
  });

  it('niveau firme : systèmes triés par année, NES sans jeu exclue', () => {
    const items = buildCompanyItems(data, 'nintendo');
    expect(items.map((i) => i.id)).toEqual(['system:snes']);
    expect(items[0].media.logo).toContain('logos/snes.png');
  });

  it('niveau système : jeux triés, correspondance des médias RetroFE', () => {
    const items = buildGameItems(data, 'snes', 'all');
    expect(items.map((i) => i.name)).toEqual(['Chrono Trigger', 'Zelda']);
    const ct = items[0];
    expect(ct.media.logo).toContain('wheels/ct.png');
    expect(ct.media.artwork_front).toContain('box/ct.png');
    expect(ct.media.video).toContain('videos/ct.mp4');
    expect(ct.metadata.year).toBe('1995');
    expect(ct.metadata.genre).toBe('RPG');
    expect(ct.metadata.firstLetter).toBe('C');
    expect(gameOfItem(data, ct)?.id).toBe('g1');
  });

  it('playlist favoris : ne garde que les favoris', () => {
    const items = buildGameItems(data, 'snes', 'favorites');
    expect(items.map((i) => i.name)).toEqual(['Zelda']);
  });

  it('playlists complètes : définitions (complète, favoris, genres)', () => {
    const defs = buildPlaylistDefs(data, 'snes');
    expect(defs.map((d) => d.id)).toEqual(['all', 'favorites', 'genre:RPG']);
    expect(defs.find((d) => d.id === 'genre:RPG')?.name).toBe('RPG');
    // Aucun jeu joué : pas de playlist lastplayed.
    expect(defs.some((d) => d.id === 'lastplayed')).toBe(false);
  });

  it('playlist par genre et lastplayed (tri par récence)', () => {
    const data2: LibraryData = {
      ...data,
      games: [
        { ...game('g1', 'Chrono Trigger'), lastPlayed: '2026-12-20T10:00:00' },
        { ...game('g2', 'Zelda', true), lastPlayed: '2026-12-25T10:00:00', metadata: { genres: ['Aventure'] } },
        game('g3', 'F-Zero'),
      ],
    };
    expect(buildPlaylistDefs(data2, 'snes').map((d) => d.id)).toContain('lastplayed');
    expect(buildGameItems(data2, 'snes', 'lastplayed').map((i) => i.name)).toEqual(['Zelda', 'Chrono Trigger']);
    expect(buildGameItems(data2, 'snes', 'genre:Aventure').map((i) => i.name)).toEqual(['Zelda']);
    expect(buildGameItems(data2, 'snes', 'genre:RPG').map((i) => i.name)).toEqual(['Chrono Trigger', 'F-Zero']);
  });

  it('tri par année (menuSort) : dates croissantes, titre en départage', () => {
    const data3: LibraryData = {
      ...data,
      games: [
        { ...game('g9', 'Recent'), metadata: { releaseDate: '1994-01-01' } },
        { ...game('g8', 'Ancien'), metadata: { releaseDate: '1990-06-01' } },
      ],
    };
    expect(buildGameItems(data3, 'snes', 'all', 'year').map((i) => i.name)).toEqual(['Ancien', 'Recent']);
    expect(buildGameItems(data3, 'snes', 'all', 'title').map((i) => i.name)).toEqual(['Ancien', 'Recent']);
  });

  it('fileBase : nom de fichier sans extension pour les chemins du thème', () => {
    const items = buildGameItems(data, 'snes', 'all');
    expect(items[0].metadata.fileBase).toBe('g1');
  });

  it('métadonnées isFavorite/isLastPlayed au format yes/no', () => {
    const items = buildGameItems(data, 'snes', 'all');
    const fav = items.find((i) => i.name === 'Zelda');
    const other = items.find((i) => i.name === 'Chrono Trigger');
    expect(fav?.metadata.isFavorite).toBe('yes');
    expect(other?.metadata.isFavorite).toBe('no');
    expect(other?.metadata.isLastPlayed).toBe('no');
  });

  it('aucun favori : la playlist favorites n’est pas proposée', () => {
    const dataNoFav: LibraryData = {
      ...data,
      games: [game('g1', 'Chrono Trigger'), game('g3', 'F-Zero')],
    };
    expect(buildPlaylistDefs(dataNoFav, 'snes').map((d) => d.id)).not.toContain('favorites');
  });
});

describe('mediaResolver — correctifs d’audit V2', () => {
  it('type="time" : horloge résolue (plus de code mort)', () => {
    const el = parseLayout('<layout><reloadableText type="time"/></layout>').elements[0];
    const out = new ThemeMediaResolver(() => ctx).resolveReloadable(el, item);
    expect(out?.kind).toBe('text');
    expect(out && out.kind === 'text' ? out.text : '').toMatch(/^\d{2}:\d{2}$/);
  });

  it('textFormat + affixes : le nombre se lit sur la valeur brute', () => {
    const oneCtx = { ...ctx, collectionSize: 1 };
    const el = parseLayout(
      '<layout><reloadableText type="collectionSize" textFormat="(%s)" singlePrefix="PARTIE " pluralPrefix="PARTIES "/></layout>'
    ).elements[0];
    expect(new ThemeMediaResolver(() => oneCtx).resolveReloadable(el, item)).toEqual({
      kind: 'text',
      text: 'PARTIE (1)',
    });
    expect(new ThemeMediaResolver(() => ctx).resolveReloadable(el, item)).toEqual({
      kind: 'text',
      text: 'PARTIES (3)',
    });
  });

  it('reloadableVideo : imageType passe avant textFallback', () => {
    const noVideo = { ...item, media: { artwork_front: 'http://x/box.png' } };
    const el = parseLayout(
      '<layout><reloadableVideo type="video" imageType="artwork_front" textFallback="true"/></layout>'
    ).elements[0];
    expect(new ThemeMediaResolver(() => ctx).resolveReloadable(el, noVideo)).toEqual({
      kind: 'image',
      url: 'http://x/box.png',
    });
  });

  it('reloadableVideo : après échec de la vidéo du thème, imageType côté thème', () => {
    const el = parseLayout(
      '<layout><reloadableVideo type="video" mode="commonlayout" imageType="screenshot"/></layout>'
    ).elements[0];
    const resolver = new ThemeMediaResolver(() => ctx);
    const noVideo = { ...item, media: { screenshot: 'http://x/shot.png' } };
    const themedVideo =
      'http://retromad-media.localhost/themes/Arcades/collections/_common/medium_artwork/video/ct.mp4';
    expect(resolver.resolveReloadable(el, noVideo, { failedUrls: [themedVideo] })).toEqual({
      kind: 'image',
      url: 'http://retromad-media.localhost/themes/Arcades/collections/_common/medium_artwork/screenshot/ct.png',
    });
  });

  it('surcharge media.video appliquée aux vidéos', () => {
    const overCtx = { ...ctx, mediaOverrides: { video: 'custom/videos' } };
    const el = parseLayout('<layout><reloadableVideo type="video"/></layout>').elements[0];
    expect(new ThemeMediaResolver(() => overCtx).resolveReloadable(el, item)).toEqual({
      kind: 'video',
      url: 'http://retromad-media.localhost/custom/videos/ct.mp4',
    });
  });

  it('mode="system" seul : system_artwork de la collection (pas le média du jeu)', () => {
    const el = parseLayout('<layout><reloadableImage type="logo" mode="system"/></layout>').elements[0];
    expect(new ThemeMediaResolver(() => ctx).resolveReloadable(el, item)).toEqual({
      kind: 'image',
      url: 'http://retromad-media.localhost/collections/Super%20Nintendo/system_artwork/logo.png',
    });
  });

  it('échec en cascade : default.png en dernier recours', () => {
    const el = parseLayout('<layout><reloadableImage type="logo" mode="commonlayout"/></layout>').elements[0];
    const themed =
      'http://retromad-media.localhost/themes/Arcades/collections/_common/medium_artwork/logo/ct.png';
    // Toutes les candidates ont échoué (thème, puis logo du jeu).
    expect(
      new ThemeMediaResolver(() => ctx).resolveReloadable(el, item, {
        failedUrls: [themed, 'http://x/wheel.png'],
      })
    ).toEqual({
      kind: 'image',
      url: 'http://retromad-media.localhost/themes/Arcades/collections/_common/medium_artwork/logo/default.png',
    });
    // Sans échec du logo du jeu, c'est lui qui est servi.
    expect(
      new ThemeMediaResolver(() => ctx).resolveReloadable(el, item, { failedUrls: [themed] })
    ).toEqual({ kind: 'image', url: 'http://x/wheel.png' });
  });

  it('texte de fichier : le type story vient de fileTexts', () => {
    const el = parseLayout('<layout><reloadableScrollingText type="story"/></layout>').elements[0];
    const fileCtx = { ...ctx, fileTexts: { story: 'Il etait une fois un plombier.' } };
    expect(new ThemeMediaResolver(() => fileCtx).resolveReloadable(el, item)).toEqual({
      kind: 'text',
      text: 'Il etait une fois un plombier.',
    });
    expect(new ThemeMediaResolver(() => ctx).resolveReloadable(el, item)).toEqual({
      kind: 'text',
      text: '',
    });
  });

  it('texte mode="system" : métadonnées de la collection parente', () => {
    const el = parseLayout('<layout><reloadableText type="manufacturer" mode="system"/></layout>').elements[0];
    const parentCtx = {
      ...ctx,
      parentItem: { id: 'system:snes', name: 'Super Nintendo', metadata: { manufacturer: 'Nintendo' }, media: {} },
    };
    expect(new ThemeMediaResolver(() => parentCtx).resolveReloadable(el, item)).toEqual({
      kind: 'text',
      text: 'Nintendo',
    });
    // Sans mode system, c'est le fabricant du jeu.
    const el2 = parseLayout('<layout><reloadableText type="manufacturer"/></layout>').elements[0];
    expect(new ThemeMediaResolver(() => parentCtx).resolveReloadable(el2, item)).toEqual({
      kind: 'text',
      text: 'Square',
    });
  });

  it('type générique insensible à la casse (isfavorite -> yes.png)', () => {
    const yesItem = { ...item, metadata: { ...item.metadata, isFavorite: 'yes' } };
    const el = parseLayout('<layout><reloadableImage type="isfavorite" mode="commonlayout"/></layout>').elements[0];
    expect(new ThemeMediaResolver(() => ctx).resolveReloadable(el, yesItem)).toEqual({
      kind: 'image',
      url: 'http://retromad-media.localhost/themes/Arcades/collections/_common/medium_artwork/isfavorite/yes.png',
    });
  });

  it('reloadableAudio sans type : défaut "video" du format', () => {
    const el = parseLayout('<layout><reloadableAudio/></layout>').elements[0];
    const audioItem = { ...item, media: { video: 'http://x/video.mp4' } };
    // Type par défaut video -> le média video de l'item est la source.
    const out = new ThemeMediaResolver(() => ctx).resolveReloadable(el, audioItem);
    expect(out).toEqual({ kind: 'audio', url: 'http://x/video.mp4' });
  });

  it('type libre sans mode : arborescence collections des données (défaut RetroFE)', () => {
    const el = parseLayout('<layout><reloadableImage type="museumbox"/></layout>').elements[0];
    expect(new ThemeMediaResolver(() => ctx).resolveReloadable(el, item)).toEqual({
      kind: 'image',
      url: 'http://retromad-media.localhost/collections/Super%20Nintendo/medium_artwork/museumbox/ct.png',
    });
  });

  it('type libre sans mode : après échec de l’arbre, repli default.png des données', () => {
    const el = parseLayout('<layout><reloadableImage type="museumbox"/></layout>').elements[0];
    const failCtx = {
      ...ctx,
      // V3 : la cascade inclut les dossiers alias du même système.
      failedUrls: [
        'http://retromad-media.localhost/collections/Super%20Nintendo/medium_artwork/museumbox/ct.png',
        'http://retromad-media.localhost/collections/Super%20Nintendo%20Entertainment%20System/medium_artwork/museumbox/ct.png',
        'http://retromad-media.localhost/collections/SNES/medium_artwork/museumbox/ct.png',
      ],
    };
    expect(new ThemeMediaResolver(() => failCtx).resolveReloadable(el, item)).toEqual({
      kind: 'image',
      url: 'http://retromad-media.localhost/collections/Super%20Nintendo/medium_artwork/museumbox/default.png',
    });
  });

  it('item-collection : repli system_artwork du dossier propre (thèmes communautaires)', () => {
    const sysItem = {
      id: 'system:psx',
      name: 'Sony PlayStation',
      isCollection: true,
      metadata: { fileBase: 'Sony PlayStation' },
      media: {},
    };
    const sysCtx = {
      ...ctx,
      collectionName: 'Sony Interactive Entertainment',
      collectionPathName: 'Sony Interactive Entertainment',
    };
    // mode="layout", type libre : d'abord medium_artwork de la collection courante…
    const el = parseLayout('<layout><reloadableImage type="epcover" mode="layout"/></layout>').elements[0];
    expect(new ThemeMediaResolver(() => sysCtx).resolveReloadable(el, sysItem)).toEqual({
      kind: 'image',
      url: 'http://retromad-media.localhost/themes/Arcades/collections/Sony%20Interactive%20Entertainment/medium_artwork/epcover/Sony%20PlayStation.png',
    });
    // …puis, après échec, le system_artwork du dossier propre au système.
    const failCtx = {
      ...sysCtx,
      failedUrls: [
        'http://retromad-media.localhost/themes/Arcades/collections/Sony%20Interactive%20Entertainment/medium_artwork/epcover/Sony%20PlayStation.png',
      ],
    };
    expect(new ThemeMediaResolver(() => failCtx).resolveReloadable(el, sysItem, {
      failedUrls: failCtx.failedUrls,
    })).toEqual({
      kind: 'image',
      url: 'http://retromad-media.localhost/themes/Arcades/collections/Sony%20PlayStation/system_artwork/epcover.png',
    });
    // mode="systemlayout" : même repli après le system_artwork courant.
    const elTop = parseLayout('<layout><reloadableImage type="eptop" mode="systemlayout"/></layout>').elements[0];
    const failTop = {
      ...sysCtx,
      failedUrls: [
        'http://retromad-media.localhost/themes/Arcades/collections/Sony%20Interactive%20Entertainment/system_artwork/eptop.png',
      ],
    };
    expect(new ThemeMediaResolver(() => failTop).resolveReloadable(elTop, sysItem, {
      failedUrls: failTop.failedUrls,
    })).toEqual({
      kind: 'image',
      url: 'http://retromad-media.localhost/themes/Arcades/collections/Sony%20PlayStation/system_artwork/eptop.png',
    });
  });

  it('item feuille (jeu) : pas de repli system_artwork propre, seulement default.png', () => {
    const el = parseLayout('<layout><reloadableImage type="epcover" mode="layout"/></layout>').elements[0];
    const failCtx = {
      ...ctx,
      // V3 : la cascade inclut les dossiers alias du même système.
      failedUrls: [
        'http://retromad-media.localhost/themes/Arcades/collections/Super%20Nintendo/medium_artwork/epcover/ct.png',
        'http://retromad-media.localhost/themes/Arcades/collections/Super%20Nintendo%20Entertainment%20System/medium_artwork/epcover/ct.png',
        'http://retromad-media.localhost/themes/Arcades/collections/SNES/medium_artwork/epcover/ct.png',
      ],
    };
    expect(
      new ThemeMediaResolver(() => failCtx).resolveReloadable(el, item, {
        failedUrls: failCtx.failedUrls,
      })
    ).toEqual({
      kind: 'image',
      url: 'http://retromad-media.localhost/themes/Arcades/collections/Super%20Nintendo/medium_artwork/epcover/default.png',
    });
  });

  it('type média connu sans mode : le média scrapé de l’item reste prioritaire', () => {
    const el = parseLayout('<layout><reloadableImage type="logo"/></layout>').elements[0];
    expect(new ThemeMediaResolver(() => ctx).resolveReloadable(el, item)).toEqual({
      kind: 'image',
      url: 'http://x/wheel.png',
    });
  });
});

describe('mediaResolver — V3 (alias, vidéo étendue, hiscores)', () => {
  const BASE = 'http://retromad-media.localhost/themes/Arcades/';
  // Données : « Super Nintendo Entertainment System » (nom long) ;
  // le thème range son artwork sous « Super Nintendo » (alias).
  const longCtx = {
    themeBaseUrl: BASE,
    collectionName: 'Super Nintendo Entertainment System',
    playlistName: 'all',
    collectionSize: 1,
    collectionIndex: 0,
  };
  const sysItem = buildCompanyItems(data, 'nintendo').find((i) => i.name === 'Super Nintendo')!;

  it('alias : l’artwork système se lie sous le nom court du thème', () => {
    const el = parseLayout('<layout><reloadableImage type="epcover" mode="layout"/></layout>').elements[0];
    const long = 'Super%20Nintendo%20Entertainment%20System';
    const failedUrls = [
      `${BASE}collections/${long}/system_artwork/epcover.png`,
      `${BASE}collections/${long}/medium_artwork/epcover/Super%20Nintendo.png`,
      `${BASE}collections/Super%20Nintendo/medium_artwork/epcover/Super%20Nintendo.png`,
      `${BASE}collections/SNES/medium_artwork/epcover/Super%20Nintendo.png`,
      `http://retromad-media.localhost/collections/${long}/system_artwork/epcover.png`,
      `http://retromad-media.localhost/collections/${long}/medium_artwork/epcover/Super%20Nintendo.png`,
    ];
    expect(
      new ThemeMediaResolver(() => longCtx).resolveReloadable(el, sysItem, { failedUrls })
    ).toEqual({
      kind: 'image',
      url: `${BASE}collections/Super%20Nintendo/system_artwork/epcover.png`,
    });
  });

  it('vidéo étendue CoinOPS : le média direct du type gagne', () => {
    const el = parseLayout('<layout><reloadableVideo type="videoFULL"/></layout>').elements[0];
    const riche = { ...item, media: { videoFULL: 'http://x/full.mp4', video: 'http://x/v.mp4' } };
    expect(new ThemeMediaResolver(() => ctx).resolveReloadable(el, riche)).toEqual({
      kind: 'video',
      url: 'http://x/full.mp4',
    });
  });

  it('vidéo étendue CoinOPS : média exact en échec → repli vers la vidéo', () => {
    const el = parseLayout('<layout><reloadableVideo type="videoFULL"/></layout>').elements[0];
    const riche = { ...item, media: { videoFULL: 'http://x/full.mp4', video: 'http://x/v.mp4' } };
    // Le média exact est connu en échec : il ne doit pas bloquer le repli.
    expect(
      new ThemeMediaResolver(() => ctx).resolveReloadable(el, riche, {
        failedUrls: ['http://x/full.mp4'],
      })
    ).toEqual({ kind: 'video', url: 'http://x/v.mp4' });
  });

  it('vidéo étendue CoinOPS : repli ordonné vers la vidéo du jeu', () => {
    const el = parseLayout('<layout><reloadableVideo type="videoCAB"/></layout>').elements[0];
    const failedUrls = ['.mp4', '.webm', '.mkv', '.avi'].flatMap((ext) => [
      `${BASE}collections/Super%20Nintendo/medium_artwork/videoCAB/ct${ext}`,
      `http://retromad-media.localhost/collections/Super%20Nintendo/medium_artwork/videoCAB/ct${ext}`,
      `${BASE}collections/Super%20Nintendo%20Entertainment%20System/medium_artwork/videoCAB/ct${ext}`,
      `http://retromad-media.localhost/collections/Super%20Nintendo%20Entertainment%20System/medium_artwork/videoCAB/ct${ext}`,
    ]);
    expect(new ThemeMediaResolver(() => ctx).resolveReloadable(el, item, { failedUrls })).toEqual({
      kind: 'video',
      url: 'http://x/video.mp4',
    });
  });

  it('hiscores : vide propre sans donnée, texte quand la métadonnée existe', () => {
    const el = parseLayout('<layout><reloadableHiscores/></layout>').elements[0];
    expect(new ThemeMediaResolver(() => ctx).resolveReloadable(el, item)).toEqual({
      kind: 'text',
      text: '',
    });
    const avec = { ...item, metadata: { ...item.metadata, hiscores: 'AAA  10000\nBBB   5000' } };
    expect(new ThemeMediaResolver(() => ctx).resolveReloadable(el, avec)).toEqual({
      kind: 'text',
      text: 'AAA  10000\nBBB   5000',
    });
  });

  it('contrôles : les types nommés répondent la métadonnée ou vide', () => {
    const el = parseLayout('<layout><reloadableText type="ctrlType"/></layout>').elements[0];
    expect(new ThemeMediaResolver(() => ctx).resolveReloadable(el, item)).toEqual({
      kind: 'text',
      text: '',
    });
    const avec = { ...item, metadata: { ...item.metadata, ctrlType: 'trackball' } };
    expect(new ThemeMediaResolver(() => ctx).resolveReloadable(el, avec)).toEqual({
      kind: 'text',
      text: 'trackball',
    });
  });
});

describe('finition — affixes et casse du format (D5.1/D5.3)', () => {
  const resolver = new ThemeMediaResolver(() => ctx);
  it('pluralPrefix s’applique aux textes non numériques ; « 0 » prend singlePrefix + pluralPostfix', () => {
    const el = parseLayout(
      '<layout><reloadableText type="manufacturer" singlePrefix="[" pluralPrefix="Maker : " singlePostfix="]" pluralPostfix=" !"/></layout>'
    ).elements[0];
    expect(resolver.resolveReloadable(el, item)).toEqual({ kind: 'text', text: 'Maker : Square !' });
    const zero = parseLayout(
      '<layout><reloadableText type="playcount" singlePrefix="[" pluralPrefix="P:" singlePostfix="]" pluralPostfix="!"/></layout>'
    ).elements[0];
    const noPlays = { ...item, metadata: { ...item.metadata, playCount: '0' } };
    expect(resolver.resolveReloadable(zero, noPlays)).toEqual({ kind: 'text', text: '[0!' });
  });

  it('textFormat uppercase / lowercase transforme la chaîne composée', () => {
    const up = parseLayout('<layout><reloadableText type="manufacturer" textFormat="uppercase"/></layout>').elements[0];
    expect(resolver.resolveReloadable(up, item)).toEqual({ kind: 'text', text: 'SQUARE' });
    const low = parseLayout('<layout><reloadableText type="manufacturer" textFormat="lowercase"/></layout>').elements[0];
    expect(resolver.resolveReloadable(low, item)).toEqual({ kind: 'text', text: 'square' });
  });

  it('collectionIndexSize sans espaces : « 1/10 »', () => {
    const el = parseLayout('<layout><reloadableText type="collectionIndexSize"/></layout>').elements[0];
    const out = resolver.resolveReloadable(el, item);
    expect(out?.kind).toBe('text');
    expect(out && out.kind === 'text' ? out.text : '').toMatch(/^\d+\/\d+$/);
  });
});
