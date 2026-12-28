import { describe, it, expect } from 'vitest';
import { mergeLayouts, parseLayout } from '../../theme-engine/parser';
// Le vrai thème de référence « Arcades » (dépôt RetroFE) : ses erreurs de
// balises réelles sont le cas de test de tolérance du parseur.
import arcadesLayoutXml from './fixtures/arcades-layout.xml?raw';
import arcadesSplashXml from './fixtures/arcades-splash.xml?raw';

describe('parseur tolérant — thème Arcades (layout.xml)', () => {
  const layout = parseLayout(arcadesLayoutXml as string);

  it('lit la scène virtuelle et la police par défaut', () => {
    expect(layout.width).toBe(1920);
    expect(layout.height).toBe(1080);
    expect(layout.font).toBe('fonts/standard.ttf');
    expect(layout.loadFontSize).toBe(32);
  });

  it('collecte les 4 sons d’interface', () => {
    expect(Object.keys(layout.sounds).sort()).toEqual(['highlight', 'load', 'select', 'unload']);
    expect(layout.sounds.load).toBe('sounds/load.wav');
  });

  it('compte les éléments par nature', () => {
    const byKind = new Map<string, number>();
    for (const el of layout.elements) byKind.set(el.kind, (byKind.get(el.kind) ?? 0) + 1);
    expect(byKind.get('image')).toBe(13);
    expect(byKind.get('video')).toBe(1);
    expect(byKind.get('menu')).toBe(3);
    expect(byKind.get('reloadableImage')).toBe(7);
    expect(byKind.get('reloadableText')).toBe(2);
    expect(byKind.get('text')).toBe(1);
    expect(layout.elements).toHaveLength(27);
  });

  it('tolère les fermetures incohérentes (reloadableText fermé par </text>)', () => {
    const texts = layout.elements.filter((e) => e.kind === 'reloadableText');
    expect(texts.map((t) => t.props.type)).toEqual(['collectionSize', 'collectionIndex']);
    // Le texte fixe « | » séparateur est bien un élément distinct
    const fixed = layout.elements.find((e) => e.kind === 'text');
    expect(fixed?.props.value).toBe('|');
    expect(layout.warnings.length).toBeGreaterThan(0);
  });

  it('tolère la fermeture </onMenuJumpScroll> sur le bloc onMenuScroll du menu vidéo', () => {
    const videoMenu = layout.elements.find((e) => e.kind === 'menu' && e.menu?.videoType === 'video');
    expect(videoMenu).toBeDefined();
    const selected = videoMenu!.menu!.items.find((i) => i.selected);
    const events = selected!.animations.map((a) => a.event);
    expect(events).toContain('onMenuScroll');
    expect(events).toContain('onGameEnter');
    expect(events).toContain('onMenuIdle');
  });

  it('menus : structure et indices relatifs', () => {
    const menus = layout.elements.filter((e) => e.kind === 'menu').map((e) => e.menu!);
    expect(menus.map((m) => m.items.length)).toEqual([3, 3, 9]);
    const side = menus[2];
    expect(side.items.map((i) => i.relativeIndex)).toEqual([-4, -3, -2, -1, 0, 1, 2, 3, 4]);
    expect(side.items.find((i) => i.selected)?.relativeIndex).toBe(0);
    const main = menus[0];
    expect(main.scrollTime).toBeCloseTo(0.24);
    expect(main.itemDefaults.width).toBe('1980');
  });

  it('filtre playlist porté par <animate> (images Ryu)', () => {
    const ryu = layout.elements.find((e) => e.props.src === 'images/ryu.png');
    expect(ryu).toBeDefined();
    const onEnter = ryu!.animations.find((a) => a.event === 'onEnter');
    expect(onEnter).toBeDefined();
    const step = onEnter!.sets[0].steps[0];
    expect(step.type).toBe('alpha');
    expect(step.playlistFilter).toContain('street fighter');
  });

  it('attribut mal casé conservé tel quel (maxheight ignoré, pas corrigé)', () => {
    const fav = layout.elements.find(
      (e) => e.kind === 'reloadableImage' && e.props.type === 'isFavorite'
    );
    expect(fav?.props.maxheight).toBe('20');
    expect(fav?.props.maxHeight).toBeUndefined();
  });

  it('ne jette jamais, même sur un document vide ou cassé', () => {
    expect(() => parseLayout('')).not.toThrow();
    expect(() => parseLayout('<layout><image src="x.png"')).not.toThrow();
    expect(parseLayout('').elements).toEqual([]);
  });

  it('balise ouvrante non fermée avant la suivante : pas de boucle infinie (audit E2)', () => {
    const l = parseLayout('<layout width="800" height="600"><image src="a.png"\n<image src="b.png"/></layout>');
    expect(l.elements.map((e) => e.props.src)).toEqual(['a.png', 'b.png']);
  });

  it('valeur non quotée avec chemin conservée entière (audit E3)', () => {
    const l = parseLayout('<layout><image src=images/ryu.png/></layout>');
    expect(l.elements[0].props.src).toBe('images/ryu.png');
  });

  it('fermeture incohérente : seul l’élément courant est fermé (audit E1)', () => {
    const l = parseLayout(
      '<layout><menu type="custom"><item selected="true">' +
        '<onEnter><set duration="0.1"><animate type="alpha" to="1"/></set></item>' +
        '<onExit><set duration="0.1"><animate type="alpha" to="0"/></set></onExit>' +
        '</item></menu></layout>'
    );
    const menu = l.elements[0].menu!;
    // </item> a fermé <onEnter> : <onExit> reste enfant de l'item, pas du menu.
    expect(menu.items[0].animations.map((a) => a.event)).toContain('onExit');
  });

  it('plusieurs selected="true" : le dernier gagne (audit E12)', () => {
    const l = parseLayout(
      '<layout><menu type="custom"><item selected="true" xOffset="-100"/><item selected="true" xOffset="0"/></menu></layout>'
    );
    const items = l.elements[0].menu!.items;
    expect(items.find((i) => i.selected)?.relativeIndex).toBe(0);
    expect(items.map((i) => i.relativeIndex)).toEqual([-1, 0]);
  });

  it('animations de <itemDefaults> conservées (audit E10)', () => {
    const l = parseLayout(
      '<layout><menu type="custom"><itemDefaults x="center">' +
        '<onGameEnter><set duration="0.5"><animate type="alpha" to="0"/></set></onGameEnter>' +
        '</itemDefaults><item selected="true"/></menu></layout>'
    );
    const menu = l.elements[0].menu!;
    expect(menu.itemDefaultsAnimations.map((a) => a.event)).toEqual(['onGameEnter']);
  });
});

