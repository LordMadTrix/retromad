import { describe, it, expect, vi } from 'vitest';
import { parseLayout } from '../../theme-engine/parser';
import { attractConfigSelonOption, parseSettingsConf } from '../../theme-engine/settings';
import {
  DEFAULT_ATTRACT_CONFIG,
  EngineItem,
  ResolvedMedia,
  RuntimeHost,
  ThemeRuntime,
  resolveBaseProps,
} from '../../theme-engine/runtime';

const XML = `
<layout width="1920" height="1080" font="fonts/standard.ttf" loadFontSize="32" fontColor="ffffff">
  <sound type="load" src="sounds/load.wav" />
  <sound type="highlight" src="sounds/highlight.wav" />
  <image src="images/fond.png" x="0" y="0" width="1920" height="1080" layer="0" alpha="0">
    <onEnter><set duration="1"><animate type="alpha" to="1"/></set></onEnter>
    <onMenuIdle><set duration="0.5"><animate type="alpha" to="0.2"/></set></onMenuIdle>
  </image>
  <image src="images/perso.png" x="100" y="0" width="200" height="200" layer="5" alpha="0">
    <onEnter><set duration="0.001"><animate type="alpha" to="1" playlist="street fighter"/></set></onEnter>
    <onIdle>
      <set duration="1"><animate type="x" to="200" algorithm="easeinquadratic"/></set>
      <set duration="1"><animate type="x" to="100" algorithm="easeinquadratic"/></set>
    </onIdle>
  </image>
  <menu menuIndex="0" type="custom" imageType="logo" orientation="horizontal" scrollTime="0.24" layer="6">
    <itemDefaults x="center" y="130" xOrigin="center" yOrigin="center" alpha="0" width="232" spacing="10" layer="10"/>
    <item xOffset="-430"/>
    <item selected="true" alpha="1" width="500">
      <onGameEnter><set duration="0.5"><animate type="alpha" to="0"/></set></onGameEnter>
      <onGameExit><set duration="0.5"><animate type="alpha" to="1"/></set></onGameExit>
    </item>
    <item xOffset="430"/>
  </menu>
  <reloadableText type="collectionSize" x="1865" y="1040" fontSize="30" alpha="0.5" layer="17">
  </text>
</layout>`;

function makeItems(n: number): EngineItem[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `jeu-${i}`,
    name: `Jeu ${i}`,
    metadata: { title: `Jeu ${i}` },
    media: { logo: `logos/jeu-${i}.png` },
  }));
}

function makeHost(): RuntimeHost & { sounds: string[] } {
  const sounds: string[] = [];
  return {
    sounds,
    playSound: (t) => sounds.push(t),
    resolveReloadable: (el, item) => {
      if (el.props.type === 'collectionSize') return { kind: 'text', text: '42' } as ResolvedMedia;
      if (el.props.type === 'collectionIndex') return { kind: 'text', text: '1' } as ResolvedMedia;
      void item;
      return null;
    },
    resolveMenuItemMedia: (_menu, item) =>
      item.media.logo ? ({ kind: 'image', url: item.media.logo } as ResolvedMedia) : null,
  };
}

describe('runtime — animations d’éléments', () => {
  it('onEnter interpole alpha de 0 à 1 en 1 s (linéaire)', () => {
    const rt = new ThemeRuntime(parseLayout(XML), makeHost());
    rt.setCollection(makeItems(5), 'Main');
    rt.enter();
    const fond = () => rt.getSnapshot().find((n) => n.key === 'el-0')!;
    expect(fond().props.alpha).toBe(0);
    rt.tick(0.5);
    expect(fond().props.alpha).toBeCloseTo(0.5);
    rt.tick(0.5);
    expect(fond().props.alpha).toBeCloseTo(1);
  });

  it('onMenuIdle se déclenche après le repos du menu', () => {
    const rt = new ThemeRuntime(parseLayout(XML), makeHost());
    rt.setCollection(makeItems(5), 'Main');
    rt.enter();
    rt.tick(1); // fin de onEnter (alpha 1)
    rt.tick(0.7); // délai de repos dépassé -> onMenuIdle démarre
    rt.tick(0.5); // fin du set onMenuIdle
    const fond = rt.getSnapshot().find((n) => n.key === 'el-0')!;
    expect(fond.props.alpha).toBeCloseTo(0.2);
  });

  it('filtre playlist : le pas conditionné ne joue que sur la bonne playlist', () => {
    const rt = new ThemeRuntime(parseLayout(XML), makeHost());
    rt.setCollection(makeItems(5), 'Main');
    rt.enter();
    rt.tick(0.1);
    const perso = () => rt.getSnapshot().find((n) => n.key === 'el-1')!;
    expect(perso().props.alpha).toBe(0); // playlist « all » : filtré
    rt.setPlaylist('street fighter');
    rt.dispatch('onEnter');
    rt.tick(0.1);
    expect(perso().props.alpha).toBe(1);
  });

  it('onIdle boucle : x oscille entre 100 et 200', () => {
    const rt = new ThemeRuntime(parseLayout(XML), makeHost());
    rt.setCollection(makeItems(5), 'Main');
    rt.enter();
    const perso = () => rt.getSnapshot().find((n) => n.key === 'el-1')!;
    rt.tick(1); // fin set 1 : x = 200
    expect(perso().props.x).toBeCloseTo(200);
    rt.tick(1); // fin set 2 : x = 100
    expect(perso().props.x).toBeCloseTo(100);
    rt.tick(0.5); // boucle repartie, easeInQuad(0.5)=0.25 -> 125
    expect(perso().props.x).toBeCloseTo(125);
  });
});

