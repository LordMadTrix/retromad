import { describe, it, expect, vi } from 'vitest';
import { parseLayout } from '../../theme-engine/parser';
import { EngineItem, ResolvedMedia, RuntimeHost, ThemeRuntime } from '../../theme-engine/runtime';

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

  it('changePlaylist émet onPlaylistExit puis onPlaylistEnter', () => {
    const rt = new ThemeRuntime(parseLayout(XML), makeHost());
    rt.setCollection(makeItems(5), 'Main');
    const spy = vi.spyOn(rt, 'dispatch');
    rt.changePlaylist('favorites');
    expect(spy.mock.calls.map((c) => c[0])).toEqual(['onPlaylistExit', 'onPlaylistEnter']);
    expect(rt.playlistName).toBe('favorites');
  });
});