describe('parseur — éléments V2', () => {
  it('reconnaît reloadableVideo, reloadableAudio, reloadableScrollingText, statusText, container', () => {
    const l = parseLayout(
      '<layout width="1920" height="1080">' +
        '<reloadableVideo type="video" x="0" y="0"/>' +
        '<reloadableAudio type="music" mode="layout"/>' +
        '<reloadableScrollingText type="title" width="300"/>' +
        '<statusText x="10" y="10"/>' +
        '<container containerX="0" containerY="0" containerWidth="100" containerHeight="100"/>' +
        '</layout>'
    );
    expect(l.elements.map((e) => e.kind)).toEqual([
      'reloadableVideo',
      'reloadableAudio',
      'reloadableScrollingText',
      'statusText',
      'container',
    ]);
    expect(l.elements[1].props.mode).toBe('layout');
  });

  it('menu vertical sans <item> : emplacements synthétisés -4..+4 échelonnés', () => {
    const l = parseLayout(
      '<layout><menu type="vertical"><itemDefaults height="60" spacing="10" x="100" y="400"/></menu></layout>'
    );
    const menu = l.elements[0].menu!;
    expect(menu.type).toBe('vertical');
    expect(menu.orientation).toBe('vertical');
    expect(menu.items).toHaveLength(9);
    expect(menu.items.map((i) => i.relativeIndex)).toEqual([-4, -3, -2, -1, 0, 1, 2, 3, 4]);
    expect(menu.items.find((i) => i.selected)?.relativeIndex).toBe(0);
    // Pas vertical = hauteur 60 + espacement 10 = 70.
    expect(menu.items.find((i) => i.relativeIndex === 2)?.props.yOffset).toBe('140');
    expect(menu.items.find((i) => i.relativeIndex === -1)?.props.yOffset).toBe('-70');
  });

  it('menu vertical avec <item> explicites : aucune synthèse', () => {
    const l = parseLayout(
      '<layout><menu type="vertical"><itemDefaults height="60"/><item yOffset="-60"/><item selected="true"/></menu></layout>'
    );
    expect(l.elements[0].menu!.items).toHaveLength(2);
  });
});