describe('runtime — menus synchronisés et défilement', () => {
  it('moveSelection décale la sélection, joue le son highlight et anime le défilement', () => {
    const host = makeHost();
    const rt = new ThemeRuntime(parseLayout(XML), host);
    rt.setCollection(makeItems(5), 'Main');
    rt.enter();
    rt.moveSelection(1);
    expect(rt.selectedIndex).toBe(1);
    expect(host.sounds).toContain('highlight');
    rt.tick(0.24); // fin du scrollTime
    const nodes = rt.getSnapshot().filter((n) => n.kind === 'menuItem');
    const selected = nodes.find((n) => n.selected);
    expect(selected?.itemId).toBe('jeu-1');
    // L'emplacement central affiche le logo du jeu sélectionné
    expect(selected?.media).toEqual({ kind: 'image', url: 'logos/jeu-1.png' });
    // Les voisins sont les jeux adjacents
    const ids = nodes.map((n) => n.itemId).sort();
    expect(ids).toContain('jeu-0');
    expect(ids).toContain('jeu-2');
  });

  it('le défilement boucle (wrap) en fin de collection', () => {
    const rt = new ThemeRuntime(parseLayout(XML), makeHost());
    rt.setCollection(makeItems(3), 'Main');
    rt.enter();
    rt.jumpTo(2);
    rt.moveSelection(1);
    expect(rt.selectedIndex).toBe(0);
  });

  it('onGameEnter / onGameExit animent l’item sélectionné', () => {
    const rt = new ThemeRuntime(parseLayout(XML), makeHost());
    rt.setCollection(makeItems(5), 'Main');
    rt.enter();
    rt.gameEnter();
    rt.tick(0.5);
    let selected = rt.getSnapshot().find((n) => n.kind === 'menuItem' && n.selected)!;
    expect(selected.props.alpha).toBeCloseTo(0);
    rt.gameExit();
    rt.tick(0.5);
    selected = rt.getSnapshot().find((n) => n.kind === 'menuItem' && n.selected)!;
    expect(selected.props.alpha).toBeCloseTo(1);
  });

  it('reloadableText reçoit son texte du résolveur', () => {
    const rt = new ThemeRuntime(parseLayout(XML), makeHost());
    rt.setCollection(makeItems(5), 'Main');
    const node = rt.getSnapshot().find((n) => n.kind === 'reloadableText');
    expect(node?.media).toEqual({ kind: 'text', text: '42' });
  });

  it('changePlaylist émet les événements playlist (paire + Next/Prev)', () => {
    const rt = new ThemeRuntime(parseLayout(XML), makeHost());
    rt.setCollection(makeItems(5), 'Main');
    const spy = vi.spyOn(rt, 'dispatch');
    rt.changePlaylist('favorites');
    expect(spy.mock.calls.map((c) => c[0])).toEqual([
      'onPlaylistExit',
      'onPlaylistNextExit',
      'onPlaylistEnter',
      'onPlaylistNextEnter',
    ]);
    expect(rt.playlistName).toBe('favorites');
    spy.mockClear();
    rt.changePlaylist('all', -1);
    expect(spy.mock.calls.map((c) => c[0])).toEqual([
      'onPlaylistExit',
      'onPlaylistPrevExit',
      'onPlaylistEnter',
      'onPlaylistPrevEnter',
    ]);
  });
});

