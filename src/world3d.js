/**
 * src/world3d.js
 * KODLAYICI AJAN + ATMOSFER AJANI
 * Sinematik Denis Villeneuve Dune kalitesinde Three.js 3D 360° Çöl Motoru:
 * - Prosedürel PBR Canvas Dokuları (rüzgâr dalgalı kum diffuse+bump, tabakalı bazalt/kumtaşı kaya, Shai-Hulud kabuğu, metal hasatçı)
 * - Özel GLSL Gökyüzü Kubbesi (Gündüz / Gün Batımı / Gece), ikiz Arrakis ayları ve yıldızlar
 * - Rüzgârda savrulan 3D kum/baharat toz parçacıkları
 * - Artiküle damıtık zırh karakteri (yürüyüş animasyonu, pelerin, su deposu, Ibad vizör)
 * - Kanat çırpan Harkonnen ornitopteri ve aktif kırmızı spot ışığı
 * - İki aşamalı dev Shai-Hulud (sismik toz dalgası -> kavisli/kıvrımlı yüzeye çıkış, kamera sarsıntısı, FOV darbesi)
 * - Kesin çarpışma: tek kaynaklı _getRampInfo() ile kayalık ve rampa fiziği
 * - Tam Bellek Temizliği (dispose + shadow map + forceContextLoss)
 */

import * as THREE from 'three';
import { audio } from './audio.js';

const WORLD_RADIUS = 88;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function mulberry32(seed) {
  let a = (seed >>> 0) || 1;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2D(ix, iz) {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function noise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm2D(x, z, octaves = 4) {
  let val = 0;
  let amp = 0.5;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    val += amp * noise2D(x * freq, z * freq);
    freq *= 2.03;
    amp *= 0.5;
  }
  return val;
}

function ridged2D(x, z, octaves = 4) {
  let val = 0;
  let amp = 0.55;
  let freq = 1.0;
  let weight = 1.0;
  for (let i = 0; i < octaves; i++) {
    let n = 1.0 - Math.abs(noise2D(x * freq, z * freq) * 2.0 - 1.0);
    n = n * n * weight;
    weight = clamp(n * 1.4, 0.25, 1.0);
    val += n * amp;
    freq *= 2.08;
    amp *= 0.48;
  }
  return val;
}

function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Natural wind-carved Arrakis transverse dunes:
 * Smooth gentle windward slopes meeting crisper leeward slip-faces.
 */
function getDuneHeight(x, z) {
  const wx = x * 0.86 - z * 0.51;
  const wz = x * 0.51 + z * 0.86;
  const warp = (fbm2D(x * 0.015 + 3.1, z * 0.015 + 7.4, 3) - 0.5) * 20.0;

  const p = (wz + warp) * 0.024 + Math.sin(wx * 0.024) * 0.16;
  const u = ((p % 1) + 1) % 1;
  const crestPos = 0.70;
  let wave;
  if (u < crestPos) {
    wave = 0.5 - 0.5 * Math.cos((u / crestPos) * Math.PI);
  } else {
    wave = 0.5 + 0.5 * Math.cos(((u - crestPos) / (1.0 - crestPos)) * Math.PI);
  }
  const primary = Math.pow(wave, 1.25) * 3.25 - 1.5;

  const secondary = (ridged2D(x * 0.024 + 11.2, z * 0.024 - 4.7, 3) - 0.35) * 1.15;
  const micro = (fbm2D(x * 0.075 - 5.3, z * 0.075 + 2.9, 2) - 0.5) * 0.35;

  return clamp(primary * 0.88 + secondary * 0.65 + micro, -2.3, 2.6);
}

/* ---------- PROSEDÜREL PBR DOKU & GEOMETRİ ÜRETİCİLERİ ---------- */

function buildNormalMapFromHeight(heights, size, strength = 2.2) {
  const nCanvas = document.createElement('canvas');
  nCanvas.width = size;
  nCanvas.height = size;
  const nCtx = nCanvas.getContext('2d');
  const nImg = nCtx.createImageData(size, size);

  const sample = (x, y) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heights[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      const i = (y * size + x) * 4;
      nImg.data[i] = clamp(Math.round((nx * invLen * 0.5 + 0.5) * 255), 0, 255);
      nImg.data[i + 1] = clamp(Math.round((ny * invLen * 0.5 + 0.5) * 255), 0, 255);
      nImg.data[i + 2] = clamp(Math.round((nz * invLen * 0.5 + 0.5) * 255), 0, 255);
      nImg.data[i + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);
  return new THREE.CanvasTexture(nCanvas);
}

function createSandTextures(timeOfDay, maxAnisotropy = 4) {
  const size = 512;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const dCtx = diffCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');

  // Bright desaturated Denis Villeneuve sand palette (prevents double-darkening with vertex colors)
  const base =
    timeOfDay === 'night'
      ? [130, 126, 122]
      : timeOfDay === 'sunset'
      ? [212, 172, 134]
      : [222, 198, 162];

  const dImg = dCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const i = idx * 4;
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;

      // Smooth periodic patch mask so smooth slip-face sand alternates organically with wind ripples
      const patchRaw =
        Math.sin(u * 1 + Math.cos(v * 2) * 0.7) * 0.45 +
        Math.cos(v * 1 - Math.sin(u * 2) * 0.6) * 0.4 +
        Math.sin(u * 2 + v * 2 + 0.8) * 0.25;
      const rippleMask = smoothstepJS(-0.65, 0.55, patchRaw) * 0.7 + 0.3;

      const warpA =
        Math.sin(u * 1 + Math.cos(v * 1) * 0.9) * 0.85 +
        Math.cos(u * 2 - Math.sin(v * 2) * 0.8) * 0.48 +
        Math.sin(u * 4 + v * 1) * 0.22;
      const warpB =
        Math.cos(v * 2 + Math.sin(u * 1) * 0.75) * 0.7 +
        Math.sin(v * 3 + u * 2) * 0.32;

      // Two crossing fine domain-warped ripple sets (no uniform corduroy stripes)
      const p1 = v * 14 + u * 1 + warpA;
      const r1 = (Math.sin(p1) * 0.52 + Math.sin(p1 * 2.0 - 0.5) * 0.14) * rippleMask;
      const p2 = v * 9 - u * 4 + warpB;
      const r2 = Math.sin(p2) * 0.22 * (1.15 - rippleMask * 0.55);

      const macroVar = Math.sin(u * 1 + 0.5) * Math.cos(v * 1 - 0.3) * 0.5 + Math.cos(u * 2 - v * 2) * 0.25;
      const grain = (hash2D(x * 1.37, y * 1.91) - 0.5) * 0.52;

      const h = r1 + r2 + grain * 0.42;
      heights[idx] = h;

      const shade = (r1 + r2) * 10.5 + macroVar * 6.5 + grain * 12;
      const spark = hash2D(x * 3.1 + 9, y * 2.7 + 4);
      const spiceFleck = spark > 0.9968 ? 1 : 0;
      const quartz = spark < 0.015 ? 1 : 0;

      dImg.data[i] = clamp(Math.round(base[0] + shade + spiceFleck * 30 + quartz * 10), 0, 255);
      dImg.data[i + 1] = clamp(Math.round(base[1] + shade * 0.92 - spiceFleck * 8 + quartz * 9), 0, 255);
      dImg.data[i + 2] = clamp(Math.round(base[2] + shade * 0.82 - spiceFleck * 16 + quartz * 8), 0, 255);
      dImg.data[i + 3] = 255;

      const roughVal = clamp(Math.round(234 - r1 * 14 - quartz * 38 + grain * 14), 190, 252);
      rImg.data[i] = roughVal;
      rImg.data[i + 1] = roughVal;
      rImg.data[i + 2] = roughVal;
      rImg.data[i + 3] = 255;
    }
  }
  dCtx.putImageData(dImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const aniso = Math.min(8, maxAnisotropy || 4);
  const map = new THREE.CanvasTexture(diffCanvas);
  const normalMap = buildNormalMapFromHeight(heights, size, 1.5);
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);

  [map, normalMap, roughnessMap].forEach((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(22, 22);
    t.anisotropy = aniso;
  });
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, normalMap, roughnessMap };
}

function createRockTextures(timeOfDay, maxAnisotropy = 4) {
  const size = 512;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const dCtx = diffCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');

  // Bright weathered Wadi Rum sandstone & dust-coated strata (prevents dark hockey-puck mesas)
  const base =
    timeOfDay === 'night'
      ? [106, 102, 98]
      : timeOfDay === 'sunset'
      ? [162, 126, 98]
      : [166, 140, 114];
  const dustCol =
    timeOfDay === 'night'
      ? [138, 132, 126]
      : timeOfDay === 'sunset'
      ? [208, 166, 128]
      : [216, 192, 158];

  const dImg = dCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const idx = y * size + x;
      const i = idx * 4;

      const strataWarp =
        Math.sin(u * 2 + Math.cos(v * 2) * 0.72) * 0.42 +
        Math.cos(u * 3 - Math.sin(v * 1) * 0.55) * 0.28 +
        Math.sin(u * 5 + Math.cos(v * 3) * 0.3) * 0.16;
      const strata =
        Math.sin(v * 8 + strataWarp * 3.4) * 0.55 +
        Math.sin(v * 19 + strataWarp * 5.2 + Math.sin(u * 2) * 0.6) * 0.28 +
        Math.sin(v * 37 + strataWarp * 6.8) * 0.12 +
        Math.sin(v * 3 + strataWarp * 1.4) * 0.24;

      // Subtle irregular weathering blotches & fine sandstone pitting (NO rectangular grid fissures)
      const blotch =
        Math.sin(u * 2 + v * 1 + Math.cos(u * 3 - v * 2) * 0.8) * 0.35 +
        Math.cos(u * 4 - v * 2 + 1.1) * 0.2;
      const pitRaw = hash2D(x * 1.3 + 7, y * 1.7 + 11);
      const pit = pitRaw < 0.03 ? -0.34 : 0;
      const grain = (hash2D(x * 1.9 + 3, y * 2.3 + 5) - 0.5) * 0.55;
      const dustMask = clamp(0.36 + strata * 0.24 + blotch * 0.16, 0.08, 0.82);

      const h = strata * 0.68 + blotch * 0.22 + pit + grain * 0.38;
      heights[idx] = h;
      const shade = h * 15;

      const r = base[0] * (1 - dustMask) + dustCol[0] * dustMask + shade;
      const g = base[1] * (1 - dustMask) + dustCol[1] * dustMask + shade * 0.9;
      const b = base[2] * (1 - dustMask) + dustCol[2] * dustMask + shade * 0.8;

      dImg.data[i] = clamp(Math.round(r), 0, 255);
      dImg.data[i + 1] = clamp(Math.round(g), 0, 255);
      dImg.data[i + 2] = clamp(Math.round(b), 0, 255);
      dImg.data[i + 3] = 255;

      const roughVal = clamp(Math.round(230 + dustMask * 14 - strata * 8 + grain * 16), 208, 252);
      rImg.data[i] = roughVal;
      rImg.data[i + 1] = roughVal;
      rImg.data[i + 2] = roughVal;
      rImg.data[i + 3] = 255;
    }
  }
  dCtx.putImageData(dImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const aniso = Math.min(8, maxAnisotropy || 4);
  const map = new THREE.CanvasTexture(diffCanvas);
  const normalMap = buildNormalMapFromHeight(heights, size, 1.85);
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  [map, normalMap, roughnessMap].forEach((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2, 2);
    t.anisotropy = aniso;
  });
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, normalMap, roughnessMap };
}

function createMesaTopTextures(timeOfDay, maxAnisotropy = 4) {
  const size = 256;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const dCtx = diffCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');

  const rockBase =
    timeOfDay === 'night'
      ? [120, 114, 108]
      : timeOfDay === 'sunset'
      ? [194, 158, 124]
      : [206, 182, 148];
  const sandDrift =
    timeOfDay === 'night'
      ? [132, 126, 120]
      : timeOfDay === 'sunset'
      ? [210, 174, 138]
      : [220, 196, 162];

  const dImg = dCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const idx = y * size + x;
      const i = idx * 4;

      // Subtle broad multi-angle wind drift (zero repeating spots or grids)
      const driftRaw =
        Math.sin(u + v * 0.5) * 0.35 +
        Math.cos(u * 0.5 - v + 0.7) * 0.3 +
        Math.sin(u * 2 + v * 1 + 1.2) * 0.15;
      const driftMask = smoothstepJS(-0.6, 0.6, driftRaw);
      const subtleRipple = Math.sin(v * 6 + Math.sin(u * 1) * 0.8) * 0.08 * driftMask;
      const grain = (hash2D(x * 1.57 + 2.3, y * 1.93 + 8.1) - 0.5) * 0.38;

      const h = driftMask * 0.18 + subtleRipple + grain * 0.35;
      heights[idx] = h;
      const shade = subtleRipple * 8 + grain * 10;

      dImg.data[i] = clamp(Math.round(rockBase[0] * (1 - driftMask) + sandDrift[0] * driftMask + shade), 0, 255);
      dImg.data[i + 1] = clamp(Math.round(rockBase[1] * (1 - driftMask) + sandDrift[1] * driftMask + shade * 0.92), 0, 255);
      dImg.data[i + 2] = clamp(Math.round(rockBase[2] * (1 - driftMask) + sandDrift[2] * driftMask + shade * 0.84), 0, 255);
      dImg.data[i + 3] = 255;

      const roughVal = clamp(Math.round(236 + driftMask * 10 + grain * 12), 214, 252);
      rImg.data[i] = roughVal;
      rImg.data[i + 1] = roughVal;
      rImg.data[i + 2] = roughVal;
      rImg.data[i + 3] = 255;
    }
  }
  dCtx.putImageData(dImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const aniso = Math.min(8, maxAnisotropy || 4);
  const map = new THREE.CanvasTexture(diffCanvas);
  const normalMap = buildNormalMapFromHeight(heights, size, 0.85);
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  [map, normalMap, roughnessMap].forEach((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1, 1);
    t.anisotropy = aniso;
  });
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, normalMap, roughnessMap };
}

function createStillsuitTextures(maxAnisotropy = 4) {
  const size = 256;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const dCtx = diffCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');

  const dImg = dCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const idx = y * size + x;
      const i = idx * 4;

      // Micro-ribbed quilted Dune stillsuit weave + faint anatomical seam lines
      const rib = Math.sin(v * 28 + Math.sin(u * 4) * 0.2) * 0.4;
      const cross = Math.sin(u * 14) * 0.14;
      const seam = (x % 64 < 2 || y % 64 < 2) ? -0.55 : 0;
      const dust = Math.max(0, fbm2D(x * 0.045, y * 0.045, 3) - 0.55) * 0.35;
      const grain = (hash2D(x * 1.7, y * 2.1) - 0.5) * 0.22;

      const h = rib * 0.55 + cross + seam + grain;
      heights[idx] = h;

      // Neutral light grey [205..248] so house colors stay faithful while gaining crisp surface weave
      const lum = clamp(Math.round(226 + rib * 12 + cross * 7 + seam * 22 + dust * 16 + grain * 10), 175, 250);
      dImg.data[i] = clamp(lum + Math.round(dust * 10), 0, 255);
      dImg.data[i + 1] = clamp(lum + Math.round(dust * 4), 0, 255);
      dImg.data[i + 2] = clamp(lum - Math.round(dust * 6), 0, 255);
      dImg.data[i + 3] = 255;

      const rVal = clamp(Math.round(168 - rib * 18 + dust * 62 - seam * 35), 118, 245);
      rImg.data[i] = rVal;
      rImg.data[i + 1] = rVal;
      rImg.data[i + 2] = rVal;
      rImg.data[i + 3] = 255;
    }
  }
  dCtx.putImageData(dImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const aniso = Math.min(8, maxAnisotropy || 4);
  const map = new THREE.CanvasTexture(diffCanvas);
  const normalMap = buildNormalMapFromHeight(heights, size, 2.2);
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  [map, normalMap, roughnessMap].forEach((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2, 2);
    t.anisotropy = aniso;
  });
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, normalMap, roughnessMap };
}

function createClothTextures(maxAnisotropy = 4) {
  const size = 256;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const dCtx = diffCanvas.getContext('2d');
  const dImg = dCtx.createImageData(size, size);
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const vNorm = y / (size - 1);
    const hemDust = Math.pow(vNorm, 2.2) * 0.65;
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const i = idx * 4;
      const warp = Math.sin((x / size) * Math.PI * 96) * 0.35;
      const weft = Math.sin((y / size) * Math.PI * 72) * 0.38;
      const crease = Math.sin((x / size) * Math.PI * 10 + vNorm * 2.5) * 0.18;
      const grain = (hash2D(x * 1.5 + 2, y * 1.9 + 7) - 0.5) * 0.25;

      const h = (warp + weft) * 0.45 + crease + grain * 0.35;
      heights[idx] = h;

      // Neutral light woven linen [205..245] with subtle desert-dust warmth toward the hem
      const lum = 222 + (warp + weft) * 9 + crease * 14 + grain * 10;
      dImg.data[i] = clamp(Math.round(lum + hemDust * 22), 185, 250);
      dImg.data[i + 1] = clamp(Math.round(lum + hemDust * 10), 178, 245);
      dImg.data[i + 2] = clamp(Math.round(lum - hemDust * 12), 160, 238);
      dImg.data[i + 3] = 255;
    }
  }
  dCtx.putImageData(dImg, 0, 0);

  const aniso = Math.min(8, maxAnisotropy || 4);
  const map = new THREE.CanvasTexture(diffCanvas);
  const normalMap = buildNormalMapFromHeight(heights, size, 1.8);
  [map, normalMap].forEach((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
  });
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, normalMap };
}