describe('parseur tolérant — splash.xml d’Arcades', () => {
  const splash = parseLayout(arcadesSplashXml as string);

  it('parse malgré </reloadableVideo> fermant <video> et les attributs collés', () => {
    expect(splash.elements).toHaveLength(6);
    const video = splash.elements.find((e) => e.kind === 'video');
    expect(video?.props.src).toBe('video/Intro.mp4');
    const onIdle = video!.animations.find((a) => a.event === 'onIdle');
    expect(onIdle?.sets).toHaveLength(4);
    const fires = splash.elements.filter((e) => e.props.src === 'images/Fire.png');
    expect(fires).toHaveLength(2);
    expect(fires[0].props.width).toBe('100');
  });
});

describe('mergeLayouts — sur-layout d’écran additif', () => {
  it('ajoute les éléments, le principal gagne sur les sons et la scène', () => {
    const main = parseLayout(
      '<layout width="1920" height="1080"><sound type="select" src="a.wav"/>' +
        '<menu type="custom"><item/></menu></layout>'
    );
    const extra = parseLayout(
      '<layout width="1280" height="720"><sound type="select" src="b.wav"/>' +
        '<sound type="load" src="c.wav"/><image src="badge.png"/></layout>'
    );
    const merged = mergeLayouts(main, extra);
    expect(merged.width).toBe(1920);
    expect(merged.elements).toHaveLength(2);
    expect(merged.elements[1].props.src).toBe('badge.png');
    expect(merged.sounds.select).toBe('a.wav');
    expect(merged.sounds.load).toBe('c.wav');
  });
});

describe('reloadableHiscores (V3)', () => {
  it('l’élément est reconnu par le parseur', () => {
    const layout = parseLayout(
      '<layout width="1920" height="1080"><reloadableHiscores x="10" y="20" fontSize="24"/></layout>'
    );
    expect(layout.elements).toHaveLength(1);
    expect(layout.elements[0].kind).toBe('reloadableHiscores');
    expect(layout.elements[0].props.x).toBe('10');
  });
});

describe('finition — groupes de menus et textFallback (D1/D7)', () => {
  it('menus sans menuIndex : groupes séquentiels ; menuIndex explicite repris', () => {
    const l = parseLayout(`<layout width="1920" height="1080">
      <menu type="custom"><itemDefaults/><item selected="true"/></menu>
      <menu type="custom"><itemDefaults/><item selected="true"/></menu>
      <menu type="custom" menuIndex="0"><itemDefaults/><item selected="true"/></menu>
      <menu type="custom"><itemDefaults/><item selected="true"/></menu>
    </layout>`);
    const idx = l.elements.filter((e) => e.kind === 'menu').map((e) => e.menu!.menuIndex);
    expect(idx).toEqual([0, 1, 0, 2]);
  });

  it('textFallback du <menu> : true/yes seulement', () => {
    const l = parseLayout(`<layout width="1920" height="1080">
      <menu type="custom" textFallback="true"><itemDefaults/><item selected="true"/></menu>
      <menu type="custom" textFallback="yes"><itemDefaults/><item selected="true"/></menu>
      <menu type="custom" textFallback="false"><itemDefaults/><item selected="true"/></menu>
      <menu type="custom"><itemDefaults/><item selected="true"/></menu>
    </layout>`);
    const tf = l.elements.filter((e) => e.kind === 'menu').map((e) => e.menu!.textFallback);
    expect(tf).toEqual([true, true, false, false]);
  });
});

describe('finition — type de menu par défaut (D2.3)', () => {
  it('un <menu> sans type est « vertical » (défaut PageBuilder)', () => {
    const l = parseLayout('<layout><menu><itemDefaults/><item selected="true"/></menu></layout>');
    const menu = l.elements.find((e) => e.kind === 'menu')!.menu!;
    expect(menu.type).toBe('vertical');
  });
});