describe('runtime — éléments rechargeables V2', () => {
  const XML2 = `
<layout width="1920" height="1080">
  <reloadableVideo type="video" selectedOffset="1" x="0" y="0" width="640" height="360"/>
  <reloadableScrollingText type="title" x="0" y="500" width="100" fontSize="30" scrollingSpeed="50"/>
  <statusText x="0" y="1000" fontSize="20"/>
</layout>`;

  function makeHost2(): RuntimeHost {
    return {
      playSound: () => undefined,
      getStatusText: () => 'ETAT-TEST',
      resolveReloadable: (el, item) => {
        if (el.kind === 'reloadableVideo') {
          return item ? { kind: 'video', url: `videos/${item.id}.mp4` } : null;
        }
        if (el.kind === 'reloadableScrollingText') {
          return { kind: 'text', text: item?.metadata.title ?? '' };
        }
        return null;
      },
      resolveMenuItemMedia: () => null,
    };
  }

  it('selectedOffset : le rechargeable vise l’item décalé', () => {
    const rt = new ThemeRuntime(parseLayout(XML2), makeHost2());
    rt.setCollection(makeItems(5), 'Main');
    const video = rt.getSnapshot().find((n) => n.kind === 'reloadableVideo');
    expect(video?.media).toEqual({ kind: 'video', url: 'videos/jeu-1.mp4' });
    rt.jumpTo(4);
    const video2 = rt.getSnapshot().find((n) => n.kind === 'reloadableVideo');
    // Indice 4 + décalage 1 -> boucle sur l'indice 0.
    expect(video2?.media).toEqual({ kind: 'video', url: 'videos/jeu-0.mp4' });
  });

  it('statusText affiche le texte d’état de l’hôte', () => {
    const rt = new ThemeRuntime(parseLayout(XML2), makeHost2());
    rt.setCollection(makeItems(3), 'Main');
    const node = rt.getSnapshot().find((n) => n.kind === 'statusText');
    expect(node?.media).toEqual({ kind: 'text', text: 'ETAT-TEST' });
  });

  it('texte défilant : attend, défile jusqu’au bout, puis boucle', () => {
    const rt = new ThemeRuntime(parseLayout(XML2), makeHost2());
    rt.setCollection(makeItems(3), 'Main');
    rt.enter();
    const node = () => rt.getSnapshot().find((n) => n.kind === 'reloadableScrollingText')!;
    // Texte de 300 px dans une boîte de 100 px : débordement de 200 px.
    rt.reportTextWidth(node().key, 300);
    rt.tick(0.1); // fin de l'attente initiale (startTime = 0)
    rt.tick(1); // 1 s de défilement à 50 px/s
    expect(node().props.scrollOffset).toBe(-50);
    // 3 s de plus : -200 (la fin du texte atteint le bord, le
    // défilement continue — le format fait sortir le texte en entier).
    rt.tick(3);
    expect(node().props.scrollOffset).toBe(-200);
    // 2 s de plus : sortie complète (-300), texte masqué.
    rt.tick(2);
    expect(node().props.scrollOffset).toBe(-300);
    // Fin de cycle (endTime = 0) : retour au départ.
    rt.tick(0.1);
    expect(node().props.scrollOffset).toBe(0);
  });

  it('texte défilant : pas de défilement si le texte tient dans la boîte', () => {
    const rt = new ThemeRuntime(parseLayout(XML2), makeHost2());
    rt.setCollection(makeItems(3), 'Main');
    rt.enter();
    const node = () => rt.getSnapshot().find((n) => n.kind === 'reloadableScrollingText')!;
    rt.reportTextWidth(node().key, 80);
    rt.tick(2);
    expect(node().props.scrollOffset).toBe(0);
  });
});