function createMoonTexture(baseHex = 0xdbe2ee, craterHex = 0x9aa4b5) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const baseCol = new THREE.Color(baseHex);
  const craterCol = new THREE.Color(craterHex);
  const tmp = new THREE.Color();
  const img = ctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = (y * size + x) * 4;
      const mare = fbm2D(u * 4.5 + 1.3, v * 4.5 + 2.7, 4);
      const detail = fbm2D(u * 14.0 - 3.1, v * 14.0 + 4.9, 3);
      const blend = smoothstepJS(0.32, 0.72, mare * 0.75 + detail * 0.25);
      tmp.copy(craterCol).lerp(baseCol, blend);
      img.data[i] = clamp(Math.round(tmp.r * 255), 0, 255);
      img.data[i + 1] = clamp(Math.round(tmp.g * 255), 0, 255);
      img.data[i + 2] = clamp(Math.round(tmp.b * 255), 0, 255);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Subtle soft lunar craters
  for (let k = 0; k < 24; k++) {
    const cx = hash2D(k * 3.7, 1.9) * size;
    const cy = hash2D(k * 2.3, 8.1) * size;
    const cr = 5 + hash2D(k, 4.4) * 18;
    const grad = ctx.createRadialGradient(cx, cy, cr * 0.15, cx, cy, cr);
    grad.addColorStop(0, 'rgba(60, 64, 72, 0.24)');
    grad.addColorStop(0.7, 'rgba(90, 94, 104, 0.12)');
    grad.addColorStop(0.88, 'rgba(255, 255, 255, 0.14)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, cr, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createVerticalPlumeTexture() {
  const w = 64;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const v = 1 - y / (h - 1); // 0 bottom -> 1 top
    const verticalFade = smoothstepJS(0.0, 0.18, v) * (1 - smoothstepJS(0.32, 1.0, v));
    for (let x = 0; x < w; x++) {
      const u = x / (w - 1);
      const wisp = 0.65 + 0.35 * fbm2D(u * 4.5 + 1.2, v * 5.0 - 0.8, 3);
      const edge = Math.sin(u * Math.PI);
      const alpha = clamp(verticalFade * wisp * Math.pow(edge, 0.6), 0, 1);
      const i = (y * w + x) * 4;
      img.data[i] = 255;
      img.data[i + 1] = Math.round(188 + v * 35);
      img.data[i + 2] = Math.round(110 + v * 45);
      img.data[i + 3] = Math.round(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Organically eroded sandstone mesa built as a custom indexed BufferGeometry.
 * Local y = 0 corresponds directly to world y = 0: plateau top sits strictly at y = height,
 * deep skirt extends down to y = -3.8. Ramp corridor stays cleared so talus never clips the ramp.
 */
function createSculptedMesaGeo(radius, height, rampAngle = 0, seed = 1, radialSegs = 64, heightSegs = 22) {
  const depthBelow = 3.8;
  const totalH = height + depthBelow;
  const topRings = 5;

  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  const topCol = new THREE.Color(0xf2e5d2);
  const topPatchCol = new THREE.Color(0xe2d0b8);
  const cliffCol = new THREE.Color(0xdac8b5);
  const baseDustCol = new THREE.Color(0xf8e9d2);
  const tmp = new THREE.Color();

  const rimRadiusAt = (ang) => {
    const warp = (fbm2D(Math.cos(ang) * 2.2 + seed * 3.7, Math.sin(ang) * 2.2 + seed * 5.3, 3) - 0.5) * 0.84;
    const rampClear = smoothstepJS(0.32, 0.68, Math.abs(angleDiff(ang, rampAngle)));
    return radius + warp * (0.42 + 0.58 * rampClear);
  };

  // --- 1. Subdivided plateau top cap ---
  // Center vertex (index 0)
  positions.push(0, height + (noise2D(seed, seed) - 0.5) * 0.05, 0);
  uvs.push(0, 0);
  colors.push(topCol.r, topCol.g, topCol.b);

  const capRingStart = 1;
  for (let rIdx = 1; rIdx <= topRings; rIdx++) {
    const frac = rIdx / topRings;
    for (let aIdx = 0; aIdx <= radialSegs; aIdx++) {
      const u = aIdx / radialSegs;
      const ang = u * Math.PI * 2;
      const rimR = rimRadiusAt(ang);
      const r = rimR * frac;
      const x = Math.cos(ang) * r;
      const z = Math.sin(ang) * r;
      const micro = frac < 0.99 ? (noise2D(x * 0.28 + seed, z * 0.28 - seed) - 0.5) * 0.09 : 0;
      const bevel = rIdx === topRings ? -0.04 : 0;
      positions.push(x, height + micro + bevel, z);
      uvs.push(x * 0.055, z * 0.055);

      const patch = fbm2D(x * 0.18 + seed * 1.9, z * 0.18 - seed * 1.1, 3);
      tmp.copy(topPatchCol).lerp(topCol, smoothstepJS(0.32, 0.68, patch));
      colors.push(tmp.r, tmp.g, tmp.b);
    }
  }

  const capStride = radialSegs + 1;
  // Center fan
  for (let aIdx = 0; aIdx < radialSegs; aIdx++) {
    indices.push(0, capRingStart + aIdx + 1, capRingStart + aIdx);
  }
  // Outer cap quads (CCW facing +Y)
  for (let rIdx = 0; rIdx < topRings - 1; rIdx++) {
    const rowA = capRingStart + rIdx * capStride;
    const rowB = rowA + capStride;
    for (let aIdx = 0; aIdx < radialSegs; aIdx++) {
      const a = rowA + aIdx;
      const b = rowA + aIdx + 1;
      const c = rowB + aIdx + 1;
      const d = rowB + aIdx;
      indices.push(a, b, c);
      indices.push(a, c, d);
    }
  }
  const capIndexCount = indices.length;

  // --- 2. Stepped sedimentary cliff wall & flared talus apron ---
  const wallStart = positions.length / 3;
  for (let hIdx = 0; hIdx <= heightSegs; hIdx++) {
    const t = hIdx / heightSegs; // 0 (top rim) -> 1 (deep base)
    const hNorm = 1 - t; // 1 (top) -> 0 (base)
    const y = height - t * totalH;

    for (let aIdx = 0; aIdx <= radialSegs; aIdx++) {
      const u = aIdx / radialSegs;
      const ang = u * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const rimR = rimRadiusAt(ang);

      const rampClear = smoothstepJS(0.32, 0.68, Math.abs(angleDiff(ang, rampAngle)));

      // Stepped flat sedimentary strata ledges below the rim
      const strataRaw = Math.sin(hNorm * 22.0 + seed * 1.4 + ca * 0.45);
      const strataStep = Math.sign(strataRaw) * Math.pow(Math.abs(strataRaw), 0.58) * 0.34;
      const fineLedge = Math.sin(hNorm * 46.0 - sa * 1.6 + seed) * 0.12;

      // Angular vertical crag ribs & buttresses
      const crag = (ridged2D(ca * 3.1 + seed * 2.1, sa * 3.1 - seed * 1.7 + hNorm * 1.1, 3) - 0.35) * 1.35;

      // Broad flared scree/talus skirt blending smoothly down into dunes
      const talusAmp = 3.0 + fbm2D(ca * 2.0 - seed, sa * 2.0 + seed, 2) * 2.6;
      const talus = hNorm < 0.72 ? Math.pow((0.72 - hNorm) / 0.72, 1.48) * talusAmp : 0;

      // Slight inward weathering right under rim
      const rimUndercut = hNorm > 0.90 && hNorm < 0.98 ? -0.18 * Math.sin(((hNorm - 0.90) / 0.08) * Math.PI) : 0;

      const edgeMask = smoothstepJS(0.99, 0.88, hNorm);
      const radOut = (strataStep + fineLedge + crag * 0.72 + talus + rimUndercut) * edgeMask * rampClear;
      const r = rimR + radOut;

      positions.push(ca * r, hIdx === 0 ? height - 0.04 : y, sa * r);
      uvs.push(u * 5.0, t * 2.0);

      // Bright natural strata vertex coloring (prevents double-darkening against rockTex)
      if (hNorm > 0.95) {
        tmp.copy(topCol).lerp(cliffCol, (1 - hNorm) / 0.05);
      } else if (hNorm < 0.42) {
        tmp.copy(baseDustCol).lerp(cliffCol, smoothstepJS(0.08, 0.42, hNorm));
      } else {
        const band = 0.88 + 0.14 * (Math.sin(hNorm * 24.0 + ang * 0.5) * 0.65 + Math.sin(hNorm * 48.0) * 0.35);
        tmp.copy(cliffCol).multiplyScalar(clamp(band, 0.84, 1.06));
      }
      colors.push(tmp.r, tmp.g, tmp.b);
    }
  }

  for (let hIdx = 0; hIdx < heightSegs; hIdx++) {
    const rowA = wallStart + hIdx * capStride;
    const rowB = rowA + capStride;
    for (let aIdx = 0; aIdx < radialSegs; aIdx++) {
      const a = rowA + aIdx;
      const b = rowB + aIdx;
      const c = rowB + aIdx + 1;
      const d = rowA + aIdx + 1;
      indices.push(a, d, b);
      indices.push(d, c, b);
    }
  }
  const wallIndexCount = indices.length - capIndexCount;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.clearGroups();
  geo.addGroup(0, capIndexCount, 0);
  geo.addGroup(capIndexCount, wallIndexCount, 1);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Grounded sculpted sandstone access ramp with rounded 9-station talus embankments.
 * Built directly in world coordinates so it merges seamlessly into the dune sand and mesa cliff.
 */
function createSculptedRampGeo(m, endY, lengthSegs = 18) {
  const dx = Math.cos(m.rampAngle);
  const dz = Math.sin(m.rampAngle);
  const perpX = -dz;
  const perpZ = dx;
  const halfW = m.rampWidth * 0.5;
  const startAlong = m.radius - 1.8;
  const endAlong = m.radius - 1.2 + m.rampLen;
  const totalLen = endAlong - startAlong;

  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  const sandSkirtCol = new THREE.Color(0xf6e6ce);
  const talusCol = new THREE.Color(0xe9d6bc);
  const rockDeckCol = new THREE.Color(0xe6d4be);
  const shoulderCol = new THREE.Color(0xe2ceb4);
  const tmp = new THREE.Color();

  const stationCount = 9;

  for (let i = 0; i <= lengthSegs; i++) {
    const t = i / lengthSegs;
    const along = startAlong + totalLen * t;
    const cx = m.x + dx * along;
    const cz = m.z + dz * along;
    const deckY = m.height * (1 - t) + endY * t;

    // Taper outer skirts cleanly inward near the mesa rim (t -> 0) so no jagged wedge sticks out
    const rimTaper = smoothstepJS(0.0, 0.28, t);
    const skirtMid = 1.15 + (1 - t) * 1.45 * rimTaper;
    const skirtOuter = 2.55 + (1 - t) * 2.85 * rimTaper;

    const rNoiseL = (noise2D(cx * 0.55 + 1.3, cz * 0.55 - 2.1) - 0.5) * 0.14;
    const rNoiseR = (noise2D(cx * 0.55 - 3.7, cz * 0.55 + 0.9) - 0.5) * 0.14;
    const midNoiseL = (noise2D(cx * 0.35 + 4.2, cz * 0.35 - 1.7) - 0.5) * 0.28;
    const midNoiseR = (noise2D(cx * 0.35 - 2.9, cz * 0.35 + 3.1) - 0.5) * 0.28;

    const stations = [
      { p: -(halfW + skirtOuter), yMode: 'skirt', col: sandSkirtCol, u: 0.0 },
      { p: -(halfW + skirtMid), yMode: 'mid', noise: midNoiseL, col: talusCol, u: 0.14 },
      { p: -(halfW + 0.48), y: deckY - 0.08 + rNoiseL, col: shoulderCol, u: 0.28 },
      { p: -halfW, y: deckY, col: rockDeckCol, u: 0.38 },
      { p: 0, y: deckY + 0.02, col: rockDeckCol, u: 0.5 },
      { p: halfW, y: deckY, col: rockDeckCol, u: 0.62 },
      { p: halfW + 0.48, y: deckY - 0.08 + rNoiseR, col: shoulderCol, u: 0.72 },
      { p: halfW + skirtMid, yMode: 'mid', noise: midNoiseR, col: talusCol, u: 0.86 },
      { p: halfW + skirtOuter, yMode: 'skirt', col: sandSkirtCol, u: 1.0 }
    ];

    for (let s = 0; s < stationCount; s++) {
      const st = stations[s];
      const wx = cx + perpX * st.p;
      const wz = cz + perpZ * st.p;
      const duneY = getDuneHeight(wx, wz);
      let wy;
      if (st.yMode === 'skirt') {
        wy = duneY - 2.2;
      } else if (st.yMode === 'mid') {
        wy = deckY * 0.42 + duneY * 0.58 + st.noise;
      } else {
        wy = st.y;
      }
      positions.push(wx, wy, wz);
      uvs.push(st.u * 1.6, t * 2.0);

      const tint = st.yMode === 'skirt' ? 1.0 : (0.95 + (noise2D(wx * 0.32, wz * 0.32) - 0.5) * 0.08);
      tmp.copy(st.col).multiplyScalar(tint);
      colors.push(tmp.r, tmp.g, tmp.b);
    }
  }

  for (let i = 0; i < lengthSegs; i++) {
    const rowA = i * stationCount;
    const rowB = rowA + stationCount;
    for (let s = 0; s < stationCount - 1; s++) {
      const a = rowA + s;
      const b = rowA + s + 1;
      const c = rowB + s + 1;
      const d = rowB + s;
      indices.push(a, b, c);
      indices.push(a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Natural weathered sandstone boulder with angular fractured cleavage, flat seated bottom, and triplanar UVs.
 */
function createSculptedBoulderGeo(seed = 1) {
  const geo = new THREE.IcosahedronGeometry(1.0, 2);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const n1 = fbm2D(x * 1.55 + seed * 3.1, z * 1.55 + y * 1.15 + seed * 1.7, 3);
    const n2 = ridged2D(x * 2.5 - y * 1.4 + seed, z * 2.5 + seed * 2.3, 2);

    // Subtle angular fracture flattening on 3 pseudo-random planes
    const p1 = Math.max(0, x * 0.72 + y * 0.45 + z * 0.52 - 0.55) * 0.35;
    const p2 = Math.max(0, -x * 0.6 + y * 0.55 - z * 0.58 - 0.58) * 0.32;
    const disp = 0.72 + n1 * 0.34 + n2 * 0.19 - p1 - p2;

    x *= disp * 1.08;
    z *= disp * 0.96;
    y *= disp * 0.64;

    // Horizontal sedimentary cleavage steps
    const step = Math.sin(y * 9.5 + seed) * 0.045;
    x += step * Math.sign(x || 1);
    y += Math.sin(y * 7.5 + x * 2.2) * 0.035;

    // Heavy flat seated bottom so rocks sit naturally in sand
    if (y < -0.28) y = -0.28 + (y + 0.28) * 0.18;

    pos.setXYZ(i, x, y, z);

    // Clean triplanar-style UV projection so rock strata never pinch
    const ax = Math.abs(x);
    const ay = Math.abs(y);
    const az = Math.abs(z);
    if (ay >= ax && ay >= az) {
      uv.setXY(i, x * 0.55 + 0.5, z * 0.55 + 0.5);
    } else if (ax >= az) {
      uv.setXY(i, z * 0.6 + 0.5, y * 0.7 + 0.5);
    } else {
      uv.setXY(i, x * 0.6 + 0.5, y * 0.7 + 0.5);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Terrain-conforming flat ring positioned relative to centerY = getDuneHeight(cx, cz).
 */
function createTerrainConformingRingGeo(cx, cz, innerR, outerR, segs = 48, yOffset = 0.08) {
  const centerY = getDuneHeight(cx, cz);
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const ang = u * Math.PI * 2;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);

    const ix = ca * innerR;
    const iz = sa * innerR;
    const iy = getDuneHeight(cx + ix, cz + iz) - centerY + yOffset;
    positions.push(ix, iy, iz);
    uvs.push(u, 0);

    const ox = ca * outerR;
    const oz = sa * outerR;
    const oy = getDuneHeight(cx + ox, cz + oz) - centerY + yOffset;
    positions.push(ox, oy, oz);
    uvs.push(u, 1);
  }

  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 3;
    const d = a + 2;
    indices.push(a, d, b);
    indices.push(d, c, b);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Terrain-conforming organic rippled spice-melange drift patch (zero dome/cone look).
 */
function createTerrainConformingSpiceGeo(cx, cz, radius = 3.15, seed = 1, radialSegs = 32, ringSegs = 6) {
  const centerY = getDuneHeight(cx, cz);
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  const coreCol = new THREE.Color(0xcf742c);
  const edgeCol = new THREE.Color(0xd8b484);
  const tmp = new THREE.Color();

  const centerDrift = 0.44 + (noise2D(seed, seed * 0.7) - 0.5) * 0.08;
  positions.push(0, centerDrift, 0);
  uvs.push(0.5, 0.5);
  colors.push(coreCol.r, coreCol.g, coreCol.b);

  for (let rIdx = 1; rIdx <= ringSegs; rIdx++) {
    const v = rIdx / ringSegs;
    for (let aIdx = 0; aIdx <= radialSegs; aIdx++) {
      const u = aIdx / radialSegs;
      const ang = u * Math.PI * 2;
      const edgeWarp = 0.8 + 0.34 * fbm2D(Math.cos(ang) * 2.4 + seed, Math.sin(ang) * 2.4 - seed, 3);
      const r = radius * v * edgeWarp;
      const lx = Math.cos(ang) * r;
      const lz = Math.sin(ang) * r;
      const baseH = getDuneHeight(cx + lx, cz + lz) - centerY;
      const mound = Math.pow(1 - v, 1.85) * 0.46;
      const ripple = Math.sin(lx * 2.2 + lz * 1.4 + seed) * 0.045 * (1 - v);
      const bury = v >= 0.99 ? -0.06 : 0;

      positions.push(lx, baseH + mound + ripple + bury, lz);
      uvs.push(0.5 + (lx / radius) * 0.5, 0.5 + (lz / radius) * 0.5);

      tmp.copy(coreCol).lerp(edgeCol, smoothstepJS(0.35, 1.0, v));
      colors.push(tmp.r, tmp.g, tmp.b);
    }
  }

  const stride = radialSegs + 1;
  for (let aIdx = 0; aIdx < radialSegs; aIdx++) {
    indices.push(0, 1 + aIdx + 1, 1 + aIdx);
  }
  for (let rIdx = 0; rIdx < ringSegs - 1; rIdx++) {
    const rowA = 1 + rIdx * stride;
    const rowB = rowA + stride;
    for (let aIdx = 0; aIdx < radialSegs; aIdx++) {
      const a = rowA + aIdx;
      const b = rowA + aIdx + 1;
      const c = rowB + aIdx + 1;
      const d = rowB + aIdx;
      indices.push(a, b, c);
      indices.push(a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Continuous distant Dune horizon & broad flat-topped Shield Wall tablelands (ZERO pointed pyramid peaks).
 */
function createHorizonEscarpmentGeo(innerR, outerR, radialSegs = 136, ringSegs = 22) {
  const geo = new THREE.BufferGeometry();
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  const sandEdge = new THREE.Color(0xf4e6d0);
  const rockMid = new THREE.Color(0xc2ad96);
  const ridgeTop = new THREE.Color(0xdecbb5);
  const tmp = new THREE.Color();

  for (let rIdx = 0; rIdx <= ringSegs; rIdx++) {
    const v = rIdx / ringSegs;
    const rad = innerR + (outerR - innerR) * v;
    const radialEnv = smoothstepJS(0.0, 0.30, v) * (1 - smoothstepJS(0.76, 1.0, v));

    for (let aIdx = 0; aIdx <= radialSegs; aIdx++) {
      const u = aIdx / radialSegs;
      const ang = u * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const x = ca * rad;
      const z = sa * rad;

      const baseH = getDuneHeight(x, z);
      const massifRaw = fbm2D(ca * 1.45 - 2.1, sa * 1.45 + 4.3, 3);
      const massifMask = smoothstepJS(0.42, 0.56, massifRaw);

      // Broad flat-topped Shield Wall plateau profile (no sharp ridges or triangular peaks)
      const plateauH =
        massifMask * (13.5 + smoothstepJS(0.56, 0.82, massifRaw) * 4.0) +
        (fbm2D(ca * 3.8 + v * 1.5, sa * 3.8 - v * 1.5, 2) - 0.5) * 1.8 * massifMask;
      const duneH = (fbm2D(ca * 3.2 + v * 1.6, sa * 3.2 + v * 1.6, 3) - 0.25) * 6.5;

      const elevated = (plateauH * massifMask + duneH * (1 - massifMask * 0.72)) * radialEnv;
      const terraceRaw = Math.sin(elevated * 0.58);
      const terrace = Math.sign(terraceRaw) * Math.pow(Math.abs(terraceRaw), 0.72) * 0.42 * massifMask * radialEnv;
      const y = baseH * (1 - v * 0.85) + elevated + terrace - 0.45 * (1 - radialEnv);

      positions.push(x, y, z);
      uvs.push(u * 18, v * 3.2);

      const hBlend = clamp(elevated / 15.0, 0, 1);
      if (massifMask > 0.25 && hBlend > 0.18) {
        tmp.copy(sandEdge).lerp(rockMid, clamp(hBlend * 1.05, 0, 1)).lerp(ridgeTop, massifMask * 0.32);
      } else {
        tmp.copy(sandEdge).lerp(ridgeTop, hBlend * 0.45);
      }
      colors.push(tmp.r, tmp.g, tmp.b);
    }
  }

  const stride = radialSegs + 1;
  for (let rIdx = 0; rIdx < ringSegs; rIdx++) {
    for (let aIdx = 0; aIdx < radialSegs; aIdx++) {
      const a = rIdx * stride + aIdx;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, d, b);
      indices.push(d, c, b);
    }
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function smoothstepJS(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function createWormTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const ring = Math.sin((y / size) * Math.PI * 24) * 0.65;
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const rib = Math.sin((x / size) * Math.PI * 30) * 0.25;
      const g = (Math.random() - 0.5) * 0.3;
      const s = (ring + rib + g) * 26;
      img.data[i] = clamp(Math.round(126 + s), 0, 255);
      img.data[i + 1] = clamp(Math.round(92 + s * 0.8), 0, 255);
      img.data[i + 2] = clamp(Math.round(62 + s * 0.65), 0, 255);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGlowTexture(innerColor, midColor, outerColor = 'rgba(0, 0, 0, 0)') {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, innerColor);
  grad.addColorStop(0.32, midColor);
  grad.addColorStop(1.0, outerColor);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class ArrakisWorld3D {
  constructor(container, options = {}) {
    this.container = container;
    this.sector = options.sector || { id: 'sihaya', name: 'Sihaya Platosu', time: 'day', spiceRichness: 1, threatLevel: 0.72, drumZones: 1 };
    this.houseId = options.houseId || 'atreides';
    this.hasSos = Boolean(options.hasSos);
    this.mods = options.mods || {};
    this.seed = options.seed || 1;
    this.event = options.event || null;
    this.flareDuration = options.flareDuration || 5.0;
    this._rng = mulberry32(this.seed);
    this.onHudUpdate = options.onHudUpdate || (() => {});
    this.onAlert = options.onAlert || (() => {});
    this.onEnd = options.onEnd || (() => {});

    this.disposed = false;
    this.rafId = null;
    this.clock = new THREE.Clock();
    this.elapsed = 0;
    this.shakeIntensity = 0;
    this._textures = [];
    this._envRT = null;
    this._maxAnisotropy = 4;

    // Extraction flare & Carryall ship state
    this.extracting = false;
    this.extractTimer = 0;
    this.flareBeacon = null;
    this.carryallShip = null;

    // House-specific active ability state & FX
    this.abilityCooldown = 0;
    this.wormFreezeTimer = 0;
    this.overdriveTimer = 0;
    this.smokeTimer = 0;
    this.abilityRings = [];
    this.spotCaught = false;

    // Smooth camera state
    this._camPosSmooth = null;
    this._camTargetSmooth = null;

    // Audio & narrative telemetry
    this.spiceCombo = 0;
    this.repairPingTimer = 0;
    this.wormWoke = false;

    // Player state
    const initialHp = 100 + (this.mods.maxHpBonus || 0);
    this.maxHp = initialHp;
    this.player = {
      x: 0,
      z: 0,
      y: 0,
      vx: 0,
      vz: 0,
      hp: initialHp,
      spiceCollected: 0,
      harvesterRescued: false,
      sandwalk: false,
      thumpersLeft: 2 + (this.mods.thumperExtra || 0),
      stepTimer: 0,
      onMesa: false,
      onDrumSand: false,
      yaw: 0,
      stridePhase: 0
    };

    // Smooth 360° camera orbit state
    this.camYaw = 0;
    this.camPitch = 0.36;
    this.camDist = 15.5;
    this.isMouseDragging = false;
    this.lastMouseX = 0;
    this.lastMouseY = 0;

    // Input state
    this.keys = new Set();
    this.touchMove = { x: 0, y: 0 };

    // World features
    this.mesas = [
      { x: 0, z: -4, radius: 10.5, height: 5.2, rampAngle: Math.PI * 0.5, rampLen: 14, rampWidth: 4.8 },
      { x: -34, z: -26, radius: 9.0, height: 6.0, rampAngle: 0.45, rampLen: 15, rampWidth: 4.6 },
      { x: 36, z: 22, radius: 9.5, height: 5.8, rampAngle: -2.2, rampLen: 15, rampWidth: 4.6 }
    ];

    this.drumZones = [];
    this.spiceNodes = [];
    this.sosNode = null;
    this.activeThumper = null;
    this.debrisParticles = [];
    this.dustPuffs = [];
    this.footprints = [];
    this._footSide = 1;
    this.dustPoints = null;
    this.lowMistPoints = null;

    // Worm AI state
    this.vibration = 0;
    this.worm = {
      stage: 'calm',
      timer: 0,
      x: 68,
      z: -62,
      breachProgress: 0,
      mesh: null,
      ringMesh: null,
      shockwaveMesh: null,
      shockwaveActive: false,
      shockwaveTimer: 0,
      segments: []
    };

    // Patrol ornithopter
    this.ornithopter = null;
    this.orniWings = [];
    this.spotAngle = 0;

    // Player animation refs
    this.playerParts = {};

    // Bound listeners
    this._onResize = this._handleResize.bind(this);
    this._onKeyDown = this._handleKeyDown.bind(this);
    this._onKeyUp = this._handleKeyUp.bind(this);
    this._onMouseDown = this._handleMouseDown.bind(this);
    this._onMouseMove = this._handleMouseMove.bind(this);
    this._onMouseUp = this._handleMouseUp.bind(this);
    this._onWheel = this._handleWheel.bind(this);
    this._onBlur = this._handleBlur.bind(this);

    this._initScene();
    this._buildAtmosphere();
    this._buildDustField();
    this._planDrumZones();
    this._buildTerrain();
    this._buildMesas();
    this._buildDrumZones();
    this._buildSpicePockets();
    if (this.hasSos) this._buildSosHarvester();
    this._buildPlayer();
    this._buildWorm();
    this._buildOrnithopter();
    this._attachListeners();

    this.player.x = 0;
    this.player.z = -3;
    this.player.y = this.getGroundHeight(this.player.x, this.player.z);
    this.playerMesh.position.set(this.player.x, this.player.y, this.player.z);

    audio.setAtmosphere(this.sector.time);
    this._emitHud();
    this._animate();
  }

  _trackTex(tex) {
    this._textures.push(tex);
    return tex;
  }

  _initScene() {
    this.scene = new THREE.Scene();

    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(58, width / height, 0.25, 480);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.sector.time === 'night' ? 1.2 : 1.08;
    this._maxAnisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy?.() || 4);

    this.container.innerHTML = '';
    this.container.appendChild(this.renderer.domElement);
  }

  _buildAtmosphere() {
    const time = this.sector.time || 'day';

    let topColor, midColor, bottomColor, fogColor, fogDensity, sunPos, scatterColor, scatterStrength, bounceColor, bounceIntensity;
    if (time === 'night') {
      topColor = new THREE.Color(0x050914);
      midColor = new THREE.Color(0x111d36);
      bottomColor = new THREE.Color(0x24201c);
      fogColor = 0x121b2d;
      fogDensity = 0.0078;
      sunPos = new THREE.Vector3(-104, 82, -138);
      scatterColor = new THREE.Color(0x7aa0d8);
      scatterStrength = 0.34;
      bounceColor = 0x3b332c;
      bounceIntensity = 0.42;
    } else if (time === 'sunset') {
      // Cinematic dusty ochre/amber-twilight (no neon red)
      topColor = new THREE.Color(0x262a3d);
      midColor = new THREE.Color(0xa66946);
      bottomColor = new THREE.Color(0xdda26c);
      fogColor = 0xab734c;
      fogDensity = 0.0072;
      sunPos = new THREE.Vector3(142, 40, -120);
      scatterColor = new THREE.Color(0xffd29a);
      scatterStrength = 0.72;
      bounceColor = 0xba8258;
      bounceIntensity = 0.62;
    } else {
      topColor = new THREE.Color(0x7e8388);
      midColor = new THREE.Color(0xc9b497);
      bottomColor = new THREE.Color(0xe6d2b4);
      fogColor = 0xcbb494;
      fogDensity = 0.0066;
      sunPos = new THREE.Vector3(122, 88, 76);
      scatterColor = new THREE.Color(0xfff0cc);
      scatterStrength = 0.48;
      bounceColor = 0xc6a882;
      bounceIntensity = 0.56;
    }

    const sunDir = sunPos.clone().normalize();

    // GLSL Gradient Sky Dome with atmospheric Mie sun/moon scattering
    const skyGeo = new THREE.SphereGeometry(260, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: topColor },
        uMid: { value: midColor },
        uBottom: { value: bottomColor },
        uSunDir: { value: sunDir },
        uScatterColor: { value: scatterColor },
        uScatterStrength: { value: scatterStrength }
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uTop;
        uniform vec3 uMid;
        uniform vec3 uBottom;
        uniform vec3 uSunDir;
        uniform vec3 uScatterColor;
        uniform float uScatterStrength;
        varying vec3 vWorldPos;
        void main() {
          vec3 dir = normalize(vWorldPos);
          float h = dir.y;
          vec3 col = mix(uBottom, uMid, smoothstep(-0.08, 0.24, h));
          col = mix(col, uTop, smoothstep(0.24, 0.85, h));
          float mu = max(dot(dir, normalize(uSunDir)), 0.0);
          float mieWide = pow(mu, 4.0) * 0.30;
          float mieTight = pow(mu, 48.0) * 0.72;
          float horizonBand = exp(-abs(h) * 8.5) * 0.14;
          col += uScatterColor * (mieWide + mieTight + horizonBand) * uScatterStrength;
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });
    this.scene.add(new THREE.Mesh(skyGeo, skyMat));

    // Procedural PMREM environment reflection map for metallic armor & sand glints
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const envScene = new THREE.Scene();
      const envSkyGeo = new THREE.SphereGeometry(20, 16, 12);
      const envSkyMat = skyMat.clone();
      envSkyMat.uniforms = {
        uTop: { value: topColor.clone() },
        uMid: { value: midColor.clone() },
        uBottom: { value: bottomColor.clone() },
        uSunDir: { value: sunDir.clone() },
        uScatterColor: { value: scatterColor.clone() },
        uScatterStrength: { value: scatterStrength }
      };
      const envSky = new THREE.Mesh(envSkyGeo, envSkyMat);
      envScene.add(envSky);

      const envGroundGeo = new THREE.PlaneGeometry(40, 40);
      envGroundGeo.rotateX(-Math.PI / 2);
      const envGroundMat = new THREE.MeshBasicMaterial({ color: bounceColor });
      const envGround = new THREE.Mesh(envGroundGeo, envGroundMat);
      envGround.position.y = -4;
      envScene.add(envGround);

      this._envRT = pmrem.fromScene(envScene, 0.04);
      this.scene.environment = this._envRT.texture;
      if ('environmentIntensity' in this.scene) {
        this.scene.environmentIntensity = time === 'night' ? 0.65 : 0.85;
      }

      envSkyGeo.dispose();
      envSkyMat.dispose();
      envGroundGeo.dispose();
      envGroundMat.dispose();
      envScene.clear();
      pmrem.dispose();
    } catch (_err) {
      // Safe fallback to hemisphere + bounce light if PMREM is unavailable
    }

    if (this.event?.id === 'coriolis') {
      fogDensity *= 1.65;
    }
    this.scene.fog = new THREE.FogExp2(fogColor, fogDensity);

    // Subtle warm desert bounce fill light from opposite horizon (no shadows)
    const bounceFill = new THREE.DirectionalLight(bounceColor, bounceIntensity);
    bounceFill.position.set(-sunDir.x * 55, 16, -sunDir.z * 55);
    this.scene.add(bounceFill);

    const configureDirShadow = (light, offsetVec) => {
      light.position.copy(offsetVec);
      light.castShadow = true;
      light.shadow.mapSize.set(2048, 2048);
      light.shadow.bias = -0.0003;
      light.shadow.normalBias = 0.045;
      light.shadow.camera.near = 10;
      light.shadow.camera.far = 220;
      light.shadow.camera.left = -46;
      light.shadow.camera.right = 46;
      light.shadow.camera.top = 46;
      light.shadow.camera.bottom = -46;
      this.scene.add(light);
      this.scene.add(light.target);
      this.sunLight = light;
      this._sunOffset = offsetVec.clone();
    };

    if (time === 'night') {
      const hemi = new THREE.HemisphereLight(0x6d8bb8, 0x2a2420, 0.85);
      this.scene.add(hemi);

      const moonLight = new THREE.DirectionalLight(0xc4d8f8, 1.35);
      configureDirShadow(moonLight, new THREE.Vector3(-52, 64, -44));

      // Stars
      const starCount = 900;
      const pos = new Float32Array(starCount * 3);
      for (let i = 0; i < starCount; i++) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.random() * Math.PI * 0.45;
        const r = 215;
        pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        pos[i * 3 + 1] = r * Math.cos(phi) + 14;
        pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      }
      const starGeo = new THREE.BufferGeometry();
      starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const starTex = this._trackTex(
        createGlowTexture('rgba(255, 255, 255, 1)', 'rgba(205, 224, 255, 0.5)', 'rgba(200, 220, 255, 0)')
      );
      this.scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({
        color: 0xeaf2ff,
        map: starTex,
        size: 1.85,
        transparent: true,
        depthWrite: false,
        sizeAttenuation: true
      })));

      // Arrakis Twin Moons (Krelln & Arvon) with cratered textures
      const moon1Tex = this._trackTex(createMoonTexture(0xdfe7f4, 0x8f9db3));
      const moon1 = new THREE.Mesh(
        new THREE.SphereGeometry(12, 28, 22),
        new THREE.MeshStandardMaterial({
          map: moon1Tex,
          emissiveMap: moon1Tex,
          emissive: 0xd0dcf0,
          emissiveIntensity: 0.72,
          roughness: 0.95,
          metalness: 0.0,
          fog: false
        })
      );
      moon1.position.set(-104, 82, -138);
      this.scene.add(moon1);

      const moon1HaloTex = this._trackTex(
        createGlowTexture('rgba(218, 232, 255, 0.62)', 'rgba(130, 170, 235, 0.2)', 'rgba(40, 70, 130, 0)')
      );
      const moon1Halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: moon1HaloTex,
          blending: THREE.AdditiveBlending,
          transparent: true,
          depthWrite: false,
          fog: false
        })
      );
      moon1Halo.position.copy(moon1.position);
      moon1Halo.scale.set(68, 68, 1);
      this.scene.add(moon1Halo);

      const moon2Tex = this._trackTex(createMoonTexture(0xe6cfb0, 0x9b8266));
      const moon2 = new THREE.Mesh(
        new THREE.SphereGeometry(5.8, 22, 18),
        new THREE.MeshStandardMaterial({
          map: moon2Tex,
          emissiveMap: moon2Tex,
          emissive: 0xdcc09b,
          emissiveIntensity: 0.68,
          roughness: 0.95,
          metalness: 0.0,
          fog: false
        })
      );
      moon2.position.set(-70, 96, -152);
      this.scene.add(moon2);

      const moon2HaloTex = this._trackTex(
        createGlowTexture('rgba(245, 224, 190, 0.56)', 'rgba(210, 168, 120, 0.18)', 'rgba(120, 80, 40, 0)')
      );
      const moon2Halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: moon2HaloTex,
          blending: THREE.AdditiveBlending,
          transparent: true,
          depthWrite: false,
          fog: false
        })
      );
      moon2Halo.position.copy(moon2.position);
      moon2Halo.scale.set(32, 32, 1);
      this.scene.add(moon2Halo);
    } else if (time === 'sunset') {
      const hemi = new THREE.HemisphereLight(0xe8b588, 0x4c3426, 0.82);
      this.scene.add(hemi);

      const sun = new THREE.DirectionalLight(0xffb56e, 2.4);
      configureDirShadow(sun, new THREE.Vector3(92, 26, -78));

      const sunDisc = new THREE.Mesh(
        new THREE.SphereGeometry(8.5, 24, 18),
        new THREE.MeshBasicMaterial({ color: 0xffe2ac, fog: false })
      );
      sunDisc.position.copy(sunPos);
      this.scene.add(sunDisc);

      const sunsetHaloTex = this._trackTex(
        createGlowTexture('rgba(255, 226, 172, 0.85)', 'rgba(240, 152, 82, 0.30)', 'rgba(180, 95, 42, 0)')
      );
      const sunsetHalo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: sunsetHaloTex,
          blending: THREE.AdditiveBlending,
          transparent: true,
          depthWrite: false,
          fog: false
        })
      );
      sunsetHalo.position.copy(sunDisc.position);
      sunsetHalo.scale.set(112, 112, 1);
      this.scene.add(sunsetHalo);
    } else {
      const hemi = new THREE.HemisphereLight(0xdfd4c0, 0x6f5942, 0.85);
      this.scene.add(hemi);

      const sun = new THREE.DirectionalLight(0xfff0d4, 2.45);
      configureDirShadow(sun, new THREE.Vector3(78, 56, 48));

      const sunDisc = new THREE.Mesh(
        new THREE.SphereGeometry(6.5, 22, 16),
        new THREE.MeshBasicMaterial({ color: 0xfff3d4, fog: false })
      );
      sunDisc.position.copy(sunPos);
      this.scene.add(sunDisc);

      const dayHaloTex = this._trackTex(
        createGlowTexture('rgba(255, 246, 220, 0.8)', 'rgba(250, 220, 155, 0.24)', 'rgba(235, 195, 125, 0)')
      );
      const dayHalo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: dayHaloTex,
          blending: THREE.AdditiveBlending,
          transparent: true,
          depthWrite: false,
          fog: false
        })
      );
      dayHalo.position.copy(sunDisc.position);
      dayHalo.scale.set(82, 82, 1);
      this.scene.add(dayHalo);
    }
  }

  _buildDustField() {
    const softTex = this._trackTex(
      createGlowTexture('rgba(255, 245, 224, 0.92)', 'rgba(235, 198, 145, 0.36)', 'rgba(200, 150, 90, 0)')
    );

    // Wind-blown drifting sand & spice motes around the player (soft circular sprites)
    const count = 420;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 140;
      pos[i * 3 + 1] = Math.random() * 14 + 0.5;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 140;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const color = this.sector.time === 'night' ? 0x9ab0d6 : this.sector.time === 'sunset' ? 0xffb278 : 0xf0d29c;
    const mat = new THREE.PointsMaterial({
      color,
      map: softTex,
      size: 0.78,
      transparent: true,
      opacity: this.sector.time === 'night' ? 0.32 : this.event?.id === 'coriolis' ? 0.72 : 0.48,
      depthWrite: false,
      blending: THREE.NormalBlending
    });
    this.dustPoints = new THREE.Points(geo, mat);
    this.scene.add(this.dustPoints);

    // Low fast-moving ground sand mist sheet for Villeneuve desert atmosphere
    const mistCount = this.event?.id === 'coriolis' ? 240 : 140;
    const mPos = new Float32Array(mistCount * 3);
    for (let i = 0; i < mistCount; i++) {
      mPos[i * 3] = (Math.random() - 0.5) * 120;
      mPos[i * 3 + 1] = Math.random() * 2.4 + 0.35;
      mPos[i * 3 + 2] = (Math.random() - 0.5) * 120;
    }
    const mGeo = new THREE.BufferGeometry();
    mGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
    const mMat = new THREE.PointsMaterial({
      color: this.sector.time === 'night' ? 0x62738f : this.sector.time === 'sunset' ? 0xdf884c : 0xe3bf8c,
      map: softTex,
      size: this.event?.id === 'coriolis' ? 6.5 : 4.2,
      transparent: true,
      opacity: this.sector.time === 'night' ? 0.14 : this.event?.id === 'coriolis' ? 0.32 : 0.18,
      depthWrite: false,
      blending: THREE.NormalBlending
    });
    this.lowMistPoints = new THREE.Points(mGeo, mMat);
    this.scene.add(this.lowMistPoints);
  }

  _buildTerrain() {
    const size = WORLD_RADIUS * 2.5;
    const segs = 176;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    // Bright subtle modulation colors (avoid double-darkening against sandTex)
    const drumTint = new THREE.Color(this.sector.time === 'night' ? 0x8f5646 : 0xc26e4e);
    const ridgeCol = new THREE.Color(this.sector.time === 'night' ? 0xdce4f2 : this.sector.time === 'sunset' ? 0xfee8d0 : 0xfff9ee);
    const valleyCol = new THREE.Color(this.sector.time === 'night' ? 0x8e929e : this.sector.time === 'sunset' ? 0xc8a488 : 0xd2bea4);
    const tmpCol = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const h = getDuneHeight(x, z);
      pos.setY(i, h);

      // Gentle ridge brightening & valley ambient occlusion
      const hNorm = clamp((h + 2.3) / 4.9, 0, 1);
      tmpCol.copy(valleyCol).lerp(ridgeCol, hNorm);

      // Numerical slope-based subtle slip-face shading
      const dhx = getDuneHeight(x + 1.0, z) - getDuneHeight(x - 1.0, z);
      const dhz = getDuneHeight(x, z + 1.0) - getDuneHeight(x, z - 1.0);
      const slope = Math.hypot(dhx, dhz);
      const slipShade = 1.0 - clamp(slope * 0.22, 0, 0.14);
      tmpCol.multiplyScalar(slipShade);

      // Subtle broad sand variation so the desert never tiles uniformly
      const macroVar = (fbm2D(x * 0.032 + 4.1, z * 0.032 - 2.7, 3) - 0.5) * 0.12;
      tmpCol.multiplyScalar(1 + macroVar);

      // Organic rust-ochre blend for Drum Sand zones baked into terrain vertices
      for (const d of this.drumZones) {
        const dist = Math.hypot(x - d.x, z - d.z);
        if (dist < d.r + 4.5) {
          const blend = clamp(1 - (dist - d.r * 0.35) / (d.r * 0.65 + 4.5), 0, 1) * 0.58;
          tmpCol.lerp(drumTint, blend);
        }
      }

      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const { map, normalMap, roughnessMap } = createSandTextures(this.sector.time, this._maxAnisotropy);
    this._trackTex(map);
    this._trackTex(normalMap);
    this._trackTex(roughnessMap);

    const mat = new THREE.MeshStandardMaterial({
      map,
      normalMap,
      normalScale: new THREE.Vector2(0.48, 0.48),
      roughnessMap,
      vertexColors: true,
      roughness: 0.95,
      metalness: 0.02
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.scene.add(mesh);

    // Continuous sculpted distant Dune Horizon & Shield Wall massif ring
    const rockTex = createRockTextures(this.sector.time, this._maxAnisotropy);
    this._trackTex(rockTex.map);
    this._trackTex(rockTex.normalMap);
    this._trackTex(rockTex.roughnessMap);

    const horizonGeo = createHorizonEscarpmentGeo(WORLD_RADIUS - 4, WORLD_RADIUS + 118, 136, 22);
    const horizonMat = new THREE.MeshStandardMaterial({
      map: rockTex.map,
      normalMap: rockTex.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: rockTex.roughnessMap,
      vertexColors: true,
      roughness: 0.96,
      metalness: 0.02,
      side: THREE.DoubleSide
    });
    const horizonMesh = new THREE.Mesh(horizonGeo, horizonMat);
    horizonMesh.receiveShadow = true;
    this.scene.add(horizonMesh);
  }

  _buildMesas() {
    const rockTex = createRockTextures(this.sector.time, this._maxAnisotropy);
    this._trackTex(rockTex.map);
    this._trackTex(rockTex.normalMap);
    this._trackTex(rockTex.roughnessMap);

    const mesaTopTex = createMesaTopTextures(this.sector.time, this._maxAnisotropy);
    this._trackTex(mesaTopTex.map);
    this._trackTex(mesaTopTex.normalMap);
    this._trackTex(mesaTopTex.roughnessMap);

    const mesaTopMat = new THREE.MeshStandardMaterial({
      map: mesaTopTex.map,
      normalMap: mesaTopTex.normalMap,
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughnessMap: mesaTopTex.roughnessMap,
      vertexColors: true,
      roughness: 0.95,
      metalness: 0.02
    });
    const mesaCliffMat = new THREE.MeshStandardMaterial({
      map: rockTex.map,
      normalMap: rockTex.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: rockTex.roughnessMap,
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.02
    });
    const boulderMat = new THREE.MeshStandardMaterial({
      map: rockTex.map,
      normalMap: rockTex.normalMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughnessMap: rockTex.roughnessMap,
      color: this.sector.time === 'night' ? 0xc2bbb4 : 0xeadac8,
      roughness: 0.94,
      metalness: 0.02
    });

    const isNearRamp = (m, wx, wz, clearance) => {
      const rdx = Math.cos(m.rampAngle);
      const rdz = Math.sin(m.rampAngle);
      const relX = wx - m.x;
      const relZ = wz - m.z;
      const along = relX * rdx + relZ * rdz;
      const perp = Math.abs(-relX * rdz + relZ * rdx);
      return along >= m.radius - 2.5 && along <= m.radius + m.rampLen + 2.5 && perp <= m.rampWidth * 0.5 + clearance;
    };

    const boulderGeos = [
      createSculptedBoulderGeo(1.3),
      createSculptedBoulderGeo(4.7),
      createSculptedBoulderGeo(9.2)
    ];
    const lanternGlowMat = new THREE.MeshStandardMaterial({
      color: 0xffd28c,
      emissive: 0xd98026,
      emissiveIntensity: 0.95,
      roughness: 0.35
    });
    const postMat = new THREE.MeshStandardMaterial({
      color: 0x3b3129,
      roughness: 0.88,
      metalness: 0.15
    });

    this.mesas.forEach((m, mIdx) => {
      // Sculpted organically eroded sandstone mesa (group 0 = smooth bedrock top, group 1 = stratified cliff)
      const mesaGeo = createSculptedMesaGeo(m.radius, m.height, m.rampAngle, mIdx * 2.7 + 1.1, 64, 22);
      const mesa = new THREE.Mesh(mesaGeo, [mesaTopMat, mesaCliffMat]);
      mesa.position.set(m.x, 0, m.z);
      mesa.castShadow = true;
      mesa.receiveShadow = true;
      this.scene.add(mesa);

      // Grounded sculpted rock ramp with smooth 9-station talus embankments (uses smooth mesaTopMat)
      const dx = Math.cos(m.rampAngle);
      const dz = Math.sin(m.rampAngle);
      const endX = m.x + dx * (m.radius + m.rampLen - 1.2);
      const endZ = m.z + dz * (m.radius + m.rampLen - 1.2);
      const endY = getDuneHeight(endX, endZ) - 0.12;

      const rampGeo = createSculptedRampGeo(m, endY, 18);
      const ramp = new THREE.Mesh(rampGeo, mesaTopMat);
      ramp.castShadow = true;
      ramp.receiveShadow = true;
      this.scene.add(ramp);

      // Natural stone cairn markers seated cleanly on outer rounded ramp shoulders
      [0.24, 0.52, 0.8].forEach((t, stepIdx) => {
        const along = m.radius - 1.2 + m.rampLen * t;
        const cx = m.x + dx * along;
        const cz = m.z + dz * along;
        const cy = m.height * (1 - t) + endY * t;
        [-1, 1].forEach((side) => {
          const ex = cx - dz * side * (m.rampWidth * 0.66);
          const ez = cz + dx * side * (m.rampWidth * 0.66);
          const cairn = new THREE.Mesh(boulderGeos[(stepIdx + mIdx) % boulderGeos.length], boulderMat);
          cairn.position.set(ex, cy - 0.02, ez);
          cairn.scale.set(0.48, 0.36, 0.46);
          cairn.rotation.y = side * 1.1 + stepIdx;
          cairn.castShadow = true;
          cairn.receiveShadow = true;
          this.scene.add(cairn);
        });
      });

      // Low weathered rock-iron path lanterns at ramp entrance
      [-1, 1].forEach((side) => {
        const px = endX - dz * side * (m.rampWidth * 0.66);
        const pz = endZ + dx * side * (m.rampWidth * 0.66);
        const py = getDuneHeight(px, pz);

        const baseStone = new THREE.Mesh(boulderGeos[(mIdx + 1) % boulderGeos.length], boulderMat);
        baseStone.position.set(px, py + 0.12, pz);
        baseStone.scale.set(0.68, 0.48, 0.65);
        baseStone.castShadow = true;
        baseStone.receiveShadow = true;
        this.scene.add(baseStone);

        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.085, 1.4, 8), postMat);
        post.position.set(px, py + 0.96, pz);
        post.castShadow = true;
        this.scene.add(post);

        const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.072, 0.22, 8), lanternGlowMat);
        lamp.position.set(px, py + 1.72, pz);
        this.scene.add(lamp);
      });

      // 3 larger angled stratified sandstone outcrop buttresses fused into non-ramp flanks
      for (let k = 0; k < 3; k++) {
        const bAng = m.rampAngle + 1.15 + k * 1.85 + (hash2D(mIdx, k * 5.1) - 0.5) * 0.35;
        if (Math.abs(angleDiff(bAng, m.rampAngle)) <= 0.72) continue;
        const br = m.radius + 0.8 + hash2D(k, mIdx + 7) * 1.2;
        const bx = m.x + Math.cos(bAng) * br;
        const bz = m.z + Math.sin(bAng) * br;
        const sx = 3.2 + hash2D(k + 2, mIdx) * 1.6;
        if (isNearRamp(m, bx, bz, sx * 0.95 + 1.2)) continue;
        const buttress = new THREE.Mesh(boulderGeos[(mIdx + k) % boulderGeos.length], boulderMat);
        const sy = m.height * (0.58 + hash2D(mIdx, k + 3) * 0.32);
        const sz = 2.6 + hash2D(k + 5, mIdx + 2) * 1.4;
        buttress.scale.set(sx, sy, sz);
        buttress.position.set(bx, getDuneHeight(bx, bz) + sy * 0.22 - 0.35, bz);
        buttress.rotation.set(
          (hash2D(k, 8) - 0.5) * 0.16,
          bAng + Math.PI * 0.5,
          (hash2D(k, 11) - 0.5) * 0.16
        );
        buttress.castShadow = true;
        buttress.receiveShadow = true;
        this.scene.add(buttress);
      }

      // 12 organic weathered boulders around mesa base (strictly cleared outside ramp corridor)
      const clusterCount = 12;
      for (let b = 0; b < clusterCount; b++) {
        const ang = m.rampAngle + 0.76 + (b / clusterCount) * (Math.PI * 1.56);
        if (Math.abs(angleDiff(ang, m.rampAngle)) <= 0.72) continue;
        const r = m.radius + 2.4 + hash2D(mIdx * 7 + b, 3.1) * 4.2;
        const bx = m.x + Math.cos(ang) * r;
        const bz = m.z + Math.sin(ang) * r;
        const sx = 0.85 + hash2D(b, mIdx + 1) * 1.65;
        if (isNearRamp(m, bx, bz, sx * 0.95 + 1.2)) continue;
        const bm = new THREE.Mesh(boulderGeos[b % boulderGeos.length], boulderMat);
        const sy = 0.52 + hash2D(b + 5, mIdx) * 1.05;
        const sz = 0.85 + hash2D(mIdx, b + 9) * 1.5;
        bm.scale.set(sx, sy, sz);
        bm.position.set(bx, getDuneHeight(bx, bz) + sy * 0.16 - 0.15, bz);
        bm.rotation.set((hash2D(b, 2) - 0.5) * 0.26, hash2D(b, 4) * Math.PI * 2, (hash2D(b, 6) - 0.5) * 0.26);
        bm.castShadow = true;
        bm.receiveShadow = true;
        this.scene.add(bm);
      }
    });

    // ~16 low weathered flat sandstone scree slabs scattered in open desert (Wadi Rum detail, non-blocking)
    let placedSlabs = 0;
    for (let attempt = 0; attempt < 90 && placedSlabs < 16; attempt++) {
      const ang = hash2D(attempt * 3.1, 7.7 + this.seed) * Math.PI * 2;
      const dist = 20 + hash2D(attempt * 1.9, 2.3 + this.seed) * 52;
      const sxPos = Math.cos(ang) * dist;
      const szPos = Math.sin(ang) * dist;
      if (this._isNearMesa(sxPos, szPos, 10.5)) continue;
      if (this.mesas.some((m) => isNearRamp(m, sxPos, szPos, 3.2))) continue;
      if (this.hasSos && Math.hypot(sxPos - (-10), szPos - 44) < 12) continue;
      if (this.drumZones.some((d) => Math.hypot(sxPos - d.x, szPos - d.z) < d.r + 3.5)) continue;

      const slab = new THREE.Mesh(boulderGeos[placedSlabs % boulderGeos.length], boulderMat);
      const sx = 1.4 + hash2D(attempt, 4.1) * 2.2;
      const sy = 0.16 + hash2D(attempt, 9.2) * 0.12;
      const sz = 1.2 + hash2D(attempt, 6.5) * 1.9;
      slab.scale.set(sx, sy, sz);
      slab.position.set(sxPos, getDuneHeight(sxPos, szPos) + sy * 0.18 - 0.06, szPos);
      slab.rotation.set(
        (hash2D(attempt, 1.4) - 0.5) * 0.12,
        hash2D(attempt, 3.8) * Math.PI * 2,
        (hash2D(attempt, 5.2) - 0.5) * 0.12
      );
      slab.castShadow = true;
      slab.receiveShadow = true;
      this.scene.add(slab);
      placedSlabs++;
    }
  }

  _isNearMesa(x, z, pad = 8) {
    for (const m of this.mesas) {
      if (Math.hypot(x - m.x, z - m.z) < m.radius + pad) return true;
    }
    return false;
  }

  _planDrumZones() {
    this.drumZones = [];
    const count = Math.min(3, this.sector.drumZones || 2);
    const fallbackSpots = [
      { x: 18, z: -28, r: 10 },
      { x: -18, z: 28, r: 11 },
      { x: 42, z: -18, r: 9.5 }
    ];
    for (let i = 0; i < count; i++) {
      let s = null;
      for (let attempt = 0; attempt < 30; attempt++) {
        const ang = this._rng() * Math.PI * 2;
        const dist = 24 + this._rng() * 34;
        const r = 9.0 + this._rng() * 2.5;
        const x = Math.cos(ang) * dist;
        const z = Math.sin(ang) * dist;
        if (this._isNearMesa(x, z, r + 4.5)) continue;
        if (this.drumZones.some((d) => Math.hypot(x - d.x, z - d.z) < d.r + r + 8)) continue;
        s = { x, z, r };
        break;
      }
      if (!s) s = fallbackSpots[i];
      this.drumZones.push(s);
    }
  }

  _buildDrumZones() {
    if (!this.drumZones.length) this._planDrumZones();
    for (const s of this.drumZones) {
      const borderGeo = createTerrainConformingRingGeo(s.x, s.z, s.r - 0.55, s.r, 48, 0.08);
      const border = new THREE.Mesh(
        borderGeo,
        new THREE.MeshBasicMaterial({
          color: 0xc85a38,
          transparent: true,
          opacity: 0.38,
          side: THREE.DoubleSide,
          depthWrite: false
        })
      );
      border.position.set(s.x, getDuneHeight(s.x, s.z), s.z);
      this.scene.add(border);
    }
  }

  _buildSpicePockets() {
    const baseAmounts = [45, 40, 55, 60, 65];
    const fallbackCoords = [
      { x: 22, z: 6, amount: 45 },
      { x: -24, z: 12, amount: 40 },
      { x: 12, z: 36, amount: 55 },
      { x: -16, z: -42, amount: 60 },
      { x: 46, z: -6, amount: 65 }
    ];
    const eventSpiceMult = this.event?.id === 'golden_blow' ? 1.35 : 1;

    const spiceTex = createSandTextures(this.sector.time, this._maxAnisotropy);
    this._trackTex(spiceTex.map);
    this._trackTex(spiceTex.normalMap);
    this._trackTex(spiceTex.roughnessMap);
    const plumeTex = this._trackTex(createVerticalPlumeTexture());

    const pileMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x6b3410,
      emissiveIntensity: 0.24,
      roughness: 0.90,
      metalness: 0.03,
      normalMap: spiceTex.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      vertexColors: true
    });

    for (let i = 0; i < baseAmounts.length; i++) {
      let c = null;
      for (let attempt = 0; attempt < 40; attempt++) {
        const ang = (i / baseAmounts.length) * Math.PI * 2 + (this._rng() - 0.5) * 0.9;
        const dist = 20 + this._rng() * 38;
        const x = Math.cos(ang) * dist;
        const z = Math.sin(ang) * dist;
        if (this._isNearMesa(x, z, 8.5)) continue;
        if (this.hasSos && Math.hypot(x - (-10), z - 44) < 13) continue;
        if (this.spiceNodes.some((n) => Math.hypot(x - n.x, z - n.z) < 15)) continue;
        c = { x, z, amount: baseAmounts[i] };
        break;
      }
      if (!c) c = fallbackCoords[i];

      const amount = Math.round(c.amount * (this.sector.spiceRichness || 1) * eventSpiceMult);
      const y = getDuneHeight(c.x, c.z);
      const group = new THREE.Group();
      group.position.set(c.x, y, c.z);

      const pileGeo = createTerrainConformingSpiceGeo(c.x, c.z, 3.15, i * 3.7 + this.seed, 32, 6);
      const pile = new THREE.Mesh(pileGeo, pileMat);
      pile.receiveShadow = true;
      group.add(pile);

      const ringGeo = createTerrainConformingRingGeo(c.x, c.z, 3.25, 3.75, 40, 0.10);
      const ring = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({
          color: 0xe6a65a,
          transparent: true,
          opacity: 0.48,
          side: THREE.DoubleSide,
          depthWrite: false
        })
      );
      group.add(ring);

      const plume = new THREE.Mesh(
        new THREE.CylinderGeometry(1.85, 1.15, 10.5, 16, 1, true),
        new THREE.MeshBasicMaterial({
          map: plumeTex,
          color: 0xf4b266,
          transparent: true,
          opacity: 0.26,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending
        })
      );
      plume.position.y = 5.0;
      group.add(plume);

      this.scene.add(group);
      this.spiceNodes.push({ x: c.x, z: c.z, radius: 4.5, amount, progress: 0, collected: false, group, ring });
    }
  }

  _buildSosHarvester() {
    const hx = -10;
    const hz = 44;
    const hy = getDuneHeight(hx, hz);
    const group = new THREE.Group();
    group.position.set(hx, hy, hz);

    const hull = new THREE.Mesh(
      new THREE.BoxGeometry(6.4, 2.8, 10.8),
      new THREE.MeshStandardMaterial({ color: 0x624a34, metalness: 0.55, roughness: 0.55 })
    );
    hull.position.y = 1.6;
    hull.castShadow = true;
    group.add(hull);

    // Side treads
    const treadMat = new THREE.MeshStandardMaterial({ color: 0x201c1a, metalness: 0.4, roughness: 0.85 });
    [-3.1, 3.1].forEach((side) => {
      const tread = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.4, 11.2), treadMat);
      tread.position.set(side, 0.7, 0);
      group.add(tread);
    });

    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(3.4, 1.6, 3.4),
      new THREE.MeshStandardMaterial({ color: 0x2b221a, metalness: 0.65, roughness: 0.38 })
    );
    cabin.position.set(0, 3.4, 2.6);
    group.add(cabin);

    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.68, 12, 12), new THREE.MeshBasicMaterial({ color: 0xff3b3b }));
    beacon.position.set(0, 4.75, 2.6);
    group.add(beacon);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(7.2, 8.0, 40),
      new THREE.MeshBasicMaterial({ color: 0xff4c4c, transparent: true, opacity: 0.86, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.32;
    group.add(ring);

    this.scene.add(group);
    this.sosNode = { x: hx, z: hz, radius: 8.5, progress: 0, rescued: false, group, beacon, ring };
  }

  _buildPlayer() {
    const group = new THREE.Group();
    const house = this.houseId || 'atreides';

    const PALETTES = {
      atreides: {
        suit: 0x3e473f,
        armor: 0x4e584d,
        trim: 0xc49c56,
        cape: 0x5c614d,
        visor: 0x4db8ff,
        visorEmissive: 0x2c9cff,
        visorIntensity: 1.5,
        secondary: 0x333732,
        pack: 0x3b423c,
        metalness: 0.34,
        trimMetalness: 0.72,
        trimRoughness: 0.34
      },
      harkonnen: {
        suit: 0x292b32,
        armor: 0x959aa2,
        trim: 0x70757d,
        cape: 0x2c2e35,
        visor: 0xff2828,
        visorEmissive: 0xff1a1a,
        visorIntensity: 2.2,
        secondary: 0x262930,
        pack: 0x343740,
        metalness: 0.48,
        trimMetalness: 0.38,
        trimRoughness: 0.48
      },
      smugglers: {
        suit: 0x846c50,
        armor: 0x634d37,
        trim: 0xc2934c,
        cape: 0xa3835c,
        visor: 0xffbe55,
        visorEmissive: 0xe0821c,
        visorIntensity: 1.5,
        secondary: 0x453424,
        pack: 0x6b5038,
        metalness: 0.16,
        trimMetalness: 0.64,
        trimRoughness: 0.44
      }
    };

    const p = PALETTES[house] || PALETTES.atreides;

    const suitTex = createStillsuitTextures(this._maxAnisotropy);
    this._trackTex(suitTex.map);
    this._trackTex(suitTex.normalMap);
    this._trackTex(suitTex.roughnessMap);

    const clothTex = createClothTextures(this._maxAnisotropy);
    this._trackTex(clothTex.map);
    this._trackTex(clothTex.normalMap);

    const suitMat = new THREE.MeshStandardMaterial({
      color: p.suit,
      map: suitTex.map,
      normalMap: suitTex.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughnessMap: suitTex.roughnessMap,
      roughness: 0.74,
      metalness: p.metalness * 0.35
    });
    const armorMat = new THREE.MeshStandardMaterial({
      color: p.armor,
      map: suitTex.map,
      normalMap: suitTex.normalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.44,
      metalness: p.metalness
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: p.trim,
      roughness: p.trimRoughness,
      metalness: p.trimMetalness
    });
    const clothMat = new THREE.MeshStandardMaterial({
      color: p.cape,
      map: clothTex.map,
      normalMap: clothTex.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughness: 0.92,
      metalness: 0.02,
      side: THREE.DoubleSide
    });
    const secMat = new THREE.MeshStandardMaterial({
      color: p.secondary,
      roughness: 0.72,
      metalness: 0.18
    });
    const packMat = new THREE.MeshStandardMaterial({
      color: p.pack,
      roughness: 0.56,
      metalness: 0.35
    });
    const visorMat = new THREE.MeshStandardMaterial({
      color: p.visor,
      emissive: p.visorEmissive,
      emissiveIntensity: p.visorIntensity,
      roughness: 0.18,
      metalness: 0.12
    });

    // --- 1. Two-segment articulated legs (hip y=0.90, boot soles grounded strictly at y=0.0) ---
    const thighGeo = new THREE.CylinderGeometry(0.102, 0.078, 0.40, 12);
    const hipCapGeo = new THREE.SphereGeometry(0.098, 12, 10);
    const kneeCapGeo = new THREE.SphereGeometry(0.080, 12, 10);
    const shinGeo = new THREE.CylinderGeometry(0.076, 0.060, 0.36, 12);
    const bootVampGeo = new THREE.CapsuleGeometry(0.056, 0.13, 6, 10);
    const bootSoleGeo = new THREE.CylinderGeometry(0.068, 0.072, 0.042, 10);
    const bootCuffGeo = new THREE.TorusGeometry(0.063, 0.014, 6, 12);
    const strapGeo = new THREE.TorusGeometry(0.068, 0.011, 6, 12);

    const buildLeg = (side) => {
      const hipPivot = new THREE.Group();
      hipPivot.position.set(side * 0.118, 0.90, 0);

      const hipCap = new THREE.Mesh(hipCapGeo, suitMat);
      hipPivot.add(hipCap);

      const thigh = new THREE.Mesh(thighGeo, suitMat);
      thigh.position.y = -0.20;
      thigh.scale.set(0.96, 1, 1.06);
      thigh.castShadow = true;
      hipPivot.add(thigh);

      // Knee articulation pivot
      const kneePivot = new THREE.Group();
      kneePivot.position.set(0, -0.41, 0);
      hipPivot.add(kneePivot);

      const kneeCap = new THREE.Mesh(kneeCapGeo, house === 'harkonnen' ? armorMat : secMat);
      kneeCap.scale.set(0.95, 1.05, 1.12);
      kneeCap.position.set(0, 0.0, 0.018);
      kneeCap.castShadow = true;
      kneePivot.add(kneeCap);

      const shin = new THREE.Mesh(shinGeo, house === 'harkonnen' ? secMat : armorMat);
      shin.position.set(0, -0.19, -0.005);
      shin.scale.set(0.96, 1, 1.08);
      shin.castShadow = true;
      kneePivot.add(shin);

      // Stillsuit heel-pump calf strap
      const strap = new THREE.Mesh(strapGeo, trimMat);
      strap.rotation.x = Math.PI / 2;
      strap.position.set(0, -0.14, 0);
      kneePivot.add(strap);

      const cuff = new THREE.Mesh(bootCuffGeo, secMat);
      cuff.rotation.x = Math.PI / 2;
      cuff.position.set(0, -0.35, 0.0);
      kneePivot.add(cuff);

      // Rounded desert boot (sole bottom at local -0.49 => world 0.90 - 0.41 - 0.49 = 0.00)
      const vamp = new THREE.Mesh(bootVampGeo, secMat);
      vamp.rotation.x = Math.PI / 2;
      vamp.scale.set(1.04, 1.0, 0.88);
      vamp.position.set(0, -0.425, 0.055);
      vamp.castShadow = true;
      kneePivot.add(vamp);

      const sole = new THREE.Mesh(bootSoleGeo, secMat);
      sole.scale.set(0.96, 1, 1.72);
      sole.position.set(0, -0.469, 0.048);
      sole.castShadow = true;
      kneePivot.add(sole);

      return { hipPivot, kneePivot };
    };

    const legLObj = buildLeg(-1);
    const legRObj = buildLeg(1);
    const legL = legLObj.hipPivot;
    const legR = legRObj.hipPivot;
    const kneeL = legLObj.kneePivot;
    const kneeR = legRObj.kneePivot;
    group.add(legL, legR);

    // --- 2. Contoured anatomical torso (LatheGeometry) ---
    const torsoGroup = new THREE.Group();
    group.add(torsoGroup);

    const torsoPts = [
      new THREE.Vector2(0.0, 0.82),
      new THREE.Vector2(0.18, 0.84),
      new THREE.Vector2(0.215, 0.93),
      new THREE.Vector2(0.185, 1.06),
      new THREE.Vector2(0.205, 1.18),
      new THREE.Vector2(house === 'harkonnen' ? 0.285 : 0.248, 1.36),
      new THREE.Vector2(house === 'harkonnen' ? 0.27 : 0.238, 1.46),
      new THREE.Vector2(0.13, 1.52),
      new THREE.Vector2(0.085, 1.56),
      new THREE.Vector2(0.0, 1.57)
    ];
    const torsoGeo = new THREE.LatheGeometry(torsoPts, 18);
    const torsoMesh = new THREE.Mesh(torsoGeo, suitMat);
    torsoMesh.scale.set(1.0, 1.0, house === 'harkonnen' ? 0.72 : 0.65);
    torsoMesh.castShadow = true;
    torsoMesh.receiveShadow = true;
    torsoGroup.add(torsoMesh);

    // Contoured stillsuit utility belt & rounded hip pouches
    const beltGeo = new THREE.TorusGeometry(0.198, 0.036, 8, 20);
    const belt = new THREE.Mesh(beltGeo, secMat);
    belt.rotation.x = Math.PI / 2;
    belt.scale.set(1.08, 0.74, 1.0);
    belt.position.set(0, 0.93, 0);
    belt.castShadow = true;
    torsoGroup.add(belt);

    const buckle = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.06, 4, 8), trimMat);
    buckle.rotation.z = Math.PI / 2;
    buckle.position.set(0, 0.93, 0.165);
    torsoGroup.add(buckle);

    const pouchGeo = new THREE.CapsuleGeometry(0.038, 0.055, 5, 8);
    [-1, 1].forEach((side) => {
      const pouch = new THREE.Mesh(pouchGeo, house === 'smugglers' ? secMat : armorMat);
      pouch.scale.set(0.95, 1.0, 1.15);
      pouch.position.set(side * 0.215, 0.92, 0.045);
      pouch.rotation.z = side * 0.12;
      pouch.castShadow = true;
      torsoGroup.add(pouch);
    });

    // Organic curved stillsuit catchtube hoses (TubeGeometry + CatmullRomCurve3)
    const chestZ = house === 'harkonnen' ? 0.215 : 0.168;
    [-1, 1].forEach((side) => {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.08, 1.48, chestZ - 0.025),
        new THREE.Vector3(side * 0.135, 1.32, chestZ + 0.015),
        new THREE.Vector3(side * 0.105, 1.14, chestZ - 0.01),
        new THREE.Vector3(side * 0.12, 0.96, 0.145)
      ]);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.014, 6, false), secMat);
      torsoGroup.add(tube);
    });

    // House-specific contoured chest armor
    if (house === 'atreides') {
      const plate = new THREE.Mesh(
        new THREE.SphereGeometry(0.215, 16, 12, -Math.PI * 0.42, Math.PI * 0.84, Math.PI * 0.22, Math.PI * 0.42),
        armorMat
      );
      plate.scale.set(1.08, 0.92, 0.85);
      plate.rotation.y = Math.PI * 0.5;
      plate.position.set(0, 1.30, 0.018);
      plate.castShadow = true;
      torsoGroup.add(plate);

      // Bronze hawk emblem chevron across sternum
      [-1, 1].forEach((side) => {
        const wingCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 1.34, 0.195),
          new THREE.Vector3(side * 0.075, 1.37, 0.185),
          new THREE.Vector3(side * 0.155, 1.40, 0.155)
        ]);
        const wing = new THREE.Mesh(new THREE.TubeGeometry(wingCurve, 8, 0.012, 6, false), trimMat);
        torsoGroup.add(wing);
      });
    } else if (house === 'harkonnen') {
      // Layered curved pale ash-grey beetle carapace chest
      const upperShell = new THREE.Mesh(
        new THREE.SphereGeometry(0.265, 18, 12, -Math.PI * 0.48, Math.PI * 0.96, Math.PI * 0.16, Math.PI * 0.44),
        armorMat
      );
      upperShell.scale.set(1.12, 0.92, 0.88);
      upperShell.rotation.y = Math.PI * 0.5;
      upperShell.position.set(0, 1.31, 0.025);
      upperShell.castShadow = true;
      torsoGroup.add(upperShell);

      const abShell = new THREE.Mesh(
        new THREE.SphereGeometry(0.21, 14, 10, -Math.PI * 0.42, Math.PI * 0.84, Math.PI * 0.25, Math.PI * 0.35),
        armorMat
      );
      abShell.scale.set(1.02, 0.72, 0.82);
      abShell.rotation.y = Math.PI * 0.5;
      abShell.position.set(0, 1.11, 0.032);
      torsoGroup.add(abShell);

      const sternum = new THREE.Mesh(new THREE.CapsuleGeometry(0.034, 0.20, 4, 8), secMat);
      sternum.position.set(0, 1.33, 0.245);
      torsoGroup.add(sternum);
    } else {
      // Smugglers diagonal desert bandolier & leather satchel
      const bandCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.22, 1.46, 0.02),
        new THREE.Vector3(-0.08, 1.30, 0.185),
        new THREE.Vector3(0.12, 1.09, 0.168),
        new THREE.Vector3(0.23, 0.99, -0.02),
        new THREE.Vector3(0.08, 1.24, -0.175),
        new THREE.Vector3(-0.22, 1.46, 0.02)
      ]);
      const band = new THREE.Mesh(new THREE.TubeGeometry(bandCurve, 22, 0.032, 8, true), secMat);
      torsoGroup.add(band);

      const satchel = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.08, 6, 10), trimMat);
      satchel.position.set(0.23, 0.96, -0.05);
      satchel.rotation.z = 0.25;
      torsoGroup.add(satchel);
    }

    // Neck & sculpted wrapped cloth collar
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.095, 0.15, 12), suitMat);
    neck.position.set(0, 1.56, 0);
    torsoGroup.add(neck);

    const collarGeo = new THREE.TorusGeometry(house === 'smugglers' ? 0.165 : 0.142, house === 'smugglers' ? 0.058 : 0.044, 10, 20);
    const colPos = collarGeo.attributes.position;
    for (let i = 0; i < colPos.count; i++) {
      const cx = colPos.getX(i);
      const cy = colPos.getY(i);
      const cz = colPos.getZ(i);
      const fold = Math.sin(Math.atan2(cy, cx) * 5.0) * 0.012;
      colPos.setXYZ(i, cx * (1 + fold * 2), cy * (1 + fold * 2), cz + fold);
    }
    collarGeo.computeVertexNormals();
    const collar = new THREE.Mesh(collarGeo, clothMat);
    collar.rotation.x = Math.PI / 2 - 0.14;
    collar.scale.set(1.08, 0.95, 1.15);
    collar.position.set(0, 1.525, 0.0);
    collar.castShadow = true;
    torsoGroup.add(collar);

    // Back gear (house-specific contoured packs & tanks)
    if (house === 'atreides') {
      const waterPack = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.22, 8, 12), packMat);
      waterPack.scale.set(1.18, 1.0, 0.65);
      waterPack.position.set(0, 1.30, -0.175);
      waterPack.castShadow = true;
      torsoGroup.add(waterPack);

      const valveBar = new THREE.Mesh(new THREE.CapsuleGeometry(0.02, 0.20, 4, 8), trimMat);
      valveBar.rotation.z = Math.PI / 2;
      valveBar.position.set(0, 1.44, -0.22);
      torsoGroup.add(valveBar);
    } else if (house === 'harkonnen') {
      const spine = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.34, 6, 10), packMat);
      spine.position.set(0, 1.31, -0.185);
      torsoGroup.add(spine);
      [-0.12, 0.12].forEach((cx) => {
        const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.30, 6, 12), armorMat);
        tank.position.set(cx, 1.29, -0.225);
        tank.castShadow = true;
        torsoGroup.add(tank);
        const cap = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.014, 6, 12), secMat);
        cap.rotation.x = Math.PI / 2;
        cap.position.set(cx, 1.40, -0.225);
        torsoGroup.add(cap);
      });
    } else {
      [-0.105, 0.105].forEach((cx) => {
        const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.24, 6, 12), secMat);
        tank.position.set(cx, 1.27, -0.185);
        tank.castShadow = true;
        torsoGroup.add(tank);
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.064, 0.012, 6, 12), trimMat);
        band.rotation.x = Math.PI / 2;
        band.position.set(cx, 1.30, -0.185);
        torsoGroup.add(band);
      });
    }

    // --- 3. Two-segment articulated arms with curved shoulder pauldrons ---
    const upperArmGeo = new THREE.CapsuleGeometry(0.060, 0.19, 6, 10);
    const elbowGeo = new THREE.SphereGeometry(0.056, 10, 8);
    const forearmGeo = new THREE.CylinderGeometry(0.054, 0.044, 0.24, 10);
    const handGeo = new THREE.CapsuleGeometry(0.040, 0.055, 5, 8);

    const buildArm = (side) => {
      const shoulderX = side * (house === 'harkonnen' ? 0.315 : 0.275);
      const shoulderPivot = new THREE.Group();
      shoulderPivot.position.set(shoulderX, 1.44, 0);

      // Curved shoulder pauldrons (no boxes)
      if (house === 'atreides') {
        const pauldron = new THREE.Mesh(
          new THREE.SphereGeometry(0.115, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
          armorMat
        );
        pauldron.scale.set(1.05, 0.85, 1.15);
        pauldron.position.set(side * 0.01, -0.005, 0);
        pauldron.rotation.z = -side * 0.42;
        pauldron.castShadow = true;
        shoulderPivot.add(pauldron);

        const trimArc = new THREE.Mesh(new THREE.TorusGeometry(0.112, 0.012, 6, 14, Math.PI), trimMat);
        trimArc.rotation.x = Math.PI / 2;
        trimArc.rotation.z = -side * 0.42;
        trimArc.position.set(side * 0.018, -0.018, 0);
        shoulderPivot.add(trimArc);
      } else if (house === 'harkonnen') {
        const pauldron = new THREE.Mesh(
          new THREE.SphereGeometry(0.165, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62),
          armorMat
        );
        pauldron.scale.set(1.15, 0.88, 1.14);
        pauldron.position.set(side * 0.025, -0.01, 0);
        pauldron.rotation.z = -side * 0.26;
        pauldron.castShadow = true;
        shoulderPivot.add(pauldron);
      } else if (side === -1) {
        const pauldron = new THREE.Mesh(
          new THREE.SphereGeometry(0.125, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
          trimMat
        );
        pauldron.scale.set(1.08, 0.86, 1.12);
        pauldron.position.set(-0.02, -0.005, 0);
        pauldron.rotation.z = 0.36;
        pauldron.castShadow = true;
        shoulderPivot.add(pauldron);
      } else {
        const wrap = new THREE.Mesh(
          new THREE.SphereGeometry(0.108, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.52),
          clothMat
        );
        wrap.position.set(0.015, 0.0, 0);
        wrap.rotation.z = -0.32;
        shoulderPivot.add(wrap);
      }

      const upper = new THREE.Mesh(upperArmGeo, suitMat);
      upper.position.set(side * 0.015, -0.145, 0);
      upper.castShadow = true;
      shoulderPivot.add(upper);

      // Elbow articulation pivot
      const elbowPivot = new THREE.Group();
      elbowPivot.position.set(side * 0.015, -0.29, 0);
      elbowPivot.rotation.x = -0.16;
      shoulderPivot.add(elbowPivot);

      const elbow = new THREE.Mesh(elbowGeo, suitMat);
      elbowPivot.add(elbow);

      const forearm = new THREE.Mesh(forearmGeo, house === 'harkonnen' ? armorMat : secMat);
      forearm.position.set(0, -0.125, 0.005);
      forearm.castShadow = true;
      elbowPivot.add(forearm);

      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.011, 6, 12), trimMat);
      cuff.rotation.x = Math.PI / 2;
      cuff.position.set(0, -0.05, 0.005);
      elbowPivot.add(cuff);

      const hand = new THREE.Mesh(handGeo, secMat);
      hand.position.set(0, -0.275, 0.012);
      hand.castShadow = true;
      elbowPivot.add(hand);

      return { shoulderPivot, elbowPivot };
    };

    const armLObj = buildArm(-1);
    const armRObj = buildArm(1);
    const armL = armLObj.shoulderPivot;
    const armR = armRObj.shoulderPivot;
    const elbowL = armLObj.elbowPivot;
    const elbowR = armRObj.elbowPivot;
    group.add(armL, armR);

    // --- 4. Sculpted Head, Hood/Helmet & Respirator Mask ---
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 1.72, 0.01);
    group.add(headGroup);

    const headCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.155, 16, 14),
      house === 'harkonnen' ? secMat : clothMat
    );
    headCore.scale.set(0.92, 1.08, 1.02);
    headCore.castShadow = true;
    headGroup.add(headCore);

    if (house === 'atreides') {
      // Sculpted draped desert hood arching smoothly over brow & sides
      const hood = new THREE.Mesh(
        new THREE.SphereGeometry(0.186, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.68),
        clothMat
      );
      hood.scale.set(0.98, 1.08, 1.12);
      hood.rotation.x = -0.34;
      hood.position.set(0, 0.015, -0.032);
      hood.castShadow = true;
      headGroup.add(hood);

      // Contoured lower-face breathing respirator
      const mask = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.06, 6, 10), secMat);
      mask.scale.set(1.15, 0.88, 0.92);
      mask.position.set(0, -0.065, 0.11);
      headGroup.add(mask);

      const noseFilter = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.04, 4, 8), trimMat);
      noseFilter.position.set(0, -0.048, 0.165);
      headGroup.add(noseFilter);

      // Curved Ibad-blue recessed visor band
      const visor = new THREE.Mesh(
        new THREE.CylinderGeometry(0.148, 0.148, 0.046, 16, 1, true, -0.68, 1.36),
        visorMat
      );
      visor.material.side = THREE.DoubleSide;
      visor.position.set(0, 0.038, 0.025);
      headGroup.add(visor);
    } else if (house === 'harkonnen') {
      // Smooth domed insectoid pale ash-grey helmet
      const helmDome = new THREE.Mesh(
        new THREE.SphereGeometry(0.186, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.66),
        armorMat
      );
      helmDome.scale.set(0.98, 1.08, 1.08);
      helmDome.position.set(0, 0.015, -0.008);
      helmDome.castShadow = true;
      headGroup.add(helmDome);

      // Swept dorsal crest
      const crestCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.12, 0.12),
        new THREE.Vector3(0, 0.215, 0.02),
        new THREE.Vector3(0, 0.16, -0.15),
        new THREE.Vector3(0, 0.02, -0.20)
      ]);
      const crest = new THREE.Mesh(new THREE.TubeGeometry(crestCurve, 12, 0.028, 8, false), secMat);
      headGroup.add(crest);

      // Sculpted jaw guard
      const jaw = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.07, 6, 10), armorMat);
      jaw.scale.set(1.16, 0.9, 0.98);
      jaw.position.set(0, -0.072, 0.105);
      jaw.castShadow = true;
      headGroup.add(jaw);

      // Vivid curved crimson-red visor slit
      const visor = new THREE.Mesh(
        new THREE.CylinderGeometry(0.168, 0.168, 0.034, 18, 1, true, -0.66, 1.32),
        visorMat
      );
      visor.material.side = THREE.DoubleSide;
      visor.position.set(0, 0.032, 0.026);
      headGroup.add(visor);
    } else {
      // Smugglers layered desert shemagh headwrap
      const wrapRing = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.056, 8, 18), clothMat);
      wrapRing.rotation.x = Math.PI / 2 + 0.12;
      wrapRing.rotation.z = -0.1;
      wrapRing.position.set(0, 0.105, -0.01);
      wrapRing.castShadow = true;
      headGroup.add(wrapRing);

      const wrapTail = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.12, 6, 10), clothMat);
      wrapTail.position.set(0, -0.06, -0.11);
      wrapTail.rotation.x = 0.25;
      headGroup.add(wrapTail);

      const mask = new THREE.Mesh(new THREE.CapsuleGeometry(0.074, 0.06, 6, 10), secMat);
      mask.scale.set(1.15, 0.85, 0.92);
      mask.position.set(0, -0.068, 0.10);
      headGroup.add(mask);

      // Dual brass-rimmed amber goggles
      [-0.062, 0.062].forEach((gx) => {
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.011, 8, 14), trimMat);
        rim.position.set(gx, 0.038, 0.148);
        headGroup.add(rim);

        const lens = new THREE.Mesh(new THREE.SphereGeometry(0.038, 12, 10), visorMat);
        lens.scale.set(1.0, 1.0, 0.55);
        lens.position.set(gx, 0.038, 0.148);
        headGroup.add(lens);
      });
    }

    // --- 5. True Vertex-Animated Flowing Desert Cloth Cape ---
    const capePivot = new THREE.Group();
    capePivot.position.set(0, 1.48, -0.10);
    group.add(capePivot);

    const capeW = house === 'harkonnen' ? 0.66 : 0.62;
    const capeH = 1.24;
    const capeGeo = new THREE.PlaneGeometry(capeW, capeH, 10, 14);
    const cPos = capeGeo.attributes.position;
    for (let i = 0; i < cPos.count; i++) {
      const lx = cPos.getX(i);
      const ly = cPos.getY(i);
      const vNorm = clamp((capeH * 0.5 - ly) / capeH, 0, 1); // 0 shoulders -> 1 hem
      const uNorm = lx / (capeW * 0.5); // -1 -> +1

      // Tailored shoulder drape tapering gently (not flaring like a stiff skirt)
      const widthScale = 0.58 + vNorm * 0.36;
      const sx = lx * widthScale;

      // Curve cloak edges softly back around shoulders and behind legs
      const wrapZ = -Math.cos(uNorm * Math.PI * 0.5) * (0.085 - vNorm * 0.02) - (0.06 + vNorm * 0.16) - (uNorm * uNorm) * 0.04;
      const hemTatter = vNorm > 0.86 ? (Math.sin(uNorm * 11.0 + 1.3) * 0.032 + Math.cos(uNorm * 7.0) * 0.022) * ((vNorm - 0.86) / 0.14) : 0;
      const sy = -vNorm * capeH + hemTatter;

      cPos.setXYZ(i, sx, sy, wrapZ);
    }
    capeGeo.computeVertexNormals();
    const capeBasePos = Float32Array.from(cPos.array);

    const capeMesh = new THREE.Mesh(capeGeo, clothMat);
    capeMesh.castShadow = true;
    capeMesh.receiveShadow = true;
    capePivot.add(capeMesh);

    this.playerParts = {
      legL,
      legR,
      kneeL,
      kneeR,
      armL,
      armR,
      elbowL,
      elbowR,
      torsoGroup,
      headGroup,
      capePivot,
      capeSegs: [],
      capeMesh,
      capeBasePos
    };
    this.playerMesh = group;
    this.scene.add(group);
  }

  _buildWorm() {
    const ringGeo = new THREE.RingGeometry(2.0, 5.8, 36);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xe6b873, transparent: true, opacity: 0.0, side: THREE.DoubleSide });
    this.worm.ringMesh = new THREE.Mesh(ringGeo, ringMat);
    this.scene.add(this.worm.ringMesh);

    // Expanding breach dust shockwave ring
    const shockGeo = new THREE.RingGeometry(1.4, 4.4, 48);
    shockGeo.rotateX(-Math.PI / 2);
    const shockMat = new THREE.MeshBasicMaterial({
      color: this.sector.time === 'night' ? 0xb8c4d8 : 0xf2c27e,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    this.worm.shockwaveMesh = new THREE.Mesh(shockGeo, shockMat);
    this.worm.shockwaveMesh.visible = false;
    this.scene.add(this.worm.shockwaveMesh);

    const wormTex = this._trackTex(createWormTexture());
    const wormGroup = new THREE.Group();
    const segMat = new THREE.MeshStandardMaterial({ map: wormTex, bumpMap: wormTex, bumpScale: 0.55, roughness: 0.86, metalness: 0.05 });
    const innerMat = new THREE.MeshBasicMaterial({ color: 0x1e0b05 });
    const toothMat = new THREE.MeshStandardMaterial({ color: 0xf4e3ca, roughness: 0.4 });

    for (let i = 0; i < 10; i++) {
      const radius = 4.1 - i * 0.2;
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 1.05, 3.4, 22), segMat);
      seg.position.y = -i * 2.55;
      seg.castShadow = true;
      wormGroup.add(seg);
      this.worm.segments.push(seg);
    }

    const mouth = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 2.1, 1.6, 20), innerMat);
    mouth.position.y = 1.15;
    wormGroup.add(mouth);

    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.24, 1.25, 6), toothMat);
      tooth.position.set(Math.cos(a) * 2.95, 1.6, Math.sin(a) * 2.95);
      tooth.rotation.x = Math.PI * 0.34;
      tooth.rotation.y = -a;
      wormGroup.add(tooth);
    }

    wormGroup.visible = false;
    this.worm.mesh = wormGroup;
    this.scene.add(wormGroup);
  }

  _buildOrnithopter() {
    if (this.sector.time === 'day') return;
    const group = new THREE.Group();
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x1c1f26, metalness: 0.78, roughness: 0.3 });

    const hull = new THREE.Mesh(new THREE.ConeGeometry(1.4, 6.8, 7), hullMat);
    hull.rotation.x = Math.PI / 2;
    group.add(hull);

    // Articulated twin beating dragonfly wings
    const wingGeo = new THREE.BoxGeometry(5.6, 0.1, 1.15);
    const wingMat = new THREE.MeshStandardMaterial({ color: 0x2c303b, metalness: 0.65, roughness: 0.35 });
    [-1, 1].forEach((side) => {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.8, 0.35, -0.3);
      const wing = new THREE.Mesh(wingGeo, wingMat);
      wing.position.x = side * 2.8;
      pivot.add(wing);
      group.add(pivot);
      this.orniWings.push({ pivot, side });
    });

    // Harkonnen red searchlight cone
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(9.8, 34, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xd92626, transparent: true, opacity: this.sector.time === 'night' ? 0.22 : 0.11, side: THREE.DoubleSide, depthWrite: false })
    );
    cone.position.y = -17;
    group.add(cone);

    const light = new THREE.PointLight(0xff2e2e, this.sector.time === 'night' ? 40 : 16, 52);
    light.position.y = -24;
    group.add(light);

    group.position.set(0, 33, 0);
    this.ornithopter = group;
    this.scene.add(group);
  }

  getGroundHeight(x, z) {
    let bestH = getDuneHeight(x, z);
    for (const m of this.mesas) {
      const dist = Math.hypot(x - m.x, z - m.z);
      if (dist <= m.radius) {
        bestH = Math.max(bestH, m.height);
        continue;
      }
      const info = this._getRampInfo(m, x, z);
      if (info) {
        const endX = m.x + info.dx * info.endAlong;
        const endZ = m.z + info.dz * info.endAlong;
        const endY = getDuneHeight(endX, endZ);
        bestH = Math.max(bestH, m.height * (1 - info.t) + endY * info.t);
      }
    }
    return bestH;
  }

  _getRampInfo(m, x, z) {
    const dx = Math.cos(m.rampAngle);
    const dz = Math.sin(m.rampAngle);
    const relX = x - m.x;
    const relZ = z - m.z;
    const along = relX * dx + relZ * dz;
    const perp = Math.abs(-relX * dz + relZ * dx);
    const startAlong = m.radius - 1.2;
    const endAlong = startAlong + m.rampLen;
    if (along >= startAlong && along <= endAlong && perp <= m.rampWidth * 0.58) {
      return { dx, dz, startAlong, endAlong, t: (along - startAlong) / m.rampLen };
    }
    return null;
  }

  _isOnMesaTop(x, z) {
    for (const m of this.mesas) {
      if (Math.hypot(x - m.x, z - m.z) <= m.radius + 0.15) return true;
    }
    return false;
  }

  _isOnRamp(x, z) {
    return this.mesas.some((m) => Boolean(this._getRampInfo(m, x, z)));
  }

  _resolveMesaCollision(nextX, nextZ, currentY) {
    let x = nextX;
    let z = nextZ;
    for (const m of this.mesas) {
      const dx = x - m.x;
      const dz = z - m.z;
      const dist = Math.hypot(dx, dz);
      const minDist = m.radius + 0.55;
      if (dist < minDist && currentY < m.height - 0.65 && !this._isOnRamp(x, z)) {
        if (dist < 0.001) {
          x = m.x + Math.cos(m.rampAngle) * minDist;
          z = m.z + Math.sin(m.rampAngle) * minDist;
        } else {
          const inv = 1 / dist;
          x = m.x + dx * inv * minDist;
          z = m.z + dz * inv * minDist;
        }
      }
    }
    return { x, z };
  }

  _isOnDrumSand(x, z) {
    return this.drumZones.some((d) => Math.hypot(x - d.x, z - d.z) <= d.r);
  }

  // Public controls
  toggleSandwalk() {
    this.player.sandwalk = !this.player.sandwalk;
    audio.playClick();
    this.onAlert(this.player.sandwalk ? 'Kum Yürüyüşü AKTİF — yavaş / sessiz' : 'Kum Yürüyüşü KAPALI — hızlı / gürültülü');
    this._emitHud();
    return this.player.sandwalk;
  }

  deployThumper() {
    if (this.player.thumpersLeft <= 0) {
      this.onAlert('Thumper (Solucan Yemi) kalmadı!');
      return false;
    }
    if (this.activeThumper) {
      this.onAlert('Zaten aktif bir Thumper çalışıyor!');
      return false;
    }
    this.player.thumpersLeft -= 1;
    const tossDist = 6.5;
    const tx = clamp(this.player.x + Math.sin(this.player.yaw) * tossDist, -WORLD_RADIUS + 6, WORLD_RADIUS - 6);
    const tz = clamp(this.player.z + Math.cos(this.player.yaw) * tossDist, -WORLD_RADIUS + 6, WORLD_RADIUS - 6);
    const ty = this.getGroundHeight(tx, tz);

    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.35, 0.5, 1.5, 10),
      new THREE.MeshStandardMaterial({ color: 0xe6b873, emissive: 0x7a4200, emissiveIntensity: 0.75 })
    );
    mesh.position.set(tx, ty + 0.75, tz);
    this.scene.add(mesh);

    this.activeThumper = { x: tx, z: tz, mesh, timeLeft: 12 * (this.mods.thumperDuration || 1), pulseTimer: 0 };
    audio.playThumper();
    this.onAlert('Thumper ileri fırlatıldı! Shai-Hulud yeme yöneliyor.');
    this._emitHud();
    return true;
  }

  _spawnFlareBeacon(x, y, z) {
    if (this.flareBeacon) {
      this.scene.remove(this.flareBeacon.group);
      this.flareBeacon.group.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) obj.material.dispose();
      });
      this.flareBeacon = null;
    }

    const group = new THREE.Group();
    group.position.set(x, y, z);

    const innerMat = new THREE.MeshBasicMaterial({
      color: 0x72f5a6,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const innerBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.52, 72, 12, 1, true),
      innerMat
    );
    innerBeam.position.y = 36;
    group.add(innerBeam);

    const outerMat = new THREE.MeshBasicMaterial({
      color: 0xe6c35c,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const outerBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 1.9, 72, 16, 1, true),
      outerMat
    );
    outerBeam.position.y = 36;
    group.add(outerBeam);

    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(0.5, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0x9bffbe })
    );
    orb.position.y = 0.4;
    group.add(orb);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.6, 2.3, 32),
      new THREE.MeshBasicMaterial({ color: 0x9ce07a, transparent: true, opacity: 0.78, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.25;
    group.add(ring);

    this.scene.add(group);
    this.flareBeacon = { group, innerMat, outerMat, ring, x, y, z };
    this._spawnCarryallShip(x, y, z);
  }

  _spawnCarryallShip(x, y, z) {
    if (this.carryallShip) {
      this.scene.remove(this.carryallShip.group);
      this.carryallShip.group.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) obj.material.dispose();
      });
      this.carryallShip = null;
    }

    const group = new THREE.Group();
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x3b352f, metalness: 0.65, roughness: 0.42 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xb89352, metalness: 0.72, roughness: 0.35 });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0x9bffbe });
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0xa6ffbd,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });

    // Wide industrial Carryall airframe
    const hull = new THREE.Mesh(new THREE.BoxGeometry(6.8, 1.8, 10.6), hullMat);
    hull.castShadow = true;
    group.add(hull);

    const spine = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.85, 11.4), trimMat);
    spine.position.y = 1.05;
    group.add(spine);

    // Quad lift wings & engine nacelles
    const wingGeo = new THREE.BoxGeometry(11.6, 0.35, 2.2);
    const engineGeo = new THREE.CylinderGeometry(0.65, 0.82, 2.4, 10);
    [-2.8, 2.8].forEach((zOff) => {
      const wing = new THREE.Mesh(wingGeo, hullMat);
      wing.position.set(0, 0.25, zOff);
      group.add(wing);

      [-4.9, 4.9].forEach((xOff) => {
        const eng = new THREE.Mesh(engineGeo, trimMat);
        eng.position.set(xOff, -0.35, zOff);
        group.add(eng);

        const thruster = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 8), glowMat);
        thruster.position.set(xOff, -1.55, zOff);
        group.add(thruster);
      });
    });

    // Landing floodlight cone
    const beam = new THREE.Mesh(new THREE.ConeGeometry(5.5, 18, 16, 1, true), coneMat);
    beam.position.y = -9.8;
    group.add(beam);

    group.position.set(x, y + 75, z);
    this.scene.add(group);
    this.carryallShip = { group, targetX: x, targetY: y + 14, targetZ: z, startY: y + 75, dustTimer: 0 };
  }

  _spawnAbilityRing(color, maxRadius = 18, duration = 1.1) {
    const geo = new THREE.RingGeometry(0.8, 1.8, 36);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(this.player.x, this.player.y + 0.38, this.player.z);
    this.scene.add(mesh);
    this.abilityRings.push({ mesh, age: 0, duration, maxRadius });
  }

  useHouseAbility() {
    if (this.disposed) return false;
    if (this.abilityCooldown > 0) {
      this.onAlert(`Yetenek hazır değil (${Math.ceil(this.abilityCooldown)} sn).`);
      return false;
    }

    const reduction = this.mods.abilityCdReduction || this.mods.abilityCooldownReduction || 0;
    if (this.houseId === 'atreides') {
      this.abilityCooldown = Math.max(8, 24 - reduction);
      this.vibration = Math.max(0, this.vibration - 40);
      this.wormFreezeTimer = 5;
      this._spawnAbilityRing(0x58e0c8, 22, 1.25);
      this.onAlert('FREMEN ÇAĞRISI! Titreşim -40, Shai-Hulud 5 sn duraklatıldı.');
    } else if (this.houseId === 'harkonnen') {
      this.abilityCooldown = Math.max(10, 28 - reduction);
      this.overdriveTimer = 6;
      this._spawnAbilityRing(0xff4238, 14, 0.9);
      this.shakeIntensity = Math.max(this.shakeIntensity || 0, 0.32);
      this.onAlert('AŞIRI YÜKLEME! 6 sn: +%45 hız, 2x toplama, 2x titreşim.');
    } else {
      this.abilityCooldown = Math.max(9, 26 - reduction);
      this.smokeTimer = 8;
      this.vibration = Math.max(0, this.vibration - 20);
      this._spawnAbilityRing(0xe6b873, 12, 0.85);
      // Spawn dense expanding desert smoke cloud puffs around player
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        this._spawnDustPuff(
          this.player.x + Math.cos(ang) * 1.4,
          this.player.y + 0.6,
          this.player.z + Math.sin(ang) * 1.4,
          2.2,
          2.2
        );
      }
      this.onAlert('KÖR EDİCİ DUMAN! 8 sn devriyeden gizlenme, titreşim -20.');
    }

    audio.playAbility?.();
    this._emitHud();
    return true;
  }

  _spawnFootprint(x, y, z, yaw) {
    if (!this.footprintGeo) {
      this.footprintGeo = new THREE.CircleGeometry(0.22, 10);
      this.footprintGeo.rotateX(-Math.PI / 2);
      this.footprintGeo.scale(0.75, 1, 1.38);
    }
    if (!this.footprintBaseMat) {
      const col = this.sector.time === 'night' ? 0x221b16 : 0x5c3c22;
      this.footprintBaseMat = new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: 0.42,
        depthWrite: false
      });
    }

    const side = this._footSide;
    this._footSide *= -1;
    const rightX = Math.cos(yaw) * 0.22 * side;
    const rightZ = -Math.sin(yaw) * 0.22 * side;

    const mat = this.footprintBaseMat.clone();
    const mesh = new THREE.Mesh(this.footprintGeo, mat);
    mesh.position.set(x + rightX, y + 0.06, z + rightZ);
    mesh.rotation.y = yaw;
    this.scene.add(mesh);

    this.footprints.push({ mesh, age: 0, maxLife: 8.0 });
    if (this.footprints.length > 28) {
      const old = this.footprints.shift();
      this.scene.remove(old.mesh);
      old.mesh.material.dispose();
    }
  }

  extractNow() {
    if (this.disposed) return;
    if (this.extracting) return;

    const aborted = this.player.spiceCollected === 0 && !this.player.harvesterRescued && this.elapsed < 6;
    if (aborted) {
      audio.playExtractSuccess();
      this.onEnd({
        dead: false,
        aborted: true,
        wormWoke: this.wormWoke,
        sectorId: this.sector.id,
        spiceCollected: this.player.spiceCollected,
        harvesterRescued: this.player.harvesterRescued
      });
      return;
    }

    this.extracting = true;
    this.extractTimer = this.flareDuration;
    this._spawnFlareBeacon(this.player.x, this.player.y, this.player.z);
    audio.playFlare?.();
    this.onAlert(`TAHLİYE İŞARETİ FIRLATILDI! Carryall ${Math.ceil(this.flareDuration)} sn içinde geliyor...`);
    this._emitHud();
  }

  setTouchMove(nx, ny) {
    this.touchMove.x = clamp(nx, -1, 1);
    this.touchMove.y = clamp(ny, -1, 1);
  }

  rotateCamera(deltaX, deltaY) {
    this.camYaw -= deltaX * 0.0065;
    this.camPitch = clamp(this.camPitch + deltaY * 0.005, 0.14, 1.18);
  }

  _spawnDebris(x, y, z) {
    if (!this.debrisGeo) this.debrisGeo = new THREE.DodecahedronGeometry(0.6, 0);
    if (!this.debrisMat) this.debrisMat = new THREE.MeshStandardMaterial({ color: 0x9c6e44, roughness: 0.95 });
    for (let i = 0; i < 22; i++) {
      const m = new THREE.Mesh(this.debrisGeo, this.debrisMat);
      m.position.set(x + (Math.random() - 0.5) * 4.5, y + 0.6, z + (Math.random() - 0.5) * 4.5);
      this.scene.add(m);
      this.debrisParticles.push({
        mesh: m,
        vx: (Math.random() - 0.5) * 16,
        vy: 10 + Math.random() * 15,
        vz: (Math.random() - 0.5) * 16,
        life: 1.5 + Math.random() * 0.9
      });
    }
  }

  _spawnDustPuff(x, y, z, scaleMult = 1.0, lifeMult = 1.0) {
    if (!this.dustPuffGeo) this.dustPuffGeo = new THREE.SphereGeometry(0.26, 7, 6);
    if (!this.dustPuffMat) {
      this.dustPuffMat = new THREE.MeshBasicMaterial({
        color: this.sector.time === 'night' ? 0x8a7d6c : 0xdfb882,
        transparent: true,
        opacity: 0.42,
        depthWrite: false
      });
    }
    const count = scaleMult > 1.2 ? 1 : this.player.sandwalk ? 1 : 2;
    for (let i = 0; i < count; i++) {
      const mat = this.dustPuffMat.clone();
      const puff = new THREE.Mesh(this.dustPuffGeo, mat);
      puff.position.set(
        x + (Math.random() - 0.5) * 0.55 * scaleMult,
        y + 0.16,
        z + (Math.random() - 0.5) * 0.55 * scaleMult
      );
      const startScale = (this.player.onDrumSand ? 1.15 : 0.72) * scaleMult;
      puff.scale.setScalar(startScale);
      this.scene.add(puff);
      this.dustPuffs.push({
        mesh: puff,
        vx: (Math.random() - 0.5) * 0.9 * scaleMult + 0.65,
        vy: (0.65 + Math.random() * 0.55) * (scaleMult > 1.2 ? 0.7 : 1),
        vz: (Math.random() - 0.5) * 0.9 * scaleMult + 0.18,
        age: 0,
        maxLife: (0.55 + Math.random() * 0.25) * lifeMult,
        startScale
      });
    }
  }

  _updatePlayer(dt) {
    let moveX = this.touchMove.x;
    let moveZ = this.touchMove.y;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveZ -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveZ += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveX += 1;

    const mag = Math.hypot(moveX, moveZ);
    if (mag > 1) { moveX /= mag; moveZ /= mag; }

    const overdriveMult = this.overdriveTimer > 0 ? 1.45 : 1;
    const baseSpeed = 11.2 * (this.mods.speedMult || 1) * overdriveMult;
    const speed = this.player.sandwalk ? baseSpeed * 0.68 : baseSpeed;

    const forwardX = -Math.sin(this.camYaw);
    const forwardZ = -Math.cos(this.camYaw);
    const rightX = Math.cos(this.camYaw);
    const rightZ = -Math.sin(this.camYaw);

    const worldDx = rightX * moveX - forwardX * moveZ;
    const worldDz = rightZ * moveX - forwardZ * moveZ;

    let nextX = clamp(this.player.x + worldDx * speed * dt, -WORLD_RADIUS + 4, WORLD_RADIUS - 4);
    let nextZ = clamp(this.player.z + worldDz * speed * dt, -WORLD_RADIUS + 4, WORLD_RADIUS - 4);

    const resolved = this._resolveMesaCollision(nextX, nextZ, this.player.y);
    this.player.x = resolved.x;
    this.player.z = resolved.z;

    const targetY = this.getGroundHeight(this.player.x, this.player.z);
    this.player.y += (targetY - this.player.y) * Math.min(1, dt * 16);

    this.player.onMesa = this._isOnMesaTop(this.player.x, this.player.z);
    this.player.onDrumSand = !this.player.onMesa && this._isOnDrumSand(this.player.x, this.player.z);

    const moving = mag > 0.12;
    const windMult = this.event?.id === 'coriolis' ? 1.85 : 1.0;

    if (moving) {
      this.player.yaw = Math.atan2(worldDx, worldDz);
      this.playerMesh.rotation.y += angleDiff(this.player.yaw, this.playerMesh.rotation.y) * Math.min(1, dt * 12);

      this.player.stridePhase += dt * (this.player.sandwalk ? 5.6 : 10.6);
      const ph = this.player.stridePhase;
      const swingAmp = this.player.sandwalk ? 0.36 : 0.50;
      const swing = Math.sin(ph) * swingAmp;

      if (this.playerParts.legL) this.playerParts.legL.rotation.x = swing;
      if (this.playerParts.legR) this.playerParts.legR.rotation.x = -swing;

      // Dynamic natural knee bend on trailing/lifted leg
      const kneeLTarget = Math.max(0, -Math.cos(ph)) * (this.player.sandwalk ? 0.34 : 0.58) + 0.08;
      const kneeRTarget = Math.max(0, Math.cos(ph)) * (this.player.sandwalk ? 0.34 : 0.58) + 0.08;
      if (this.playerParts.kneeL) this.playerParts.kneeL.rotation.x = kneeLTarget;
      if (this.playerParts.kneeR) this.playerParts.kneeR.rotation.x = kneeRTarget;

      // Arm counter-swing with natural elbow flexion
      if (this.playerParts.armL) this.playerParts.armL.rotation.x = -swing * 0.78;
      if (this.playerParts.armR) this.playerParts.armR.rotation.x = swing * 0.78;
      if (this.playerParts.elbowL) this.playerParts.elbowL.rotation.x = -0.22 - Math.max(0, swing) * 0.35;
      if (this.playerParts.elbowR) this.playerParts.elbowR.rotation.x = -0.22 - Math.max(0, -swing) * 0.35;

      // Subtle torso counter-twist, forward lean & pelvic stride bob
      if (this.playerParts.torsoGroup) {
        this.playerParts.torsoGroup.rotation.y = Math.sin(ph) * 0.085;
        this.playerParts.torsoGroup.rotation.x = this.player.sandwalk ? 0.04 : 0.095;
        this.playerParts.torsoGroup.position.y = Math.abs(Math.sin(ph)) * (this.player.sandwalk ? 0.015 : 0.032);
      }
      if (this.playerParts.headGroup) {
        this.playerParts.headGroup.rotation.y = -Math.sin(ph) * 0.05;
        this.playerParts.headGroup.rotation.x = -0.04;
      }

      this.player.stepTimer += dt;
      const interval = this.player.sandwalk ? 0.56 : 0.34;
      if (this.player.stepTimer >= interval) {
        this.player.stepTimer = 0;
        if (!this.player.onMesa) {
          audio.playStep(this.player.sandwalk, this.player.onDrumSand);
          this._spawnDustPuff(this.player.x, this.player.y, this.player.z);
          this._spawnFootprint(this.player.x, this.player.y, this.player.z, this.player.yaw);
        }
      }

      if (!this.player.onMesa) {
        let rate = 13.5 * (this.sector.threatLevel || 1);
        if (this.player.sandwalk) rate *= 0.28 * (this.mods.sandwalkFactor || 1);
        if (this.player.onDrumSand) rate *= 2.35;
        if (this.event?.id === 'coriolis') rate *= 0.7;
        if (this.overdriveTimer > 0) rate *= 2;
        this.vibration = clamp(this.vibration + rate * dt, 0, 100);
      } else {
        this.vibration = Math.max(0, this.vibration - 12 * dt);
      }
    } else {
      const relax = Math.exp(-8 * dt);
      if (this.playerParts.legL) this.playerParts.legL.rotation.x *= relax;
      if (this.playerParts.legR) this.playerParts.legR.rotation.x *= relax;
      if (this.playerParts.kneeL) this.playerParts.kneeL.rotation.x *= relax;
      if (this.playerParts.kneeR) this.playerParts.kneeR.rotation.x *= relax;
      if (this.playerParts.armL) this.playerParts.armL.rotation.x *= relax;
      if (this.playerParts.armR) this.playerParts.armR.rotation.x *= relax;
      if (this.playerParts.elbowL) this.playerParts.elbowL.rotation.x += (-0.16 - this.playerParts.elbowL.rotation.x) * (1 - relax);
      if (this.playerParts.elbowR) this.playerParts.elbowR.rotation.x += (-0.16 - this.playerParts.elbowR.rotation.x) * (1 - relax);

      // Subtle breathing & idle gaze
      if (this.playerParts.torsoGroup) {
        this.playerParts.torsoGroup.rotation.y *= relax;
        this.playerParts.torsoGroup.rotation.x *= relax;
        this.playerParts.torsoGroup.position.y = Math.sin(this.elapsed * 2.1) * 0.012;
      }
      if (this.playerParts.headGroup) {
        this.playerParts.headGroup.rotation.y = Math.sin(this.elapsed * 0.9) * 0.05;
        this.playerParts.headGroup.rotation.x = Math.sin(this.elapsed * 1.4) * 0.025;
      }
      this.vibration = Math.max(0, this.vibration - (this.player.onMesa ? 14 : 6.5) * dt);
    }

    // Per-frame flowing desert cloth cape simulation (pinned cleanly at shoulders)
    if (this.playerParts.capeMesh && this.playerParts.capeBasePos) {
      const capeGeo = this.playerParts.capeMesh.geometry;
      const pos = capeGeo.attributes.position;
      const base = this.playerParts.capeBasePos;
      const speedFactor = moving ? (this.player.sandwalk ? 0.55 : 1.0) : 0.0;
      const waveFreq = (moving ? 5.8 : 2.8) * Math.min(1.4, windMult);
      const t = this.elapsed;

      if (this.playerParts.capePivot) {
        this.playerParts.capePivot.rotation.x = 0.06 + speedFactor * 0.14;
      }

      for (let i = 0; i < pos.count; i++) {
        const bx = base[i * 3];
        const by = base[i * 3 + 1];
        const bz = base[i * 3 + 2];
        const vNorm = clamp(-by / 1.24, 0, 1);
        const w = Math.pow(vNorm, 1.5);

        const trail = (0.04 * windMult + speedFactor * 0.24) * w;
        const wave1 = Math.sin(t * waveFreq - vNorm * 4.8 + bx * 3.2) * (0.045 + 0.065 * speedFactor) * windMult;
        const wave2 = Math.cos(t * (waveFreq * 1.45) - vNorm * 7.2 - bx * 4.6) * 0.024 * windMult;
        const swayX = Math.sin(t * 2.4 - vNorm * 2.8) * (0.032 + 0.025 * speedFactor) * windMult * w;

        pos.setXYZ(i, bx + swayX, by, bz - trail + (wave1 + wave2) * w);
      }
      pos.needsUpdate = true;
      capeGeo.computeVertexNormals();
    }

    this.playerMesh.position.set(this.player.x, this.player.y, this.player.z);
  }

  _updateObjectives(dt) {
    let activeLabel = null;
    let activePct = 0;
    let repairingSos = false;
    const captureMult = (this.mods.captureMult || 1) * (this.overdriveTimer > 0 ? 2 : 1);

    for (const node of this.spiceNodes) {
      if (node.collected) continue;
      // Gently pulse opacity on terrain-conforming ring (no off-slope rotation)
      node.ring.material.opacity = 0.36 + 0.18 * (0.5 + 0.5 * Math.sin(this.elapsed * 2.6 + node.x));
      if (Math.hypot(this.player.x - node.x, this.player.z - node.z) <= node.radius) {
        node.progress = Math.min(1, node.progress + dt * 0.5 * captureMult);
        activeLabel = `BAHARAT TOPLANIYOR (+${node.amount})`;
        activePct = node.progress;
        if (node.progress >= 1) {
          node.collected = true;
          node.group.visible = false;
          this.player.spiceCollected += node.amount;
          this.spiceCombo += 1;
          audio.playSpiceChime?.(this.spiceCombo);
          audio.playExtractSuccess();
          this.onAlert(`+${node.amount} Baharat toplandı!`);
        }
      } else {
        node.progress = Math.max(0, node.progress - dt * 0.2);
      }
    }

    if (this.sosNode && !this.sosNode.rescued) {
      this.sosNode.beacon.visible = Math.floor(this.elapsed * 3) % 2 === 0;
      if (Math.hypot(this.player.x - this.sosNode.x, this.player.z - this.sosNode.z) <= this.sosNode.radius) {
        repairingSos = true;
        this.sosNode.progress = Math.min(1, this.sosNode.progress + dt * 0.35 * captureMult);
        activeLabel = 'BIÇERDÖVER ONARILIYOR (SOS)';
        activePct = this.sosNode.progress;
        this.repairPingTimer += dt;
        if (this.repairPingTimer >= 0.9) {
          this.repairPingTimer = 0;
          audio.playRepairPing?.();
        }
        if (this.sosNode.progress >= 1) {
          this.sosNode.rescued = true;
          this.player.harvesterRescued = true;
          this.sosNode.beacon.material.color.setHex(0x59c9b8);
          this.sosNode.ring.material.color.setHex(0x59c9b8);
          audio.playExtractSuccess();
          this.onAlert('SOS Biçerdöver kurtarıldı! Artık tahliye olabilirsiniz.');
        }
      }
    }
    if (!repairingSos) {
      this.repairPingTimer = 0;
    }
    this.activeProgress = activeLabel ? { label: activeLabel, pct: activePct } : null;
  }

  _updateThumper(dt) {
    if (!this.activeThumper) return;
    this.activeThumper.timeLeft -= dt;
    this.activeThumper.pulseTimer += dt;
    if (this.activeThumper.pulseTimer >= 1.2) {
      this.activeThumper.pulseTimer = 0;
      audio.playThumper();
      this.vibration = clamp(this.vibration + 14, 0, 100);
    }
    this.activeThumper.mesh.position.y =
      this.getGroundHeight(this.activeThumper.x, this.activeThumper.z) + 0.75 + Math.sin(this.elapsed * 12) * 0.12;

    if (this.activeThumper.timeLeft <= 0) {
      this.scene.remove(this.activeThumper.mesh);
      this.activeThumper.mesh.geometry.dispose();
      this.activeThumper.mesh.material.dispose();
      this.activeThumper = null;
    }
  }

  _updateWorm(dt) {
    const targetX = this.activeThumper ? this.activeThumper.x : this.player.x;
    const targetZ = this.activeThumper ? this.activeThumper.z : this.player.z;

    if (this.worm.stage === 'calm') {
      audio.setSeismicIntensity(this.vibration / 240);
      if (this.vibration >= 78 || (this.activeThumper && this.vibration >= 40)) {
        this.worm.stage = 'seismic';
        this.wormWoke = true;
        this.worm.timer = 0;
        const angle = Math.random() * Math.PI * 2;
        this.worm.x = targetX + Math.cos(angle) * 44;
        this.worm.z = targetZ + Math.sin(angle) * 44;
        this.worm.ringMesh.material.opacity = 0.85;
        audio.playAlert();
        this.onAlert('SİSMİK UYARI: Shai-Hulud yaklaşıyor! Kayalık platoya çıkın!');
      }
    } else if (this.worm.stage === 'seismic') {
      const dx = targetX - this.worm.x;
      const dz = targetZ - this.worm.z;
      const dist = Math.hypot(dx, dz);

      if (this.wormFreezeTimer > 0) {
        this.worm.ringMesh.position.set(this.worm.x, getDuneHeight(this.worm.x, this.worm.z) + 0.55, this.worm.z);
        const pulse = 1 + Math.sin(this.elapsed * 4) * 0.08;
        this.worm.ringMesh.scale.set(pulse, pulse, 1);
        audio.setSeismicIntensity(0.15);
      } else {
        this.worm.timer += dt;
        const speed = 12.5 * (this.sector.threatLevel || 1);
        if (dist > 1.2) {
          this.worm.x += (dx / dist) * speed * dt;
          this.worm.z += (dz / dist) * speed * dt;
        }
        this.worm.ringMesh.position.set(this.worm.x, getDuneHeight(this.worm.x, this.worm.z) + 0.55, this.worm.z);
        const pulse = 1 + Math.sin(this.elapsed * 14) * 0.25;
        this.worm.ringMesh.scale.set(pulse, pulse, 1);
        audio.setSeismicIntensity(clamp(1 - dist / 45, 0.25, 1));

        if (dist < 4.5 || this.worm.timer > 5.8) {
          this.worm.stage = 'breach';
          this.wormWoke = true;
          this.worm.timer = 0;
          this.worm.breachProgress = 0;
          this.worm.mesh.visible = true;
          this.worm.mesh.position.set(this.worm.x, getDuneHeight(this.worm.x, this.worm.z) - 8, this.worm.z);
          this.worm.ringMesh.material.opacity = 0;
          this.shakeIntensity = 1.0;
          audio.playWormRoar();
          this._spawnDebris(this.worm.x, getDuneHeight(this.worm.x, this.worm.z), this.worm.z);
          if (this.worm.shockwaveMesh) {
            this.worm.shockwaveMesh.position.set(this.worm.x, getDuneHeight(this.worm.x, this.worm.z) + 0.65, this.worm.z);
            this.worm.shockwaveMesh.scale.set(1, 1, 1);
            this.worm.shockwaveMesh.material.opacity = 0.88;
            this.worm.shockwaveMesh.visible = true;
            this.worm.shockwaveActive = true;
            this.worm.shockwaveTimer = 0;
          }
          this.onAlert('SHAI-HULUD YÜZEYE ÇIKTI!');
          if (this.activeThumper && Math.hypot(this.activeThumper.x - this.worm.x, this.activeThumper.z - this.worm.z) < 10) {
            this.scene.remove(this.activeThumper.mesh);
            this.activeThumper.mesh.geometry.dispose();
            this.activeThumper.mesh.material.dispose();
            this.activeThumper = null;
            this.onAlert('Shai-Hulud Thumper yemini yuttu!');
          }
        }
      }
    } else if (this.worm.stage === 'breach') {
      this.worm.timer += dt;
      this.worm.breachProgress = Math.min(1, this.worm.timer / 2.2);
      const baseY = getDuneHeight(this.worm.x, this.worm.z);
      const arc = Math.sin(this.worm.breachProgress * Math.PI);
      this.worm.mesh.position.y = baseY - 12 + arc * 23;
      this.worm.mesh.rotation.z = Math.sin(this.elapsed * 3.5) * 0.25;
      this.worm.segments.forEach((seg, idx) => {
        seg.position.x = Math.sin(this.elapsed * 6 + idx * 0.65) * 0.6;
        seg.position.z = Math.cos(this.elapsed * 5 + idx * 0.55) * 0.45;
      });
      this.shakeIntensity = Math.max(this.shakeIntensity || 0, arc * 0.7);

      if (!this.player.onMesa && this.worm.timer > 0.25 && this.worm.timer < 1.85) {
        const dx = this.player.x - this.worm.x;
        const dz = this.player.z - this.worm.z;
        const pDist = Math.hypot(dx, dz);
        if (pDist < 8.0) {
          const dmg = pDist < 4.5 ? 120 : 62 * dt;
          this.player.hp = Math.max(0, this.player.hp - dmg);
          if (pDist > 0.01) {
            this.player.x = clamp(this.player.x + (dx / pDist) * 16 * dt, -WORLD_RADIUS + 4, WORLD_RADIUS - 4);
            this.player.z = clamp(this.player.z + (dz / pDist) * 16 * dt, -WORLD_RADIUS + 4, WORLD_RADIUS - 4);
          }
          if (this.player.hp <= 0) {
            this.onEnd({ dead: true, reason: 'Shai-Hulud saldırısında yok oldunuz.' });
            return;
          }
        }
      }

      if (this.worm.timer >= 2.6) {
        this.worm.mesh.visible = false;
        this.worm.stage = 'calm';
        this.vibration = 18;
        audio.setSeismicIntensity(0);
      }
    }

    if (this.worm.shockwaveActive && this.worm.shockwaveMesh) {
      this.worm.shockwaveTimer += dt;
      const p = Math.min(1, this.worm.shockwaveTimer / 1.4);
      const easeOut = 1 - Math.pow(1 - p, 2.2);
      const s = 1 + easeOut * 10.5;
      this.worm.shockwaveMesh.scale.set(s, s, 1);
      this.worm.shockwaveMesh.material.opacity = (1 - p) * 0.88;
      if (p >= 1) {
        this.worm.shockwaveActive = false;
        this.worm.shockwaveMesh.visible = false;
        this.worm.shockwaveMesh.material.opacity = 0;
      }
    }
  }

  _updateDebris(dt) {
    for (let i = this.debrisParticles.length - 1; i >= 0; i--) {
      const p = this.debrisParticles[i];
      p.life -= dt;
      p.vy -= 24 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.rotation.x += dt * 4;
      p.mesh.rotation.y += dt * 3;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        this.debrisParticles.splice(i, 1);
      }
    }
  }

  _updateDustPuffs(dt) {
    for (let i = this.dustPuffs.length - 1; i >= 0; i--) {
      const p = this.dustPuffs[i];
      p.age += dt;
      const t = Math.min(1, p.age / p.maxLife);
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.vy *= 0.94;
      const s = p.startScale * (1 + t * 2.1);
      p.mesh.scale.setScalar(s);
      p.mesh.material.opacity = (1 - t) * 0.42;
      if (t >= 1) {
        this.scene.remove(p.mesh);
        p.mesh.material.dispose();
        this.dustPuffs.splice(i, 1);
      }
    }
  }

  _updateFootprints(dt) {
    for (let i = this.footprints.length - 1; i >= 0; i--) {
      const fp = this.footprints[i];
      fp.age += dt;
      const t = Math.min(1, fp.age / fp.maxLife);
      fp.mesh.material.opacity = (1 - t) * 0.42;
      if (t >= 1) {
        this.scene.remove(fp.mesh);
        fp.mesh.material.dispose();
        this.footprints.splice(i, 1);
      }
    }
  }

  _updateAbilityFx(dt) {
    for (let i = this.abilityRings.length - 1; i >= 0; i--) {
      const fx = this.abilityRings[i];
      fx.age += dt;
      const t = Math.min(1, fx.age / fx.duration);
      const scale = 1 + t * fx.maxRadius;
      fx.mesh.scale.set(scale, scale, 1);
      fx.mesh.material.opacity = (1 - t) * 0.85;
      if (t >= 1) {
        this.scene.remove(fx.mesh);
        fx.mesh.geometry.dispose();
        fx.mesh.material.dispose();
        this.abilityRings.splice(i, 1);
      }
    }
  }

  _updateDust(dt) {
    const windMult = this.event?.id === 'coriolis' ? 2.2 : 1;
    if (this.dustPoints) {
      const pos = this.dustPoints.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        let x = pos.getX(i) + dt * 5.2 * windMult;
        let y = pos.getY(i) + Math.sin(this.elapsed + i) * dt * 0.4;
        let z = pos.getZ(i) + dt * 1.4 * windMult;
        if (x > 70) x = -70;
        if (z > 70) z = -70;
        pos.setXYZ(i, x, y, z);
      }
      pos.needsUpdate = true;
      this.dustPoints.position.set(this.player.x * 0.35, 0, this.player.z * 0.35);
    }

    if (this.lowMistPoints) {
      const mPos = this.lowMistPoints.geometry.attributes.position;
      for (let i = 0; i < mPos.count; i++) {
        let x = mPos.getX(i) + dt * 9.5 * windMult;
        let z = mPos.getZ(i) + dt * 2.6 * windMult;
        if (x > 60) x = -60;
        if (z > 60) z = -60;
        mPos.setX(i, x);
        mPos.setZ(i, z);
      }
      mPos.needsUpdate = true;
      this.lowMistPoints.position.set(this.player.x * 0.5, this.player.y * 0.3, this.player.z * 0.5);
    }
  }

  _updateOrnithopter(dt) {
    this.spotCaught = false;
    if (!this.ornithopter) return;
    const patrolMult = this.event?.id === 'sardaukar' ? 1.45 : 1;
    this.spotAngle += dt * 0.38 * patrolMult;
    const ox = Math.cos(this.spotAngle) * 34;
    const oz = Math.sin(this.spotAngle * 0.85) * 30;
    this.ornithopter.position.set(ox, 33 + Math.sin(this.elapsed * 1.4) * 1.8, oz);
    this.ornithopter.rotation.y = -this.spotAngle;

    // Wing beating animation
    const flap = Math.sin(this.elapsed * 26) * 0.28;
    this.orniWings.forEach(({ pivot, side }) => {
      pivot.rotation.z = flap * side;
    });

    if (this.sector.time === 'night' && !this.player.onMesa && this.smokeTimer <= 0) {
      if (Math.hypot(this.player.x - ox, this.player.z - oz) < 10.5) {
        this.spotCaught = true;
        const spotVibMult = this.event?.id === 'sardaukar' ? 1.35 : 1;
        this.vibration = clamp(this.vibration + 22 * spotVibMult * dt, 0, 100);
        this.shakeIntensity = Math.max(this.shakeIntensity || 0, 0.16);
        if (!this._spotWarnCooldown || this.elapsed > this._spotWarnCooldown) {
          this._spotWarnCooldown = this.elapsed + 3.2;
          audio.playAlert();
          this.onAlert('HARKONNEN DEVRİYESİ! Kırmızı spot ışığından çıkın!');
        }
      }
    }
  }

  _updateCamera(dt = 0.016) {
    this.shakeIntensity = Math.max(0, (this.shakeIntensity || 0) - dt * 1.4);

    // Distance-scaled subtle tremor during seismic worm approach
    let seismicShake = 0;
    if (this.worm.stage === 'seismic') {
      const wDist = Math.hypot(this.player.x - this.worm.x, this.player.z - this.worm.z);
      seismicShake = clamp(1 - wDist / 52, 0.1, 1) * 0.26;
    }
    const shake = (this.shakeIntensity + seismicShake) * 0.55;
    const sx = (Math.random() - 0.5) * shake;
    const sy = (Math.random() - 0.5) * shake;

    const targetFov = this.worm.stage === 'breach' ? 65 : this.overdriveTimer > 0 ? 63 : 58;
    if (Math.abs(this.camera.fov - targetFov) > 0.1) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 8);
      this.camera.updateProjectionMatrix();
    }

    const offX = Math.sin(this.camYaw) * Math.cos(this.camPitch) * this.camDist;
    const offY = Math.sin(this.camPitch) * this.camDist;
    const offZ = Math.cos(this.camYaw) * Math.cos(this.camPitch) * this.camDist;

    // Subtle natural walking stride bob
    const isMoving =
      this.keys.has('KeyW') || this.keys.has('KeyS') || this.keys.has('KeyA') || this.keys.has('KeyD') ||
      this.keys.has('ArrowUp') || this.keys.has('ArrowDown') || this.keys.has('ArrowLeft') || this.keys.has('ArrowRight') ||
      Math.hypot(this.touchMove.x, this.touchMove.y) > 0.12;
    const strideBob = isMoving ? Math.sin(this.player.stridePhase * 2) * (this.player.sandwalk ? 0.045 : 0.085) : 0;

    const goalX = this.player.x + offX;
    const goalZ = this.player.z + offZ;
    const minCamY = this.getGroundHeight(goalX, goalZ) + 1.8;
    const goalY = Math.max(minCamY, this.player.y + 2.2 + offY + strideBob);

    const tgtX = this.player.x;
    const tgtY = this.player.y + 1.65 + strideBob * 0.4;
    const tgtZ = this.player.z;

    if (!this._camPosSmooth) {
      this._camPosSmooth = new THREE.Vector3(goalX, goalY, goalZ);
      this._camTargetSmooth = new THREE.Vector3(tgtX, tgtY, tgtZ);
    } else {
      const smooth = 1 - Math.exp(-12 * dt);
      this._camPosSmooth.x += (goalX - this._camPosSmooth.x) * smooth;
      this._camPosSmooth.y += (goalY - this._camPosSmooth.y) * smooth;
      this._camPosSmooth.z += (goalZ - this._camPosSmooth.z) * smooth;
      this._camTargetSmooth.x += (tgtX - this._camTargetSmooth.x) * smooth;
      this._camTargetSmooth.y += (tgtY - this._camTargetSmooth.y) * smooth;
      this._camTargetSmooth.z += (tgtZ - this._camTargetSmooth.z) * smooth;
    }

    this.camera.position.set(this._camPosSmooth.x + sx, this._camPosSmooth.y + sy, this._camPosSmooth.z);
    this.camera.lookAt(this._camTargetSmooth.x + sx * 0.35, this._camTargetSmooth.y, this._camTargetSmooth.z);

    if (this.sunLight && this._sunOffset) {
      this.sunLight.target.position.set(this.player.x, this.player.y, this.player.z);
      this.sunLight.position.set(
        this.player.x + this._sunOffset.x,
        this.player.y + this._sunOffset.y,
        this.player.z + this._sunOffset.z
      );
      this.sunLight.target.updateMatrixWorld();
    }
  }

  _updateTimers(dt) {
    if (this.abilityCooldown > 0) this.abilityCooldown = Math.max(0, this.abilityCooldown - dt);
    if (this.wormFreezeTimer > 0) this.wormFreezeTimer = Math.max(0, this.wormFreezeTimer - dt);
    if (this.overdriveTimer > 0) this.overdriveTimer = Math.max(0, this.overdriveTimer - dt);
    if (this.smokeTimer > 0) this.smokeTimer = Math.max(0, this.smokeTimer - dt);
  }

  _updateExtraction(dt) {
    if (!this.extracting) return;
    this.extractTimer = Math.max(0, this.extractTimer - dt);
    this.vibration = clamp(this.vibration + 8 * dt, 0, 100);

    if (this.flareBeacon) {
      const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 9);
      this.flareBeacon.innerMat.opacity = 0.42 + pulse * 0.28;
      this.flareBeacon.outerMat.opacity = 0.16 + pulse * 0.18;
      const ringScale = 1 + pulse * 0.35;
      this.flareBeacon.ring.scale.set(ringScale, ringScale, 1);
    }

    if (this.carryallShip) {
      const prog = 1 - clamp(this.extractTimer / Math.max(0.1, this.flareDuration), 0, 1);
      const easeOut = 1 - Math.pow(1 - prog, 2.2);
      const curY = this.carryallShip.startY + (this.carryallShip.targetY - this.carryallShip.startY) * easeOut;
      const swayX = Math.sin(this.elapsed * 2.2) * (1 - prog) * 3.5;
      this.carryallShip.group.position.set(
        this.carryallShip.targetX + swayX,
        curY + Math.sin(this.elapsed * 3.4) * 0.4,
        this.carryallShip.targetZ
      );
      this.carryallShip.group.rotation.z = Math.sin(this.elapsed * 2.2) * 0.06;

      // Rotor downwash dust puffs when Carryall approaches ground
      this.carryallShip.dustTimer += dt;
      if (prog > 0.35 && this.carryallShip.dustTimer >= 0.16) {
        this.carryallShip.dustTimer = 0;
        const ang = Math.random() * Math.PI * 2;
        const r = 1.5 + Math.random() * 3.2;
        this._spawnDustPuff(
          this.carryallShip.targetX + Math.cos(ang) * r,
          this.flareBeacon ? this.flareBeacon.y + 0.2 : this.player.y + 0.2,
          this.carryallShip.targetZ + Math.sin(ang) * r,
          1.9,
          1.4
        );
      }
    }

    if (this.extractTimer <= 0) {
      this.extracting = false;
      audio.playExtractSuccess();
      this.onEnd({
        dead: false,
        aborted: false,
        wormWoke: this.wormWoke,
        sectorId: this.sector.id,
        spiceCollected: this.player.spiceCollected,
        harvesterRescued: this.player.harvesterRescued
      });
    }
  }

  _emitHud() {
    const surface = this.player.onMesa ? 'PLATO (GÜVENLİ)' : this.player.onDrumSand ? 'DAVUL KUMU!' : 'KUM';
    const wormLabel = this.worm.stage === 'breach' ? 'YÜZEYDE!' : this.worm.stage === 'seismic' ? 'SİSMİK!' : this.vibration > 50 ? 'TEHLİKE' : 'SAKİN';

    const markers = [];
    for (const node of this.spiceNodes) {
      if (!node.collected) markers.push({ type: 'spice', x: node.x, z: node.z });
    }
    if (this.sosNode && !this.sosNode.rescued) {
      markers.push({ type: 'sos', x: this.sosNode.x, z: this.sosNode.z });
    }
    for (const m of this.mesas) {
      markers.push({ type: 'mesa', x: m.x, z: m.z });
    }
    if (this.activeThumper) {
      markers.push({ type: 'thumper', x: this.activeThumper.x, z: this.activeThumper.z });
    }
    if (this.worm.stage !== 'calm') {
      markers.push({ type: 'worm', x: this.worm.x, z: this.worm.z });
    }

    this.onHudUpdate({
      spice: this.player.spiceCollected,
      hp: Math.round(this.player.hp),
      maxHp: this.maxHp,
      elapsed: this.elapsed,
      surface,
      vibration: Math.round(this.vibration),
      wormLabel,
      wormStage: this.worm.stage,
      spotCaught: this.spotCaught,
      sandwalk: this.player.sandwalk,
      thumpersLeft: this.player.thumpersLeft,
      progress: this.activeProgress || null,
      harvesterRescued: this.player.harvesterRescued,
      extractTimeLeft: this.extracting ? Math.max(0, this.extractTimer) : null,
      abilityCooldown: Math.max(0, Number(this.abilityCooldown.toFixed(1))),
      abilityActive: this.wormFreezeTimer > 0 || this.overdriveTimer > 0 || this.smokeTimer > 0,
      compass: {
        camYaw: this.camYaw,
        playerX: this.player.x,
        playerZ: this.player.z,
        markers
      }
    });
  }

  _animate() {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(() => this._animate());

    const dt = Math.min(0.05, this.clock.getDelta());
    this.elapsed += dt;

    this._updateTimers(dt);
    this._updatePlayer(dt);
    this._updateObjectives(dt);
    this._updateThumper(dt);
    this._updateExtraction(dt);
    if (this.disposed) return;
    this._updateWorm(dt);
    if (this.disposed) return;
    this._updateDebris(dt);
    this._updateDustPuffs(dt);
    this._updateFootprints(dt);
    this._updateAbilityFx(dt);
    this._updateDust(dt);
    this._updateOrnithopter(dt);
    this._updateCamera(dt);

    this.renderer.render(this.scene, this.camera);

    if (Math.floor(this.elapsed * 12) !== Math.floor((this.elapsed - dt) * 12)) {
      this._emitHud();
    }
  }

  _handleResize() {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  _handleKeyDown(e) {
    this.keys.add(e.code);
    if (e.repeat) return;
    if (e.code === 'KeyQ') this.toggleSandwalk();
    if (e.code === 'KeyE') this.deployThumper();
    if (e.code === 'KeyF') this.extractNow();
    if (e.code === 'KeyG') this.useHouseAbility();
  }

  _handleKeyUp(e) {
    this.keys.delete(e.code);
  }

  _handleMouseDown(e) {
    if (e.button !== 0) return;
    this.isMouseDragging = true;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
  }

  _handleMouseMove(e) {
    if (!this.isMouseDragging) return;
    const dx = e.clientX - this.lastMouseX;
    const dy = e.clientY - this.lastMouseY;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
    this.rotateCamera(dx, dy);
  }

  _handleMouseUp() {
    this.isMouseDragging = false;
  }

  _handleWheel(e) {
    this.camDist = clamp(this.camDist + e.deltaY * 0.015, 8.5, 28);
  }

  _handleBlur() {
    this.keys.clear();
    this.isMouseDragging = false;
  }

  _attachListeners() {
    window.addEventListener('resize', this._onResize);
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    this.renderer.domElement.addEventListener('mousedown', this._onMouseDown);
    this.renderer.domElement.addEventListener('wheel', this._onWheel, { passive: true });
    window.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('mouseup', this._onMouseUp);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    audio.setSeismicIntensity(0);

    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    if (this.renderer?.domElement) {
      this.renderer.domElement.removeEventListener('mousedown', this._onMouseDown);
      this.renderer.domElement.removeEventListener('wheel', this._onWheel);
    }
    window.removeEventListener('mousemove', this._onMouseMove);
    window.removeEventListener('mouseup', this._onMouseUp);

    this.scene.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
      if (obj.shadow?.map) obj.shadow.map.dispose();
    });
    this._textures.forEach((t) => t.dispose());
    this._textures = [];

    if (this._envRT) {
      this._envRT.dispose();
      this._envRT = null;
      this.scene.environment = null;
    }

    if (this.debrisGeo) { this.debrisGeo.dispose(); this.debrisGeo = null; }
    if (this.debrisMat) { this.debrisMat.dispose(); this.debrisMat = null; }
    if (this.dustPuffGeo) { this.dustPuffGeo.dispose(); this.dustPuffGeo = null; }
    if (this.dustPuffMat) { this.dustPuffMat.dispose(); this.dustPuffMat = null; }
    if (this.footprintGeo) { this.footprintGeo.dispose(); this.footprintGeo = null; }
    if (this.footprintBaseMat) { this.footprintBaseMat.dispose(); this.footprintBaseMat = null; }
    this.flareBeacon = null;
    this.carryallShip = null;
    this.abilityRings = [];
    this.footprints = [];
    this.dustPuffs = [];
    this.debrisParticles = [];
    this.lowMistPoints = null;

    this.scene.clear();
    this.renderer.dispose();
    this.renderer.forceContextLoss?.();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
