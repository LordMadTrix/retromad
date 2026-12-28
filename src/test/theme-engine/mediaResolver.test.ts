import { describe, it, expect } from 'vitest';
import { parseLayout } from '../../theme-engine/parser';
import { ThemeMediaResolver } from '../../theme-engine/mediaResolver';
import {
  buildCompanyItems,
  buildGameItems,
  buildMainItems,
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
});