describe('runtime — sauts par métadonnée et attract complet (V2)', () => {
  function makeHost3(extra: Partial<RuntimeHost> = {}): RuntimeHost {
    return {
      playSound: () => undefined,
      resolveReloadable: () => null,
      resolveMenuItemMedia: (_menu, item) =>
        item.media.logo ? ({ kind: 'image', url: item.media.logo } as ResolvedMedia) : null,
      ...extra,
    };
  }

  it('jumpByMetadata saute au prochain changement de valeur', () => {
    const rt = new ThemeRuntime(parseLayout(XML), makeHost3());
    const items: EngineItem[] = [
      { id: 'a', name: 'A', metadata: { genre: 'RPG' }, media: {} },
      { id: 'b', name: 'B', metadata: { genre: 'RPG' }, media: {} },
      { id: 'c', name: 'C', metadata: { genre: 'Action' }, media: {} },
    ];
    rt.setCollection(items, 'Main');
    expect(rt.jumpByMetadata('genre', 1)).toBe(true);
    expect(rt.selectedIndex).toBe(2);
    expect(rt.jumpByMetadata('genre', -1)).toBe(true);
    expect(rt.selectedIndex).toBe(1);
  });

  it('attract : entrée après le délai, défilement automatique, sortie sur interaction', () => {
    const rt = new ThemeRuntime(parseLayout(XML), makeHost3());
    rt.configureAttract({
      time: 1,
      nextTime: 1,
      playlistTime: 0,
      collectionTime: 0,
      minScrollTime: 0.6,
      maxScrollTime: 0.6,
    });
    rt.setCollection(makeItems(6), 'Main');
    rt.enter();
    rt.tick(0.5);
    expect(rt.attractActive).toBe(false);
    rt.tick(0.6); // inactivité 1,1 s >= 1 s
    expect(rt.attractActive).toBe(true);
    rt.tick(0.6); // une phase de défilement complète (~2 pas de 0,28 s)
    expect(rt.selectedIndex).toBeGreaterThan(0);
    // L'interaction utilisateur coupe l'attract.
    rt.moveSelection(1);
    expect(rt.attractActive).toBe(false);
  });

  it('garde-fou option démo : option éteinte, aucun attract même après 120 s d’inactivité', () => {
    const rt = new ThemeRuntime(parseLayout(XML), makeHost3());
    // Conf de type Brandir : entrée en démo après 25 s.
    const conf = parseSettingsConf(
      'attractModeTime = 25\nattractModeNextTime = 5\nattractModeLaunch = false'
    );
    rt.configureAttract(attractConfigSelonOption(conf, false));
    rt.setCollection(makeItems(6), 'Main');
    rt.enter();
    for (let i = 0; i < 1200; i++) rt.tick(0.1); // 120 s d'inactivité simulée
    expect(rt.attractActive).toBe(false);
    expect(rt.selectedIndex).toBe(0);
    // Même configuration, option allumée : l'attract démarre au délai du thème.
    const rt2 = new ThemeRuntime(parseLayout(XML), makeHost3());
    rt2.configureAttract(attractConfigSelonOption(conf, true));
    rt2.setCollection(makeItems(6), 'Main');
    rt2.enter();
    rt2.tick(26);
    expect(rt2.attractActive).toBe(true);
  });

  it('attract : bascule de playlist après attractModePlaylistTime', () => {
    let cycles = 0;
    const rt = new ThemeRuntime(
      parseLayout(XML),
      makeHost3({
        onAttractCyclePlaylist: () => {
          cycles++;
        },
      })
    );
    rt.configureAttract({
      time: 0.5,
      nextTime: 0.5,
      playlistTime: 2,
      collectionTime: 0,
      minScrollTime: 0.4,
      maxScrollTime: 0.4,
    });
    rt.setCollection(makeItems(6), 'Main');
    rt.enter();
    // ~6 s de temps simulé : entrée en attract, bascules en phase de repos.
    for (let i = 0; i < 60; i++) rt.tick(0.1);
    expect(cycles).toBeGreaterThanOrEqual(1);
    expect(rt.attractActive).toBe(true); // la bascule ne coupe pas l'attract
  });

  it('attract fast : défilement séquentiel accéléré (pas de saut aléatoire)', () => {
    const rt = new ThemeRuntime(parseLayout(XML), makeHost3());
    rt.configureAttract({ time: 0.5, fast: true, playlistTime: 0, collectionTime: 0 });
    rt.setCollection(makeItems(6), 'Main');
    rt.enter();
    rt.tick(0.6); // entrée en attract
    expect(rt.attractActive).toBe(true);
    rt.tick(0.1);
    expect(rt.selectedIndex).toBe(1); // un pas séquentiel, pas un téléport
    rt.tick(0.1);
    expect(rt.selectedIndex).toBeGreaterThanOrEqual(2); // cadence accélérée
    expect(rt.selectedIndex).toBeLessThanOrEqual(3);
  });

  it('attract launch : garde de 5 s, puis lancement après cycles et cooldown', () => {
    let launches = 0;
    const rtRef: { current: ThemeRuntime | null } = { current: null };
    const rt = new ThemeRuntime(
      parseLayout(XML),
      makeHost3({
        onAttractLaunch: () => {
          launches++;
          // L'hôte lance le jeu : gameEnter bloque la machine attract.
          rtRef.current?.gameEnter();
        },
      })
    );
    rtRef.current = rt;
    rt.configureAttract({
      time: 0.5,
      nextTime: 0.2,
      playlistTime: 0,
      collectionTime: 0,
      minScrollTime: 0.3,
      maxScrollTime: 0.3,
      launch: true,
      launchMinScrolls: 1,
      launchMaxScrolls: 1,
    });
    rt.setCollection(makeItems(6), 'Main');
    rt.enter();
    rt.tick(0.6); // entrée en attract
    rt.tick(0.3); // fin du 1er défilement : cycles atteint mais garde de 5 s
    rt.tick(2);
    expect(launches).toBe(0); // trop tôt : aucun lancement
    expect(rt.attractActive).toBe(true);
    // Laisser passer les 5 s d'état, les cycles suivants, puis le cooldown.
    for (let i = 0; i < 24; i++) rt.tick(0.5);
    expect(launches).toBe(1);
    expect(rt.attractActive).toBe(false);
  });

  it('attract : confirmSelection et moveSelection sans déplacement coupent l’attract', () => {
    const rt = new ThemeRuntime(parseLayout(XML), makeHost3());
    rt.configureAttract({ time: 0.5, playlistTime: 0, collectionTime: 0 });
    rt.setCollection(makeItems(1), 'Main');
    rt.enter();
    rt.tick(0.6);
    expect(rt.attractActive).toBe(true);
    rt.moveSelection(1); // collection à 1 élément : aucun déplacement
    expect(rt.selectedIndex).toBe(0);
    expect(rt.attractActive).toBe(false);
    // Retour en attract, puis validation.
    rt.tick(0.6);
    expect(rt.attractActive).toBe(true);
    rt.confirmSelection();
    expect(rt.attractActive).toBe(false);
  });

  it('attract : nextTime à 0 replie la pause sur le délai d’entrée', () => {
    const rt = new ThemeRuntime(parseLayout(XML), makeHost3());
    rt.configureAttract({
      time: 1,
      nextTime: 0,
      playlistTime: 0,
      collectionTime: 0,
      minScrollTime: 0.3,
      maxScrollTime: 0.3,
    });
    rt.setCollection(makeItems(6), 'Main');
    rt.enter();
    rt.tick(1); // entrée en attract
    expect(rt.attractActive).toBe(true);
    rt.tick(0.3); // fin de salve -> repos de 1 s (time), pas 0
    const idx = rt.selectedIndex;
    rt.tick(0.9); // toujours en repos : aucun pas
    expect(rt.selectedIndex).toBe(idx);
    rt.tick(0.5); // repos terminé, nouvelle salve
    rt.tick(0.3); // le défilement reprend
    expect(rt.selectedIndex).toBeGreaterThan(idx);
  });

  it('attract : les bascules n’ont pas lieu pendant une salve', () => {
    let cycles = 0;
    const rt = new ThemeRuntime(
      parseLayout(XML),
      makeHost3({
        onAttractCyclePlaylist: () => {
          cycles++;
        },
      })
    );
    rt.configureAttract({
      time: 0.5,
      nextTime: 0.5,
      playlistTime: 0.35,
      collectionTime: 0,
      minScrollTime: 0.6,
      maxScrollTime: 0.6,
    });
    rt.setCollection(makeItems(6), 'Main');
    rt.enter();
    rt.tick(0.6); // entrée en attract
    rt.tick(0.6); // toute la salve : pas de bascule malgré playlistTime 0,35 s
    expect(cycles).toBe(0);
    rt.tick(0.5); // phase de repos : la bascule a lieu
    expect(cycles).toBe(1);
  });

  it('attract : l’état survit au transfert vers un nouveau runtime (surcharge de layout)', () => {
    const rt = new ThemeRuntime(parseLayout(XML), makeHost3());
    rt.configureAttract({ time: 0.5, playlistTime: 0, collectionTime: 0 });
    rt.setCollection(makeItems(6), 'Main');
    rt.enter();
    rt.tick(0.6);
    expect(rt.attractActive).toBe(true);
    const rt2 = new ThemeRuntime(parseLayout(XML), makeHost3());
    rt2.configureAttract({ time: 0.5, playlistTime: 0, collectionTime: 0 });
    rt2.setCollection(makeItems(6), 'Main');
    rt2.transferAttractFrom(rt);
    rt2.enter();
    expect(rt2.attractActive).toBe(true);
    rt2.tick(0.3);
    expect(rt2.attractActive).toBe(true); // pas de sortie immédiate
  });

  it('saut : onMenuJumpExit est émis avant onMenuJumpEnter', () => {
    const XMLJ = `
<layout width="1920" height="1080">
  <image src="a.png" x="0" y="0" width="10" height="10" alpha="0">
    <onMenuJumpExit><set duration="0.01"><animate type="alpha" to="0.3"/></set></onMenuJumpExit>
  </image>
  <image src="b.png" x="20" y="0" width="10" height="10" alpha="0">
    <onMenuJumpEnter><set duration="0.01"><animate type="alpha" to="0.9"/></set></onMenuJumpEnter>
  </image>
</layout>`;
    const rt = new ThemeRuntime(parseLayout(XMLJ), makeHost3());
    rt.setCollection(makeItems(4), 'Main');
    rt.enter();
    rt.jumpTo(2);
    rt.tick(0.05);
    const nodes = rt.getSnapshot();
    const exitNode = nodes.find((n) => n.kind === 'image' && n.props.x === 0);
    const enterNode = nodes.find((n) => n.kind === 'image' && n.props.x === 20);
    expect(exitNode?.props.alpha).toBeCloseTo(0.3, 1);
    expect(enterNode?.props.alpha).toBeCloseTo(0.9, 1);
  });

  it('échec média : reportMediaError fait repasser la résolution avec les URL en échec', () => {
    const XMLF = `
<layout width="1920" height="1080">
  <reloadableImage type="logo" x="0" y="0" width="10" height="10"/>
</layout>`;
    const seen: (string[] | undefined)[] = [];
    const host = makeHost3({
      resolveReloadable: (_el, _item, opts) => {
        seen.push(opts?.failedUrls);
        if (opts?.failedUrls?.includes('bad.png')) {
          return { kind: 'image', url: 'good.png' } as ResolvedMedia;
        }
        return { kind: 'image', url: 'bad.png' } as ResolvedMedia;
      },
    });
    const rt = new ThemeRuntime(parseLayout(XMLF), host);
    rt.setCollection(makeItems(2), 'Main');
    const node = () => rt.getSnapshot().find((n) => n.kind === 'reloadableImage');
    expect(node()?.media).toEqual({ kind: 'image', url: 'bad.png' });
    rt.reportMediaError('el-0', 'bad.png');
    expect(node()?.media).toEqual({ kind: 'image', url: 'good.png' });
    expect(seen[seen.length - 1]).toEqual(['bad.png']);
  });

  it('horloge : un texte type="time" est rafraîchi chaque seconde', () => {
    const XMLT = `
<layout width="1920" height="1080">
  <reloadableText type="time" x="0" y="0" fontSize="20"/>
</layout>`;
    let calls = 0;
    const host = makeHost3({
      resolveReloadable: (el) => {
        if (el.props.type === 'time') {
          calls++;
          return { kind: 'text', text: '12:00' } as ResolvedMedia;
        }
        return null;
      },
    });
    const rt = new ThemeRuntime(parseLayout(XMLT), host);
    rt.setCollection(makeItems(2), 'Main');
    rt.enter();
    const afterEnter = calls;
    rt.tick(2.5);
    expect(calls).toBeGreaterThanOrEqual(afterEnter + 2);
  });
});

