/**
 * Parseur XML tolérant pour les thèmes RetroFE — réimplémentation propre.
 *
 * Le format réel exige la tolérance de RapidXML, que les parseurs XML du
 * WebView (stricts) ne fournissent pas. Ce parseur maison accepte donc :
 * - les balises fermantes incohérentes (le thème Arcades ferme un
 *   `<reloadableText>` par `</text>` et un `<onMenuScroll>` par
 *   `</onMenuJumpScroll>`) : une fermeture sans correspondance ferme
 *   l'élément courant ;
 * - les attributs sans espace de séparation (`type="x"to="1235"`) ;
 * - les commentaires à tirets multiples, les valeurs non quotées ;
 * - la casse des attributs est conservée telle quelle (un attribut mal
 *   casé, ex. `maxheight`, reste sous son nom d'origine et sera ignoré
 *   par le runtime, exactement comme dans le moteur d'origine).
 *
 * Le parseur ne jette jamais d'exception : un élément illisible est ignoré
 * et consigné dans `warnings`.
 */

import {
  AnimBlock,
  AnimSet,
  AnimStep,
  MenuDef,
  MenuItemDef,
  ThemeElement,
  ThemeLayout,
  parseNumber,
  parsePlaylistFilter,
} from './model';

interface XmlNode {
  tag: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

const ELEMENT_KINDS = new Set([
  'image',
  'video',
  'text',
  'reloadableImage',
  'reloadableText',
  'reloadableVideo',
  'reloadableAudio',
  'reloadableScrollingText',
  'reloadableHiscores',
  'statusText',
  'container',
  'menu',
]);

function isSpace(c: string): boolean {
  return c === ' ' || c === '\t' || c === '\n' || c === '\r';
}

function isNameChar(c: string): boolean {
  return !isSpace(c) && c !== '>' && c !== '/' && c !== '=' && c !== '<';
}

/** Découpe le document en arbre de nœuds, avec réparation tolérante. */
function tokenize(xml: string, warnings: string[]): XmlNode {
  const root: XmlNode = { tag: '#root', attrs: {}, children: [], text: '' };
  const stack: XmlNode[] = [root];
  const top = () => stack[stack.length - 1];
  let i = 0;
  const n = xml.length;
  if (xml.charCodeAt(0) === 0xfeff) i = 1; // BOM

  while (i < n) {
    const lt = xml.indexOf('<', i);
    if (lt === -1) {
      top().text += xml.slice(i);
      break;
    }
    if (lt > i) top().text += xml.slice(i, lt);
    i = lt;

    // Commentaire <!-- ... -->
    if (xml.startsWith('<!--', i)) {
      const end = xml.indexOf('-->', i + 4);
      i = end === -1 ? n : end + 3;
      continue;
    }
    // Déclaration <!...> ou instruction <?...?>
    if (xml.startsWith('<!', i) || xml.startsWith('<?', i)) {
      const end = xml.indexOf('>', i + 2);
      i = end === -1 ? n : end + 1;
      continue;
    }
    // Balise fermante </name>
    if (xml.startsWith('</', i)) {
      let j = i + 2;
      let name = '';
      while (j < n && isNameChar(xml[j])) {
        name += xml[j];
        j++;
      }
      const gt = xml.indexOf('>', j);
      i = gt === -1 ? n : gt + 1;
      closeTag(stack, name, warnings);
      continue;
    }
    // Balise ouvrante <name ...> ou <name ... />
    let j = i + 1;
    let name = '';
    while (j < n && isNameChar(xml[j])) {
      name += xml[j];
      j++;
    }
    if (name === '') {
      // '<' isolé dans du texte : on le garde comme texte.
      top().text += '<';
      i = i + 1;
      continue;
    }
    const node: XmlNode = { tag: name, attrs: {}, children: [], text: '' };
    let selfClosing = false;
    // Attributs
    while (j < n) {
      while (j < n && isSpace(xml[j])) j++;
      if (j >= n) break;
      if (xml[j] === '>') {
        j++;
        break;
      }
      if (xml[j] === '/' && xml[j + 1] === '>') {
        selfClosing = true;
        j += 2;
        break;
      }
      if (xml[j] === '/') {
        j++;
        continue;
      }
      let attrName = '';
      while (j < n && isNameChar(xml[j])) {
        attrName += xml[j];
        j++;
      }
      if (attrName === '' && xml[j] === '<') {
        // Balise jamais fermée avant la suivante : on s'arrête là pour
        // ne pas boucler, et on la traite comme auto-fermante pour que
        // la balise suivante reste une sœur, pas un enfant.
        warnings.push(`Balise <${name}> non fermée avant un nouvel élément.`);
        selfClosing = true;
        break;
      }
      while (j < n && isSpace(xml[j])) j++;
      let attrValue = '';
      if (xml[j] === '=') {
        j++;
        while (j < n && isSpace(xml[j])) j++;
        const q = xml[j];
        if (q === '"' || q === "'") {
          j++;
          const end = xml.indexOf(q, j);
          if (end === -1) {
            attrValue = xml.slice(j);
            j = n;
          } else {
            attrValue = xml.slice(j, end);
            j = end + 1;
          }
        } else {
          const start = j;
          // Valeur non quotée : s'arrête sur un espace, '>' ou la séquence '/>'.
          while (
            j < n &&
            !isSpace(xml[j]) &&
            xml[j] !== '>' &&
            !(xml[j] === '/' && xml[j + 1] === '>')
          )
            j++;
          attrValue = xml.slice(start, j);
        }
      }
      if (attrName !== '') node.attrs[attrName] = attrValue;
    }
    i = j;
    top().children.push(node);
    if (!selfClosing) stack.push(node);
  }
  return root;
}

function closeTag(stack: XmlNode[], name: string, warnings: string[]): void {
  if (stack.length <= 1) return;
  // Tolérance RapidXML (sans validation des fermetures) : toute balise
  // fermante ferme l'élément courant, quel que soit son nom.
  const current = stack[stack.length - 1];
  if (current.tag !== name) {
    warnings.push(`Fermeture </${name}> incohérente : ferme <${current.tag}> à la place.`);
  }
  stack.pop();
}

function parseAnimations(node: XmlNode): AnimBlock[] {
  const blocks: AnimBlock[] = [];
  for (const child of node.children) {
    if (!/^on[A-Z]/.test(child.tag)) continue;
    const sets: AnimSet[] = [];
    for (const setNode of child.children) {
      if (setNode.tag !== 'set') continue;
      const steps: AnimStep[] = [];
      for (const animNode of setNode.children) {
        if (animNode.tag !== 'animate') continue;
        steps.push({
          type: animNode.attrs.type ?? '',
          from: animNode.attrs.from,
          to: animNode.attrs.to,
          algorithm: animNode.attrs.algorithm,
          playlistFilter: parsePlaylistFilter(animNode.attrs.playlist),
          menuIndexFilter: animNode.attrs.menuIndex,
        });
      }
      sets.push({ duration: parseNumber(setNode.attrs.duration, 0), steps });
    }
    blocks.push({
      event: child.tag,
      sets,
      menuIndexFilter: child.attrs.menuIndex,
      playlistFilter: parsePlaylistFilter(child.attrs.playlist),
    });
  }
  return blocks;
}

function parseMenu(node: XmlNode, warnings: string[]): MenuDef {
  const attrs = node.attrs;
  let itemDefaults: Record<string, string> = {};
  let itemDefaultsAnimations: AnimBlock[] = [];
  const rawItems: XmlNode[] = [];
  for (const child of node.children) {
    if (child.tag === 'itemDefaults') {
      itemDefaults = { ...child.attrs };
      itemDefaultsAnimations = parseAnimations(child);
    } else if (child.tag === 'item') rawItems.push(child);
  }
  // Comme PageBuilder : le DERNIER item marqué selected="true" gagne.
  let selectedPos = 0;
  rawItems.forEach((it, idx) => {
    if (it.attrs.selected === 'true') selectedPos = idx;
  });
  const items: MenuItemDef[] = rawItems.map((it, idx) => ({
    relativeIndex: idx - selectedPos,
    selected: idx === selectedPos,
    props: { ...it.attrs },
    animations: parseAnimations(it),
  }));
  // Défaut du format (PageBuilder::buildMenu) : un <menu> sans
  // attribut type est un menu « vertical ».
  const menuType = attrs.type ?? 'vertical';
  if (rawItems.length === 0 && menuType === 'custom') {
    warnings.push('Menu custom sans aucun <item> : navigation impossible.');
  }
  if (rawItems.length === 0 && menuType === 'vertical') {
    // Menu vertical « préconstruit » du format : aucun emplacement n'est
    // défini par le thème, la liste défilante les génère. On synthétise
    // 9 emplacements (-4..+4) échelonnés verticalement : le pas vaut la
    // hauteur d'item (itemDefaults.height, sinon fontSize, sinon 50)
    // augmentée de l'espacement (`spacing`, appliqué entre items).
    const spacing = parseNumber(itemDefaults.spacing, 0);
    const itemHeight =
      parseNumber(itemDefaults.height, 0) ||
      parseNumber(itemDefaults.fontSize, 0) ||
      50;
    const pitch = itemHeight + spacing;
    for (let rel = -4; rel <= 4; rel++) {
      items.push({
        relativeIndex: rel,
        selected: rel === 0,
        props: { yOffset: String(rel * pitch) },
        animations: [],
      });
    }
  }
  return {
    // L'index de groupe est attribué par parseLayout (ordre du fichier) ;
    // 0 n'est qu'une valeur d'attente ici.
    menuIndex: 0,
    textFallback: ['true', 'yes'].includes((attrs.textFallback ?? '').trim().toLowerCase()),
    type: menuType,
    orientation:
      attrs.orientation === 'vertical' || attrs.orientation === 'horizontal'
        ? attrs.orientation
        : menuType === 'vertical'
          ? 'vertical'
          : 'horizontal',
    imageType: attrs.imageType,
    videoType: attrs.videoType,
    mode: attrs.mode,
    scrollTime: parseNumber(attrs.scrollTime, 0.25),
    scrollAcceleration: parseNumber(attrs.scrollAcceleration, 0),
    minScrollTime: parseNumber(attrs.minScrollTime, 0.05),
    itemDefaults,
    itemDefaultsAnimations,
    items,
  };
}

/**
 * Fusionne un sur-layout d'écran (fichier « - 0 ») dans le layout
 * principal, comme le fait RetroFE : les éléments du sur-layout
 * s'AJOUTENT à la scène, ses sons ne remplissent que les clés
 * absentes, et les attributs de scène (taille, police) restent ceux
 * du layout principal.
 */
export function mergeLayouts(main: ThemeLayout, extra: ThemeLayout): ThemeLayout {
  return {
    ...main,
    elements: [...main.elements, ...extra.elements],
    sounds: { ...extra.sounds, ...main.sounds },
    warnings: [...main.warnings, ...extra.warnings],
  };
}

/** Parse un layout RetroFE complet. Ne jette jamais d'exception. */
export function parseLayout(xml: string): ThemeLayout {
  const warnings: string[] = [];
  const fallback: ThemeLayout = {
    width: 1920,
    height: 1080,
    elements: [],
    sounds: {},
    warnings,
  };
  try {
    const doc = tokenize(xml, warnings);
    const layoutNode = doc.children.find((c) => c.tag === 'layout') ?? doc.children[0];
    if (!layoutNode) {
      warnings.push('Aucune balise <layout> trouvée.');
      return fallback;
    }
    const layout: ThemeLayout = {
      width: parseNumber(layoutNode.attrs.width, 1920),
      height: parseNumber(layoutNode.attrs.height, 1080),
      font: layoutNode.attrs.font,
      loadFontSize: layoutNode.attrs.loadFontSize
        ? parseNumber(layoutNode.attrs.loadFontSize, 32)
        : undefined,
      fontColor: layoutNode.attrs.fontColor,
      elements: [],
      sounds: {},
      warnings,
    };
    // Groupes de menus (sémantique PageBuilder) : un menu SANS attribut
    // menuIndex est ajouté au groupe SUIVANT (append), un menuIndex
    // explicite désigne son groupe et fait avancer le compteur.
    let nextMenuGroup = 0;
    for (const child of layoutNode.children) {
      if (child.tag === 'sound') {
        const type = child.attrs.type;
        const src = child.attrs.src;
        if (type && src) layout.sounds[type] = src;
        continue;
      }
      if (!ELEMENT_KINDS.has(child.tag)) {
        warnings.push(`Élément inconnu ignoré : <${child.tag}>.`);
        continue;
      }
      const el: ThemeElement = {
        kind: child.tag as ThemeElement['kind'],
        props: { ...child.attrs },
        animations: parseAnimations(child),
        textContent: child.text.trim() !== '' ? child.text.trim() : undefined,
      };
      if (child.tag === 'menu') {
        el.menu = parseMenu(child, warnings);
        const rawIndex = child.attrs.menuIndex;
        if (rawIndex !== undefined && rawIndex !== '') {
          el.menu.menuIndex = parseNumber(rawIndex, nextMenuGroup);
          nextMenuGroup = Math.max(nextMenuGroup, el.menu.menuIndex + 1);
        } else {
          el.menu.menuIndex = nextMenuGroup;
          nextMenuGroup += 1;
        }
      }
      layout.elements.push(el);
    }
    return layout;
  } catch (err) {
    warnings.push(`Erreur de parsing récupérée : ${err instanceof Error ? err.message : String(err)}`);
    return fallback;
  }
}
