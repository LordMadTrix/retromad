/**
 * Tailles effectives d'un média, selon la sémantique du format RetroFE
 * (ViewInfo::AbsoluteWidth/AbsoluteHeight puis ScaledWidth/ScaledHeight) :
 *
 * - aucune dimension imposée : taille naturelle ;
 * - une seule dimension imposée : l'autre suit le ratio naturel ;
 * - deux dimensions imposées : boîte exacte (étirement) ;
 * - bornes min/max : l'autre dimension est mise à l'échelle
 *   proportionnellement pour respecter la borne franchie ; quand les
 *   deux dimensions sont sous leur minimum, RetroFE borne chacune
 *   indépendamment (reproduit tel quel).
 *
 * Les bornes absentes valent 0 (min) et +infini (max), comme ViewInfo.
 * Sans dimensions naturelles connues, seule la boîte exacte (deux
 * dimensions imposées) peut être calculée ; sinon `undefined` (l'appelant
 * garde son repli d'affichage en attendant le chargement du média).
 */

export interface MediaSizeInput {
  width?: number;
  height?: number;
  minWidth?: number;
  maxWidth?: number;
  minHeight?: number;
  maxHeight?: number;
}

export interface NaturalSize {
  w: number;
  h: number;
}

interface Bounds {
  minW: number;
  minH: number;
  maxW: number;
  maxH: number;
}

function absoluteWidth(def: MediaSizeInput, nat: NaturalSize): number {
  if (def.width === undefined && def.height === undefined) return nat.w;
  if (def.width === undefined) return nat.h !== 0 ? (nat.w * (def.height ?? 0)) / nat.h : 0;
  return def.width;
}

function absoluteHeight(def: MediaSizeInput, nat: NaturalSize): number {
  if (def.width === undefined && def.height === undefined) return nat.h;
  if (def.height === undefined) return nat.w !== 0 ? (nat.h * (def.width ?? 0)) / nat.w : 0;
  return def.height;
}

/** Miroir de ViewInfo::ScaledWidth (calcule depuis les tailles absolues). */
function scaledWidth(absW: number, absH: number, b: Bounds): number {
  let width = absW;
  const height = absH;
  if (height < b.minH || width < b.minW) {
    const scaleH = b.minH / height;
    const scaleW = b.minW / width;
    if (height >= b.minH && width < b.minW) {
      width = b.minW;
    } else if (height < b.minH && width >= b.minW) {
      width = scaleH * width;
    } else {
      width = scaleH > scaleW ? b.minW : width * scaleH;
    }
  }
  if (width > b.maxW || height > b.maxH) {
    const scaleH = b.maxH / height;
    const scaleW = b.maxW / width;
    if (height <= b.maxH && width > b.maxW) {
      width = b.maxW;
    } else if (height > b.maxH && width <= b.maxW) {
      width = scaleH * width;
    } else {
      width = scaleH > scaleW ? b.maxW : width * scaleH;
    }
  }
  return width;
}

/** Miroir de ViewInfo::ScaledHeight (calcule depuis les tailles absolues). */
function scaledHeight(absW: number, absH: number, b: Bounds): number {
  let height = absH;
  const width = absW;
  if (height < b.minH || width < b.minW) {
    const scaleH = b.minH / height;
    const scaleW = b.minW / width;
    if (width >= b.minW && height < b.minH) {
      height = b.minH;
    } else if (width < b.minW && height >= b.minH) {
      height = scaleW * height;
    } else {
      height = scaleH > scaleW ? b.minH : height * scaleW;
    }
  }
  if (width > b.maxW || height > b.maxH) {
    const scaleH = b.maxH / height;
    const scaleW = b.maxW / width;
    if (width <= b.maxW && height > b.maxH) {
      height = b.maxH;
    } else if (width > b.maxW && height <= b.maxW) {
      height = scaleW * height;
    } else {
      height = scaleH < scaleW ? b.maxH : height * scaleW;
    }
  }
  return height;
}

/**
 * Taille effective d'un média : dimensions imposées + dimensions
 * naturelles + bornes. `undefined` si le calcul exige des dimensions
 * naturelles encore inconnues.
 */
export function effectiveMediaSize(
  def: MediaSizeInput,
  natural?: NaturalSize
): { w: number; h: number } | undefined {
  const bounds: Bounds = {
    minW: def.minWidth ?? 0,
    minH: def.minHeight ?? 0,
    maxW: def.maxWidth ?? Number.POSITIVE_INFINITY,
    maxH: def.maxHeight ?? Number.POSITIVE_INFINITY,
  };
  if (!natural || natural.w <= 0 || natural.h <= 0) {
    if (def.width !== undefined && def.height !== undefined) {
      return {
        w: scaledWidth(def.width, def.height, bounds),
        h: scaledHeight(def.width, def.height, bounds),
      };
    }
    return undefined;
  }
  const absW = absoluteWidth(def, natural);
  const absH = absoluteHeight(def, natural);
  return { w: scaledWidth(absW, absH, bounds), h: scaledHeight(absW, absH, bounds) };
}