describe('runtime — reflet et conteneur (V2)', () => {
  it('resolveBaseProps : reflet et conteneur, valeurs du format et défauts', () => {
    const layout = parseLayout('<layout width="1920" height="1080"></layout>');
    const plein = resolveBaseProps(
      {
        reflection: 'bottom',
        reflectionDistance: '12',
        reflectionScale: '0.5',
        reflectionAlpha: '0.6',
        containerX: '10',
        containerY: '20',
        containerWidth: '300',
        containerHeight: '200',
      },
      layout
    );
    expect(plein.reflection).toBe('bottom');
    expect(plein.reflectionDistance).toBe(12);
    expect(plein.reflectionScale).toBe(0.5);
    expect(plein.reflectionAlpha).toBe(0.6);
    expect(plein.containerX).toBe(10);
    expect(plein.containerWidth).toBe(300);
    const defauts = resolveBaseProps({}, layout);
    // Défauts du format : pas de rognage (-1), reflet écrasé à 0,25, alpha 1.
    expect(defauts.containerWidth).toBe(-1);
    expect(defauts.containerHeight).toBe(-1);
    expect(defauts.reflection).toBe('');
    expect(defauts.reflectionScale).toBe(0.25);
    expect(defauts.reflectionAlpha).toBe(1);
  });

  it('les propriétés container* sont animables', () => {
    const xml = `
<layout width="1920" height="1080">
  <image src="images/a.png" x="0" y="0" width="400" height="300" containerX="0" containerY="0" containerWidth="100" containerHeight="300">
    <onEnter><set duration="1"><animate type="containerWidth" to="300"/></set></onEnter>
  </image>
</layout>`;
    const rt = new ThemeRuntime(parseLayout(xml), makeHost());
    rt.setCollection(makeItems(2), 'Main');
    rt.enter();
    rt.tick(0.5);
    const node = rt.getSnapshot().find((n) => n.kind === 'image')!;
    expect(node.props.containerWidth).toBeCloseTo(200);
    rt.tick(0.5);
    expect(node.props.containerWidth).toBeCloseTo(300);
  });
});

