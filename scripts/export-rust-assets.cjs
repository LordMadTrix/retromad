/**
 * Exporte les bases de donnees de reference (consoles + musees, firmes, BIOS, emulateurs)
 * au format JSON embarque pour le backend Rust (src-tauri/data/) et genere le jeu
 * d'icones natives (.png RGBA 32-bit et .ico multi-resolution) en pur Node.js (sans dependance native).
 *
 * Les donnees sources vivent dans src/data/legacy/ (anciennement electron/data/,
 * consommees via le dossier compile dist-electron, supprime depuis). Ce script
 * les transpile a la volee avec le TypeScript du projet dans un dossier
 * temporaire : aucune etape de build prealable n'est requise.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const rootDir = path.resolve(__dirname, '..');

// Transpilation a la volee des donnees heritees TypeScript : les imports de
// types (../../types) sont elides par le transpileur, seul l'import de valeur
// ./museumData de systems.ts subsiste et se resout dans le dossier temporaire.
function loadLegacyData() {
  const ts = require(path.join(rootDir, 'node_modules', 'typescript'));
  const srcDir = path.join(rootDir, 'src', 'data', 'legacy');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'retromad-legacy-'));
  try {
    for (const name of ['systems', 'companies', 'emulators', 'museumData', 'biosData']) {
      const source = fs.readFileSync(path.join(srcDir, name + '.ts'), 'utf-8');
      const { outputText } = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
        fileName: name + '.ts',
      });
      fs.writeFileSync(path.join(tmpDir, name + '.js'), outputText, 'utf-8');
    }
    return {
      SYSTEMS: require(path.join(tmpDir, 'systems.js')).SYSTEMS,
      COMPANIES: require(path.join(tmpDir, 'companies.js')).COMPANIES,
      ALL_BIOS_DEFINITIONS: require(path.join(tmpDir, 'biosData.js')).ALL_BIOS_DEFINITIONS,
      BUILTIN_EMULATORS: require(path.join(tmpDir, 'emulators.js')).BUILTIN_EMULATORS,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

const { SYSTEMS, COMPANIES, ALL_BIOS_DEFINITIONS, BUILTIN_EMULATORS } = loadLegacyData();

const dataOutDir = path.join(rootDir, 'src-tauri', 'data');
const iconsOutDir = path.join(rootDir, 'src-tauri', 'icons');

fs.mkdirSync(dataOutDir, { recursive: true });
fs.mkdirSync(iconsOutDir, { recursive: true });

// 1. Export des données de référence JSON
fs.writeFileSync(path.join(dataOutDir, 'systems.json'), JSON.stringify(SYSTEMS, null, 2), 'utf-8');
fs.writeFileSync(path.join(dataOutDir, 'companies.json'), JSON.stringify(COMPANIES, null, 2), 'utf-8');
fs.writeFileSync(path.join(dataOutDir, 'bios.json'), JSON.stringify(ALL_BIOS_DEFINITIONS, null, 2), 'utf-8');
fs.writeFileSync(path.join(dataOutDir, 'emulators.json'), JSON.stringify(BUILTIN_EMULATORS, null, 2), 'utf-8');

console.log(
  `[Export Rust] Données exportées : ${SYSTEMS.length} systèmes, ${COMPANIES.length} firmes, ${ALL_BIOS_DEFINITIONS.length} BIOS, ${BUILTIN_EMULATORS.length} émulateurs.`
);

// 2. Encodeur PNG RGBA 32-bit pur Node.js (requis par Tauri v2)
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbaPng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8 bits
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filtre None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// Rendu vectoriel procédural fidèle à public/retromad.svg (borne d'arcade néon)
function renderArcadeIconPng(size) {
  const buf = Buffer.alloc(size * size * 4);
  const inv = 512 / size;

  function insideRoundedRect(x, y, rx0, ry0, rw, rh, rad) {
    if (x < rx0 || x > rx0 + rw || y < ry0 || y > ry0 + rh) return false;
    const cx = Math.max(rx0 + rad, Math.min(rx0 + rw - rad, x));
    const cy = Math.max(ry0 + rad, Math.min(ry0 + rh - rad, y));
    return (x - cx) * (x - cx) + (y - cy) * (y - cy) <= rad * rad;
  }

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const x = (px + 0.5) * inv;
      const y = (py + 0.5) * inv;
      const idx = (py * size + px) * 4;

      if (!insideRoundedRect(x, y, 4, 4, 504, 504, 96)) {
        buf[idx] = 0;
        buf[idx + 1] = 0;
        buf[idx + 2] = 0;
        buf[idx + 3] = 0;
        continue;
      }

      // Fond dégradé sombre #0b0d14 -> #161b2b
      const t = (x + y) / 1024;
      let r = Math.round(11 + (22 - 11) * t);
      let g = Math.round(13 + (27 - 13) * t);
      let b = Math.round(20 + (43 - 20) * t);

      // Cadre néon externe
      const inOuter = insideRoundedRect(x, y, 24, 24, 464, 464, 80);
      const inOuterInner = insideRoundedRect(x, y, 32, 32, 448, 448, 74);
      if (inOuter && !inOuterInner) {
        r = 0; g = 210; b = 245;
      }

      // Marquee supérieur (trapèze néon rose)
      if (y >= 110 && y <= 170) {
        const prog = (y - 110) / 60;
        const left = 120 - 24 * prog;
        const right = 392 + 24 * prog;
        if (x >= left && x <= right) {
          const border = y < 118 || y > 162 || x < left + 8 || x > right - 8;
          if (border) {
            r = 255; g = 0; b = 127;
          } else {
            r = 28; g = 34; b = 53;
          }
        }
      }

      // Écran CRT central + scanlines cyan + cœur pixel rose
      if (insideRoundedRect(x, y, 116, 186, 280, 170, 18)) {
        if (!insideRoundedRect(x, y, 124, 194, 264, 154, 12)) {
          r = 0; g = 242; b = 254;
        } else {
          r = 8; g = 10; b = 16;
          if (Math.floor(y / 14) % 2 === 0) {
            r = 10; g = 34; b = 46;
          }
          // Cœur néon au centre de l'écran (256, 272)
          const hx = (x - 256) / 30;
          const hy = (268 - y) / 28;
          const heartEq = Math.pow(hx * hx + hy * hy - 1, 3) - hx * hx * hy * hy * hy;
          if (heartEq <= 0) {
            r = 255; g = 16; b = 136;
          }
        }
      }

      // Pupitre de contrôle arcade
      if (y >= 376 && y <= 450) {
        const prog = (y - 376) / 74;
        const left = 80 + 32 * prog;
        const right = 432 - 32 * prog;
        if (x >= left && x <= right) {
          r = 28; g = 34; b = 53;
        }
      }

      // Tige + boule du joystick
      if (x >= 175 && x <= 185 && y >= 395 && y <= 428) {
        r = 150; g = 168; b = 180;
      }
      if ((x - 180) * (x - 180) + (y - 390) * (y - 390) <= 17 * 17) {
        r = 255; g = 0; b = 127;
      }

      // 3 boutons d'action arcade (Cyan, Rose, Or)
      if ((x - 280) * (x - 280) + (y - 415) * (y - 415) <= 13 * 13) {
        r = 0; g = 242; b = 254;
      }
      if ((x - 315) * (x - 315) + (y - 405) * (y - 405) <= 13 * 13) {
        r = 255; g = 0; b = 127;
      }
      if ((x - 350) * (x - 350) + (y - 415) * (y - 415) <= 13 * 13) {
        r = 255; g = 215; b = 0;
      }

      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = 255;
    }
  }

  return encodeRgbaPng(size, size, buf);
}

const png16 = renderArcadeIconPng(16);
const png32 = renderArcadeIconPng(32);
const png48 = renderArcadeIconPng(48);
const png128 = renderArcadeIconPng(128);
const png256 = renderArcadeIconPng(256);
const png512 = renderArcadeIconPng(512);

fs.writeFileSync(path.join(iconsOutDir, '32x32.png'), png32);
fs.writeFileSync(path.join(iconsOutDir, '128x128.png'), png128);
fs.writeFileSync(path.join(iconsOutDir, '128x128@2x.png'), png256);
fs.writeFileSync(path.join(iconsOutDir, 'icon.png'), png512);

function buildIco(entries) {
  const count = entries.length;
  const headerSize = 6 + count * 16;
  const totalSize = headerSize + entries.reduce((acc, e) => acc + e.png.length, 0);
  const out = Buffer.alloc(totalSize);

  out.writeUInt16LE(0, 0);
  out.writeUInt16LE(1, 2);
  out.writeUInt16LE(count, 4);

  let offset = headerSize;
  entries.forEach((entry, idx) => {
    const pos = 6 + idx * 16;
    out.writeUInt8(entry.size >= 256 ? 0 : entry.size, pos);
    out.writeUInt8(entry.size >= 256 ? 0 : entry.size, pos + 1);
    out.writeUInt8(0, pos + 2);
    out.writeUInt8(0, pos + 3);
    out.writeUInt16LE(1, pos + 4);
    out.writeUInt16LE(32, pos + 6);
    out.writeUInt32LE(entry.png.length, pos + 8);
    out.writeUInt32LE(offset, pos + 12);
    entry.png.copy(out, offset);
    offset += entry.png.length;
  });

  return out;
}

const icoBuffer = buildIco([
  { size: 16, png: png16 },
  { size: 32, png: png32 },
  { size: 48, png: png48 },
  { size: 256, png: png256 },
]);
fs.writeFileSync(path.join(iconsOutDir, 'icon.ico'), icoBuffer);

console.log('[Export Rust] Icônes natives générées dans src-tauri/icons/ (PNG RGBA + ICO).');
