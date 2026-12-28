import { describe, it, expect } from 'vitest';
import {
  LibraryData,
  SubCollectionDef,
  buildFilePlaylistItems,
  buildGameItems,
  buildSubCollectionItems,
  parseNameListFile,
  resolveNameListRefs,
  subCollectionToEngineItem,
} from '../../theme-engine/collectionsProvider';
import { Company, Game, System } from '../../types/core';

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
const gb: System = { ...snes, id: 'gb', name: 'Game Boy', releaseYear: 1989 };

const game = (id: string, systemId: string, filename: string, extra?: Partial<Game>): Game => ({
  id,
  systemId,
  title: filename.replace(/\.[^.]+$/, ''),
  cleanTitle: filename.replace(/\.[^.]+$/, ''),
  path: `roms/${filename}`,
  filename,
  extension: '.sfc',
  size: 1,
  favorite: false,
  playCount: 0,
  metadata: { genres: [], players: '1' },
  media: {},
  ...extra,
});

const data: LibraryData = {
  companies: [company],
  systems: [snes, gb],
  games: [
    game('m1', 'snes', 'Super Mario World (E).sfc'),
    game('m3', 'snes', 'Super Mario Bros 3 (E).sfc'),
    game('sf', 'snes', 'Street Fighter II (E).sfc'),
    game('tt', 'gb', 'Tetris (W).gb'),
  ],
};

describe('fichiers de noms RetroFE (playlists et .sub)', () => {
  it('parseNameListFile ignore commentaires et lignes vides', () => {
    expect(parseNameListFile('# commentaire\n\nSuper Mario World (E)\r\n  Tetris (W)  \n')).toEqual([
      'Super Mario World (E)',
      'Tetris (W)',
    ]);
  });

  it('resolveNameListRefs : local, croisé _Collection:jeu, et * = tout', () => {
    const refs = resolveNameListRefs(data, 'snes', [
      'Street Fighter II (E)',
      '_Game Boy:Tetris (W)',
      'Jeu Inconnu',
    ]);
    expect(refs.map((g) => g.id)).toEqual(['game:sf', 'game:tt']);
    const all = resolveNameListRefs(data, 'gb', ['*']);
    expect(all.map((g) => g.id)).toEqual(['game:tt']);
  });

  it('resolveNameListRefs déduplique et trie par titre', () => {
    const refs = resolveNameListRefs(data, 'snes', [
      'Super Mario World (E)',
      'Super Mario Bros 3 (E)',
      'Super Mario World (E)',
    ]);
    expect(refs.map((g) => g.id)).toEqual(['game:m3', 'game:m1']);
  });

  it('playlist fichier : l’ordre du fichier est conservé (ordre NON alphabétique)', () => {
    // Tetris avant Street Fighter : l'ordre alphabétique donnerait
    // l'inverse — ce test échouerait si le tri reprenait la main.
    const items = buildFilePlaylistItems(data, 'snes', {
      id: 'file:Plateformes',
      name: 'Plateformes',
      lines: ['_Game Boy:Tetris (W)', 'Street Fighter II (E)', 'Super Mario World (E)'],
    });
    expect(items.map((i) => i.id)).toEqual(['game:tt', 'game:sf', 'game:m1']);
    expect(items[0].metadata.fileBase).toBe('Tetris (W)');
  });

  it('sous-collection .sub : fichier vide = collection entière, lignes = sélection', () => {
    const def: SubCollectionDef = {
      name: 'V3 Favoris divers',
      files: [
        { collectionName: 'Super Nintendo', lines: [] },
        { collectionName: 'Game Boy', lines: ['Tetris (W)'] },
      ],
    };
    const items = buildSubCollectionItems(data, def);
    expect(items.map((i) => i.id).sort()).toEqual(['game:m1', 'game:m3', 'game:sf', 'game:tt']);
    const partial: SubCollectionDef = {
      name: 'V3 Partiel',
      files: [{ collectionName: 'Super Nintendo', lines: ['Street Fighter II (E)'] }],
    };
    expect(buildSubCollectionItems(data, partial).map((i) => i.id)).toEqual(['game:sf']);
  });

  it('item de sous-collection pour le menu Main', () => {
    const item = subCollectionToEngineItem({ name: 'V3 Favoris divers', files: [] }, 4);
    expect(item.id).toBe('sub:V3 Favoris divers');
    expect(item.isCollection).toBe(true);
    expect(item.metadata.collectionSize).toBe('4');
  });
});

describe('métadonnées V3 exposées par gameToEngineItem', () => {
  it('marquee : le média du jeu est exposé quand il existe', () => {
    const withMarquee: LibraryData = {
      ...data,
      games: [
        game('mq', 'snes', 'Marquee Game.sfc', { media: { marquee: 'media/marquees/mq.png' } }),
      ],
    };
    const items = buildGameItems(withMarquee, 'snes', 'all');
    expect(items[0].media.marquee).toBe('media/marquees/mq.png');
  });

  it('contrôles : absents sans source, exposés quand le modèle les porte', () => {
    const plain = buildGameItems(data, 'snes', 'all');
    expect(plain[0].metadata.ctrlType).toBeUndefined();
    expect(plain[0].metadata.numberButtons).toBeUndefined();
    expect(plain[0].metadata.joyWays).toBeUndefined();
    const withCtrl: LibraryData = {
      ...data,
      games: [
        game('ct', 'snes', 'Ctrl Game.sfc', {
          metadata: { genres: [], players: '1', ctrlType: 'joypad', numberButtons: '6', joyWays: '8' },
        }),
      ],
    };
    const items = buildGameItems(withCtrl, 'snes', 'all');
    expect(items[0].metadata.ctrlType).toBe('joypad');
    expect(items[0].metadata.numberButtons).toBe('6');
    expect(items[0].metadata.joyWays).toBe('8');
  });
});