describe('runtime — filtre monitor (second écran, V3)', () => {
  const XML2 = `
<layout width="1920" height="1080">
  <image src="images/principal.png" x="0" y="0" width="100" height="100"/>
  <image src="images/marquee.png" x="0" y="0" width="1920" height="400" monitor="1"/>
</layout>`;

  it('sans option : tous les éléments sont rendus (écran principal historique)', () => {
    const rt = new ThemeRuntime(parseLayout(XML2), makeHost());
    rt.setCollection(makeItems(1), 'Main');
    rt.enter();
    const srcs = rt.getSnapshot().map((n) => n.media?.kind === 'image' ? n.media.url : '');
    expect(srcs).toContain('images/principal.png');
    expect(srcs).toContain('images/marquee.png');
  });

  it('monitor 1 : seuls les éléments monitor="1" sont rendus', () => {
    const rt = new ThemeRuntime(parseLayout(XML2), makeHost(), { monitor: 1 });
    rt.setCollection(makeItems(1), 'Main');
    rt.enter();
    const nodes = rt.getSnapshot().filter((n) => n.kind === 'image');
    expect(nodes).toHaveLength(1);
    expect(nodes[0].media).toEqual({ kind: 'image', url: 'images/marquee.png' });
  });

  it('monitor 0 : les éléments monitor="1" sont exclus de l’écran principal', () => {
    const rt = new ThemeRuntime(parseLayout(XML2), makeHost(), { monitor: 0 });
    rt.setCollection(makeItems(1), 'Main');
    rt.enter();
    const nodes = rt.getSnapshot().filter((n) => n.kind === 'image');
    expect(nodes).toHaveLength(1);
    expect(nodes[0].media).toEqual({ kind: 'image', url: 'images/principal.png' });
  });
});

