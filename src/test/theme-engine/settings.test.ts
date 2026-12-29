import { describe, it, expect } from 'vitest';
import {
  aspectRatioString,
  attractConfigFromConf,
  attractConfigSelonOption,
  attractCyclePlaylistOnlyFromConf,
  cyclePlaylistsFromConf,
  fixedResLayoutsFromConf,
  layoutFileCandidates,
  monitorLayoutCandidates,
  mediaOverridesFromConf,
  menuSortFromConf,
  parseSettingsConf,
} from '../../theme-engine/settings';

describe('settings.conf du thème', () => {
  it('parse les paires clé = valeur, ignore commentaires et lignes vides', () => {
    const conf = parseSettingsConf(
      ['# commentaire', '', 'layout = Arcades', 'attractModeTime=19', '; autre', 'ligne sans egal', 'media.video = collections/custom/videos'].join('\n')
    );
    expect(conf.layout).toBe('Arcades');
    expect(conf.attractModeTime).toBe('19');
    expect(conf['media.video']).toBe('collections/custom/videos');
    expect(Object.keys(conf)).toHaveLength(3);
  });

  it('attractConfigFromConf : conversions (ms -> s, plages de lancement)', () => {
    const cfg = attractConfigFromConf(
      parseSettingsConf(
        [
          'attractModeTime = 30',
          'attractModeNextTime = 10',
          'attractModePlaylistTime = 0',
          'attractModeMinTime = 200',
          'attractModeMaxTime = 2000',
          'attractModeFast = true',
          'attractModeLaunch = true',
          'attractModeLaunchMinMaxScrolls = 5,3',
        ].join('\n')
      )
    );
    expect(cfg.time).toBe(30);
    expect(cfg.nextTime).toBe(10);
    expect(cfg.playlistTime).toBe(0);
    expect(cfg.minScrollTime).toBeCloseTo(0.2);
    expect(cfg.maxScrollTime).toBeCloseTo(2);
    expect(cfg.fast).toBe(true);
    expect(cfg.launch).toBe(true);
    // La plage est normalisée (min <= max).
    expect(cfg.launchMinScrolls).toBe(3);
    expect(cfg.launchMaxScrolls).toBe(5);
  });

  it('attractConfigFromConf : conf vide -> aucun remplacement', () => {
    expect(attractConfigFromConf({})).toEqual({});
  });

  it('attractConfigSelonOption : option éteinte, time forcé à 0 quel que soit le conf', () => {
    const conf = parseSettingsConf('attractModeTime = 25\nattractModeNextTime = 5\nattractModeLaunch = true');
    const cfg = attractConfigSelonOption(conf, false);
    expect(cfg.time).toBe(0);
    // Les autres clés du thème restent lues (elles ne vivent qu'en attract).
    expect(cfg.nextTime).toBe(5);
    expect(cfg.launch).toBe(true);
  });

  it('attractConfigSelonOption : option éteinte et conf vide -> time 0 (le défaut du format ne démarre pas)', () => {
    expect(attractConfigSelonOption({}, false)).toEqual({ time: 0 });
  });

  it('attractConfigSelonOption : option allumée, le délai du thème s’applique comme avant', () => {
    const conf = parseSettingsConf('attractModeTime = 25\nattractModeNextTime = 5');
    expect(attractConfigSelonOption(conf, true)).toEqual(attractConfigFromConf(conf));
    expect(attractConfigSelonOption(conf, true).time).toBe(25);
    // Sans clé dans le conf, rien n'est forcé : le runtime garde ses défauts.
    expect(attractConfigSelonOption({}, true)).toEqual({});
  });

  it('cyclePlaylist et media.* ', () => {
    const conf = parseSettingsConf('cyclePlaylist = favorites, lastplayed\nmedia.logo = assets/logos\nmedia.video = assets/videos');
    expect(cyclePlaylistsFromConf(conf)).toEqual(['favorites', 'lastplayed']);
    expect(cyclePlaylistsFromConf({})).toBeUndefined();
    expect(mediaOverridesFromConf(conf)).toEqual({ logo: 'assets/logos', video: 'assets/videos' });
    expect(fixedResLayoutsFromConf(conf)).toBe(false);
    expect(fixedResLayoutsFromConf(parseSettingsConf('fixedResLayouts = true'))).toBe(true);
  });
});

describe('fichiers layout candidats', () => {
  it('aspectRatioString réduit le ratio', () => {
    expect(aspectRatioString(1920, 1080)).toBe('16x9');
    expect(aspectRatioString(1024, 768)).toBe('4x3');
    expect(aspectRatioString(2560, 1080)).toBe('64x27');
    expect(aspectRatioString(1280, 800)).toBe('8x5');
  });

  it('ordre : variante de ratio, puis layout.xml, fichiers écran en repli', () => {
    expect(layoutFileCandidates('16x9', false)).toEqual([
      'layout 16x9.xml',
      'layout.xml',
      'layout 16x9 - 0.xml',
      'layout - 0.xml',
    ]);
    expect(layoutFileCandidates('16x9', true)[0]).toBe('16x9layout.xml');
    expect(monitorLayoutCandidates('16x9')).toEqual(['layout 16x9 - 0.xml', 'layout - 0.xml']);
  });

  it('list.menuSort : year, title, ou absent', () => {
    expect(menuSortFromConf(parseSettingsConf('list.menuSort = year'))).toBe('year');
    expect(menuSortFromConf(parseSettingsConf('list.menuSort = title'))).toBe('title');
    expect(menuSortFromConf(parseSettingsConf('layout = Arcades'))).toBeUndefined();
  });
});

describe('finition — attractModeCyclePlaylist (D6)', () => {
  it('défaut false ; true seulement si le conf le déclare', () => {
    expect(attractCyclePlaylistOnlyFromConf({})).toBe(false);
    expect(attractCyclePlaylistOnlyFromConf({ attractModeCyclePlaylist: 'true' })).toBe(true);
    expect(attractCyclePlaylistOnlyFromConf({ attractModeCyclePlaylist: 'false' })).toBe(false);
  });
});