describe('finition — groupes de menus, filtres menuIndex, replis (D1/D2/D3/D7)', () => {
  const XML2 = `
  <layout width="1920" height="1080">
    <image src="images/cadre0.png" x="0" y="0" width="100" height="100" layer="4" alpha="1">
      <onMenuExit menuIndex="0"><set duration="0.01"><animate type="alpha" to="0"/></set></onMenuExit>
      <onMenuEnter menuIndex="0"><set duration="0.01"><animate type="alpha" to="1"/></set></onMenuEnter>
    </image>
    <image src="images/cadre1.png" x="200" y="0" width="100" height="100" layer="5" alpha="0">
      <onMenuEnter menuIndex="1"><set duration="0.01"><animate type="alpha" to="1"/></set></onMenuEnter>
    </image>
    <menu type="custom" imageType="logo" orientation="horizontal">
      <itemDefaults x="0" y="0" alpha="1" width="100" layer="9"/>
      <item selected="true"/>
      <item xOffset="120"/>
    </menu>
    <menu type="custom" imageType="artwork_front" orientation="horizontal">
      <itemDefaults x="0" y="300" alpha="1" width="100" layer="12"/>
      <item selected="true"/>
      <item xOffset="120"/>
    </menu>
  </layout>`;

  it('chaque groupe de menus dessine la collection de SA profondeur', () => {
    const rt = new ThemeRuntime(parseLayout(XML2), makeHost());
    rt.setCollection(makeItems(4), 'Main');
    rt.enter();
    const itemNodes = () => rt.getSnapshot().filter((n) => n.kind === 'menuItem');
    // Profondeur 0 : le groupe 1 n'est pas encore lié, il ne dessine rien.
    expect(itemNodes().length).toBeGreaterThan(0);
    expect(itemNodes().every((n) => n.key.startsWith('menu-0-'))).toBe(true);
    // Descente : le groupe 1 reçoit la nouvelle collection, le groupe 0
    // conserve celle du Main (modèle Page::draw / pushCollection).
    rt.menuDepth = 1;
    const games: EngineItem[] = [0, 1, 2].map((i) => ({
      id: `g-${i}`,
      name: `Game ${i}`,
      metadata: { title: `Game ${i}` },
      media: { logo: `logos/g-${i}.png`, artwork_front: `front/g-${i}.png` },
    }));
    rt.setCollection(games, 'Systeme');
    const nodes = itemNodes();
    expect(nodes.some((n) => n.key.startsWith('menu-0-') && n.key.includes('jeu-'))).toBe(true);
    expect(nodes.some((n) => n.key.startsWith('menu-1-') && n.key.includes('g-'))).toBe(true);
    expect(nodes.every((n) => !n.key.startsWith('menu-1-') || !n.key.includes('jeu-'))).toBe(true);
  });

  it('retour en arrière : les groupes plus profonds sont déliés et ne dessinent plus rien', () => {
    const rt = new ThemeRuntime(parseLayout(XML2), makeHost());
    rt.setCollection(makeItems(4), 'Main');
    rt.enter();
    const itemNodes = () => rt.getSnapshot().filter((n) => n.kind === 'menuItem');
    // Descente à la profondeur 1 : le groupe 1 se lie aux jeux.
    rt.menuDepth = 1;
    const games: EngineItem[] = [0, 1, 2].map((i) => ({
      id: `g-${i}`,
      name: `Game ${i}`,
      metadata: { title: `Game ${i}` },
      media: { logo: `logos/g-${i}.png`, artwork_front: `front/g-${i}.png` },
    }));
    rt.setCollection(games, 'Systeme');
    expect(itemNodes().some((n) => n.key.startsWith('menu-1-'))).toBe(true);
    // Retour à la profondeur 0 : le groupe 1 doit être délié (aucun
    // item dessiné pour lui), le groupe 0 redessine la collection
    // du niveau racine. Sans ce déliage, les items du niveau visité
    // restent affichés en surimpression (cas réel : rangée de jeux
    // par-dessus le compteur de collections du niveau firmes).
    rt.menuDepth = 0;
    rt.setCollection(makeItems(4), 'Main');
    const nodes = itemNodes();
    expect(nodes.length).toBeGreaterThan(0);
    expect(nodes.every((n) => n.key.startsWith('menu-0-'))).toBe(true);
    expect(nodes.some((n) => n.key.includes('jeu-'))).toBe(true);
  });

  it('les filtres menuIndex des éléments sont évalués contre la profondeur courante', () => {
    const rt = new ThemeRuntime(parseLayout(XML2), makeHost());
    rt.setCollection(makeItems(4), 'Main');
    rt.enter();
    const cadre0 = () => rt.getSnapshot().find((n) => n.key === 'el-0')!;
    const cadre1 = () => rt.getSnapshot().find((n) => n.key === 'el-1')!;
    // Descente : sortie à la profondeur 0, entrée à la profondeur 1.
    rt.dispatch('onMenuExit');
    rt.menuDepth = 1;
    rt.dispatch('onMenuEnter');
    rt.tick(0.05);
    expect(cadre0().props.alpha).toBe(0);
    expect(cadre1().props.alpha).toBe(1);
  });

  it('filtre « i » : éclipse le bloc indexé par profondeur pour le menu actif', () => {
    const XML3 = `
    <layout width="1920" height="1080">
      <menu type="custom" imageType="logo" orientation="horizontal">
        <itemDefaults x="0" y="0" alpha="1" width="100" layer="9">
          <onHighlightEnter menuIndex="i"><set duration="0.01"><animate type="alpha" to="0.5"/></set></onHighlightEnter>
          <onHighlightEnter menuIndex="0"><set duration="0.01"><animate type="alpha" to="0.9"/></set></onHighlightEnter>
        </itemDefaults>
        <item selected="true"/>
        <item xOffset="120"/>
      </menu>
    </layout>`;
    const rt = new ThemeRuntime(parseLayout(XML3), makeHost());
    rt.setCollection(makeItems(3), 'Main');
    rt.enter();
    rt.tick(0.05);
    const sel = rt.getSnapshot().find((n) => n.kind === 'menuItem' && n.selected)!;
    expect(sel.props.alpha).toBeCloseTo(0.5);
  });

  it('textFallback : texte seulement si le <menu> le déclare', () => {
    const XML4 = `
    <layout width="1920" height="1080">
      <menu type="custom" imageType="artwork_front" textFallback="true" orientation="horizontal">
        <itemDefaults x="0" y="0" alpha="1" width="100" layer="9"/>
        <item selected="true"/>
      </menu>
      <menu type="custom" imageType="artwork_front" orientation="horizontal">
        <itemDefaults x="0" y="200" alpha="1" width="100" layer="10"/>
        <item selected="true"/>
      </menu>
    </layout>`;
    const hostNull: RuntimeHost = {
      playSound: () => {},
      resolveReloadable: () => null,
      resolveMenuItemMedia: () => null,
    };
    const rt = new ThemeRuntime(parseLayout(XML4), hostNull);
    rt.setCollection(makeItems(3), 'Main');
    rt.enter();
    const sel0 = rt.getSnapshot().find((n) => n.kind === 'menuItem' && n.selected && n.key.startsWith('menu-0-'))!;
    expect(sel0.media).toEqual({ kind: 'text', text: 'Jeu 0' });
    // Le second menu (sans textFallback) se lie à la profondeur 1 :
    // aucun repli texte, média null.
    rt.menuDepth = 1;
    rt.setCollection(makeItems(3), 'Systeme');
    const sel1 = rt.getSnapshot().find((n) => n.kind === 'menuItem' && n.selected && n.key.startsWith('menu-1-'))!;
    expect(sel1.media).toBeNull();
  });

  it('échec vidéo d’un item : repli sur l’image via reportMediaError', () => {
    const XML5 = `
    <layout width="1920" height="1080">
      <menu type="custom" videoType="video" imageType="artwork_front" orientation="horizontal">
        <itemDefaults x="0" y="0" alpha="1" width="100" layer="9"/>
        <item selected="true"/>
      </menu>
    </layout>`;
    const host: RuntimeHost = {
      playSound: () => {},
      resolveReloadable: () => null,
      resolveMenuItemMedia: (_menu, item, failed) => {
        const video = item.media.video;
        if (video && !(failed ?? []).includes(video)) return { kind: 'video', url: video };
        if (item.media.logo) return { kind: 'image', url: item.media.logo };
        return null;
      },
    };
    const items = makeItems(2);
    items[0].media.video = 'videos/jeu-0.mp4';
    const rt = new ThemeRuntime(parseLayout(XML5), host);
    rt.setCollection(items, 'Main');
    rt.enter();
    const sel = () => rt.getSnapshot().find((n) => n.kind === 'menuItem' && n.selected)!;
    expect(sel().media).toEqual({ kind: 'video', url: 'videos/jeu-0.mp4' });
    rt.reportMediaError(sel().key, 'videos/jeu-0.mp4');
    expect(sel().media).toEqual({ kind: 'image', url: 'logos/jeu-0.png' });
  });

  it('défaut attract du format : entrée à 19 s (GlobalOpts)', () => {
    expect(DEFAULT_ATTRACT_CONFIG.time).toBe(19);
  });
});
