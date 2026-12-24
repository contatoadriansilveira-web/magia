// Fabricas de objetos 3D autorais e sistema de particulas para Corrida do Valdirzinho 2.0
// Geometrias com chanfro e volume, texturas canvas 512 com normal map gerado da altura,
// materiais PBR compartilhados e shaders lineares com neblina exp2.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clima } from './zonas.js';

// ============================================================================
// Temporarios pre-alocados (evita alocacao em laços de atualizacao)
// ============================================================================
const _corTmp = new THREE.Color();
const _corTmp2 = new THREE.Color();
const _vTmp1 = new THREE.Vector3();
const _vTmp2 = new THREE.Vector3();
const _eixoY = new THREE.Vector3(0, 1, 0);
const _quatTmp = new THREE.Quaternion();
const _matTmp = new THREE.Matrix4();

// ============================================================================
// Ruido deterministico e utilitarios de textura 512x512 + normal map
// ============================================================================
function hash2(ix, iy, seed = 0) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function ruidoPeriodico(x, y, px, py, seed = 0) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const ax = ((x0 % px) + px) % px;
  const bx = (ax + 1) % px;
  const ay = ((y0 % py) + py) % py;
  const by = (ay + 1) % py;

  const v00 = hash2(ax, ay, seed);
  const v10 = hash2(bx, ay, seed);
  const v01 = hash2(ax, by, seed);
  const v11 = hash2(bx, by, seed);

  const a = v00 + (v10 - v00) * ux;
  const b = v01 + (v11 - v01) * ux;
  return a + (b - a) * uy;
}

function fbmPeriodico(u, v, freqX, freqY, oitavas = 4, seed = 0) {
  let soma = 0;
  let amp = 0.5;
  let norm = 0;
  let fx = freqX;
  let fy = freqY;
  for (let i = 0; i < oitavas; i++) {
    soma += ruidoPeriodico(u * fx, v * fy, fx, fy, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    fx *= 2;
    fy *= 2;
  }
  return soma / norm;
}

function criarCanvas(tam = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = tam;
  canvas.height = tam;
  return canvas;
}

function configurarTexturaCor(canvas, repetir = true) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repetir) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// Gera DataTexture de normal map em espaco linear a partir de um mapa de altura Float32
function normalMapDeAltura(altura, tam, forca = 2.6, repetir = true) {
  const dados = new Uint8Array(tam * tam * 4);
  const mask = tam - 1;
  const potencia2 = (tam & mask) === 0;

  const amostrar = (x, y) => {
    const wx = potencia2 ? (x & mask) : Math.max(0, Math.min(tam - 1, x));
    const wy = potencia2 ? (y & mask) : Math.max(0, Math.min(tam - 1, y));
    return altura[wy * tam + wx];
  };

  for (let y = 0; y < tam; y++) {
    for (let x = 0; x < tam; x++) {
      // Filtro Sobel suave para derivadas sem serrilhado
      const tl = amostrar(x - 1, y - 1);
      const t = amostrar(x, y - 1);
      const tr = amostrar(x + 1, y - 1);
      const l = amostrar(x - 1, y);
      const r = amostrar(x + 1, y);
      const bl = amostrar(x - 1, y + 1);
      const b = amostrar(x, y + 1);
      const br = amostrar(x + 1, y + 1);

      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -dx * forca;
      let ny = dy * forca;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * tam + x) * 4;
      dados[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      dados[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      dados[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      dados[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(dados, tam, tam, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.flipY = true;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  if (repetir) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// Gera roughness map em espaco linear a partir de Float32 [0..1]
function mapaLinearDeEscalar(valores, tam, repetir = true) {
  const dados = new Uint8Array(tam * tam * 4);
  for (let i = 0; i < tam * tam; i++) {
    const v = Math.max(0, Math.min(255, Math.round(valores[i] * 255)));
    const idx = i * 4;
    dados[idx] = v;
    dados[idx + 1] = v;
    dados[idx + 2] = v;
    dados[idx + 3] = 255;
  }
  const tex = new THREE.DataTexture(dados, tam, tam, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.flipY = true;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  if (repetir) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// Utilitarios de geometria e mesclagem segura
// ============================================================================
function prepararGeo(geo, corHex = null) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  const count = g.attributes.position.count;
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  // Remove atributos extras para compatibilidade estrita no mergeGeometries
  for (const nome of Object.keys(g.attributes)) {
    if (nome !== 'position' && nome !== 'normal' && nome !== 'uv' && nome !== 'color') {
      g.deleteAttribute(nome);
    }
  }
  if (corHex !== null) {
    _corTmp.setHex(corHex);
    const cores = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      cores[i * 3] = _corTmp.r;
      cores[i * 3 + 1] = _corTmp.g;
      cores[i * 3 + 2] = _corTmp.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cores, 3));
  } else if (g.attributes.color) {
    g.deleteAttribute('color');
  }
  return g;
}

function mesclarPartes(lista) {
  const unida = mergeGeometries(lista, false);
  for (let i = 0; i < lista.length; i++) lista[i].dispose();
  if (!unida) {
    throw new Error('pecas.js: falha ao mesclar geometrias');
  }
  unida.computeBoundingSphere();
  unida.computeBoundingBox();
  return unida;
}

// Cria prisma/caixa chanfrada com origem no centro
function caixaChanfrada(lx, ly, lz, chanfro = 0.02, segs = 1) {
  const c = Math.min(chanfro, lx * 0.25, ly * 0.25, lz * 0.25);
  const w = lx - c * 2;
  const h = ly - c * 2;
  const s = new THREE.Shape();
  const hw = w * 0.5;
  const hh = h * 0.5;
  s.moveTo(-hw, -hh);
  s.lineTo(hw, -hh);
  s.lineTo(hw, hh);
  s.lineTo(-hw, hh);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: Math.max(0.002, lz - c * 2),
    bevelEnabled: true,
    bevelThickness: c,
    bevelSize: c,
    bevelSegments: segs,
    curveSegments: 2,
  });
  geo.center();
  return geo;
}

// ============================================================================
// Conjunto de texturas procedurais 512x512 em cache
// ============================================================================
const _texCache = {};

function obterTexturasMadeira() {
  if (_texCache.madeira) return _texCache.madeira;
  const tam = 512;
  const canvas = criarCanvas(tam);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(tam, tam);
  const altura = new Float32Array(tam * tam);
  const rugos = new Float32Array(tam * tam);

  for (let y = 0; y < tam; y++) {
    const v = y / tam;
    const tabua = Math.floor(v * 4);
    const localV = (v * 4) - tabua;
    const fenda = Math.min(localV, 1 - localV);
    const sulcoTabua = fenda < 0.045 ? (fenda / 0.045) : 1.0;
    const tomTabua = 0.92 + hash2(tabua, 7, 11) * 0.16;

    for (let x = 0; x < tam; x++) {
      const u = x / tam;
      const distorcao = fbmPeriodico(u, v, 4, 8, 3, 21 + tabua * 5) * 0.25;
      const veio = Math.sin((v * 26 + distorcao * 14 + tabua * 1.7) * Math.PI * 2) * 0.5 + 0.5;
      const fibra = fbmPeriodico(u, v, 32, 6, 3, 43);
      const grao = veio * 0.55 + fibra * 0.45;

      const h = (0.35 + grao * 0.55) * (0.18 + 0.82 * sulcoTabua);
      altura[y * tam + x] = h;
      rugos[y * tam + x] = 0.62 + (1 - grao) * 0.24 + (1 - sulcoTabua) * 0.14;

      const brilho = (0.76 + grao * 0.34) * tomTabua * (0.42 + 0.58 * sulcoTabua);
      const idx = (y * tam + x) * 4;
      img.data[idx] = Math.min(255, Math.round(196 * brilho));
      img.data[idx + 1] = Math.min(255, Math.round(122 * brilho));
      img.data[idx + 2] = Math.min(255, Math.round(58 * brilho));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  _texCache.madeira = {
    map: configurarTexturaCor(canvas, true),
    normalMap: normalMapDeAltura(altura, tam, 2.8, true),
    roughnessMap: mapaLinearDeEscalar(rugos, tam, true),
  };
  return _texCache.madeira;
}

function obterTexturasMetal() {
  if (_texCache.metal) return _texCache.metal;
  const tam = 512;
  const canvas = criarCanvas(tam);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(tam, tam);
  const altura = new Float32Array(tam * tam);
  const rugos = new Float32Array(tam * tam);

  for (let y = 0; y < tam; y++) {
    const v = y / tam;
    for (let x = 0; x < tam; x++) {
      const u = x / tam;
      const risco = fbmPeriodico(u, v, 8, 64, 3, 71);
      const desgaste = fbmPeriodico(u, v, 8, 8, 4, 83);
      const h = 0.5 + (risco - 0.5) * 0.35 + (desgaste - 0.5) * 0.25;
      altura[y * tam + x] = h;
      rugos[y * tam + x] = 0.26 + (1 - risco) * 0.22 + desgaste * 0.14;

      const tom = 0.84 + risco * 0.14 + (desgaste - 0.5) * 0.1;
      const c = Math.min(255, Math.max(0, Math.round(230 * tom)));
      const idx = (y * tam + x) * 4;
      img.data[idx] = c;
      img.data[idx + 1] = c;
      img.data[idx + 2] = Math.min(255, Math.round(c * 1.03));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  _texCache.metal = {
    map: configurarTexturaCor(canvas, true),
    normalMap: normalMapDeAltura(altura, tam, 1.4, true),
    roughnessMap: mapaLinearDeEscalar(rugos, tam, true),
  };
  return _texCache.metal;
}

function obterTexturasPapelBombom() {
  if (_texCache.papelBombom) return _texCache.papelBombom;
  const tam = 512;
  const canvas = criarCanvas(tam);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(tam, tam);
  const altura = new Float32Array(tam * tam);

  for (let y = 0; y < tam; y++) {
    const v = y / tam;
    for (let x = 0; x < tam; x++) {
      const u = x / tam;
      const prega = Math.sin((u * 12 + fbmPeriodico(u, v, 6, 6, 3, 97) * 1.8) * Math.PI * 2) * 0.5 + 0.5;
      const micro = fbmPeriodico(u, v, 24, 24, 3, 109);
      const h = 0.4 + prega * 0.4 + micro * 0.2;
      altura[y * tam + x] = h;

      const brilho = 0.85 + prega * 0.16 + (micro - 0.5) * 0.08;
      const idx = (y * tam + x) * 4;
      img.data[idx] = Math.min(255, Math.round(255 * brilho));
      img.data[idx + 1] = Math.min(255, Math.round(212 * brilho));
      img.data[idx + 2] = Math.min(255, Math.round(72 * brilho));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  _texCache.papelBombom = {
    map: configurarTexturaCor(canvas, true),
    normalMap: normalMapDeAltura(altura, tam, 2.2, true),
  };
  return _texCache.papelBombom;
}

// Textura 512x512 para quadradinho de chocolate com letra "F" em baixo relevo
function obterTexturasTableteChocolate() {
  if (_texCache.tableteChoc) return _texCache.tableteChoc;
  const tam = 512;

  // Desenha altura do tablete em um canvas auxiliar (branco = alto, escuro = baixo relevo)
  const hCanvas = criarCanvas(tam);
  const hCtx = hCanvas.getContext('2d');
  hCtx.fillStyle = '#c8c8c8';
  hCtx.fillRect(0, 0, tam, tam);

  // Moldura chanfrada interna do tablete
  hCtx.strokeStyle = '#686868';
  hCtx.lineWidth = 26;
  hCtx.lineJoin = 'round';
  hCtx.strokeRect(42, 42, tam - 84, tam - 84);

  hCtx.strokeStyle = '#ececec';
  hCtx.lineWidth = 10;
  hCtx.strokeRect(58, 58, tam - 116, tam - 116);

  // Letra "F" estilizada em baixo relevo (suavizada com sombra para borda inclinada no normal map)
  hCtx.save();
  hCtx.filter = 'blur(4px)';
  hCtx.fillStyle = '#2a2a2a';
  // Haste vertical e bracos do "F" com leve curvatura elegante
  hCtx.beginPath();
  hCtx.roundRect(156, 118, 52, 276, 12);
  hCtx.roundRect(156, 118, 200, 52, 12);
  hCtx.roundRect(156, 228, 152, 46, 12);
  hCtx.fill();
  hCtx.restore();

  // Miolo mais fundo da letra "F"
  hCtx.fillStyle = '#181818';
  hCtx.beginPath();
  hCtx.roundRect(166, 128, 32, 256, 8);
  hCtx.roundRect(166, 128, 180, 32, 8);
  hCtx.roundRect(166, 238, 132, 26, 8);
  hCtx.fill();

  const hDados = hCtx.getImageData(0, 0, tam, tam).data;
  const altura = new Float32Array(tam * tam);

  const canvas = criarCanvas(tam);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(tam, tam);

  for (let y = 0; y < tam; y++) {
    const v = y / tam;
    for (let x = 0; x < tam; x++) {
      const u = x / tam;
      const idx = (y * tam + x) * 4;
      const hBase = hDados[idx] / 255;
      const micro = fbmPeriodico(u, v, 16, 16, 3, 131);
      const h = Math.max(0, Math.min(1, hBase * 0.9 + micro * 0.1));
      altura[y * tam + x] = h;

      // Oclusao ambiente natural dentro do baixo relevo
      const ao = 0.66 + hBase * 0.34;
      const vMicro = 0.94 + micro * 0.12;
      img.data[idx] = Math.min(255, Math.round(108 * ao * vMicro));
      img.data[idx + 1] = Math.min(255, Math.round(52 * ao * vMicro));
      img.data[idx + 2] = Math.min(255, Math.round(24 * ao * vMicro));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  _texCache.tableteChoc = {
    map: configurarTexturaCor(canvas, false),
    normalMap: normalMapDeAltura(altura, tam, 4.0, false),
  };
  return _texCache.tableteChoc;
}

function obterTexturasMassaBrigadeiro() {
  if (_texCache.brigadeiro) return _texCache.brigadeiro;
  const tam = 512;
  const canvas = criarCanvas(tam);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(tam, tam);
  const altura = new Float32Array(tam * tam);

  for (let y = 0; y < tam; y++) {
    const v = y / tam;
    for (let x = 0; x < tam; x++) {
      const u = x / tam;
      const ondulacao = fbmPeriodico(u, v, 10, 10, 4, 151);
      const poro = fbmPeriodico(u, v, 32, 32, 3, 163);
      const h = ondulacao * 0.72 + poro * 0.28;
      altura[y * tam + x] = h;

      const tom = 0.75 + h * 0.38;
      const idx = (y * tam + x) * 4;
      img.data[idx] = Math.min(255, Math.round(68 * tom));
      img.data[idx + 1] = Math.min(255, Math.round(30 * tom));
      img.data[idx + 2] = Math.min(255, Math.round(14 * tom));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  _texCache.brigadeiro = {
    map: configurarTexturaCor(canvas, true),
    normalMap: normalMapDeAltura(altura, tam, 2.5, true),
  };
  return _texCache.brigadeiro;
}

function obterTexturasCasca() {
  if (_texCache.casca) return _texCache.casca;
  const tam = 512;
  const canvas = criarCanvas(tam);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(tam, tam);
  const altura = new Float32Array(tam * tam);
  const rugos = new Float32Array(tam * tam);

  for (let y = 0; y < tam; y++) {
    const v = y / tam;
    for (let x = 0; x < tam; x++) {
      const u = x / tam;
      // Sulcos ao longo do comprimento (eixo U ou V conforme mapeamento do cilindro)
      const desvio = fbmPeriodico(u, v, 4, 8, 3, 179) * 0.18;
      const sulco = Math.abs(Math.sin((u * 14 + desvio * 12) * Math.PI));
      const placa = fbmPeriodico(u, v, 16, 6, 4, 193);
      const musgo = Math.max(0, (fbmPeriodico(u, v, 6, 6, 3, 211) - 0.63) * 3.2);
      const h = Math.pow(sulco, 0.55) * 0.65 + placa * 0.35;
      altura[y * tam + x] = h;
      rugos[y * tam + x] = 0.78 + (1 - h) * 0.2;

      const f = 0.55 + h * 0.55;
      const rCasca = 112 * f;
      const gCasca = 74 * f;
      const bCasca = 44 * f;

      const m = Math.min(0.65, musgo);
      const idx = (y * tam + x) * 4;
      img.data[idx] = Math.min(255, Math.round(rCasca * (1 - m) + 74 * m));
      img.data[idx + 1] = Math.min(255, Math.round(gCasca * (1 - m) + 124 * m));
      img.data[idx + 2] = Math.min(255, Math.round(bCasca * (1 - m) + 46 * m));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  _texCache.casca = {
    map: configurarTexturaCor(canvas, true),
    normalMap: normalMapDeAltura(altura, tam, 3.8, true),
    roughnessMap: mapaLinearDeEscalar(rugos, tam, true),
  };
  return _texCache.casca;
}

function obterTexturasAneis() {
  if (_texCache.aneis) return _texCache.aneis;
  const tam = 512;
  const canvas = criarCanvas(tam);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(tam, tam);
  const altura = new Float32Array(tam * tam);

  for (let y = 0; y < tam; y++) {
    const dy = (y / tam) * 2 - 1;
    for (let x = 0; x < tam; x++) {
      const dx = (x / tam) * 2 - 1;
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const onda = Math.sin(ang * 5) * 0.025 + Math.cos(ang * 9) * 0.014;
      const rOnd = r + onda;
      const anel = Math.sin(rOnd * 38) * 0.5 + 0.5;
      const rachadura = Math.pow(Math.abs(Math.sin(ang * 3 + 0.4)), 24) * (r > 0.15 && r < 0.88 ? 1 : 0);
      const bordaCasca = r > 0.87 ? 1 : 0;

      const h = Math.max(0, 0.55 + anel * 0.3 - rachadura * 0.48 - bordaCasca * 0.15);
      altura[y * tam + x] = h;

      const idx = (y * tam + x) * 4;
      if (bordaCasca) {
        img.data[idx] = 88;
        img.data[idx + 1] = 56;
        img.data[idx + 2] = 32;
      } else {
        const tom = (0.78 + anel * 0.26) * (1 - rachadura * 0.55) * (0.9 + (1 - r) * 0.14);
        img.data[idx] = Math.min(255, Math.round(212 * tom));
        img.data[idx + 1] = Math.min(255, Math.round(166 * tom));
        img.data[idx + 2] = Math.min(255, Math.round(112 * tom));
      }
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  _texCache.aneis = {
    map: configurarTexturaCor(canvas, false),
    normalMap: normalMapDeAltura(altura, tam, 2.8, false),
  };
  return _texCache.aneis;
}

function obterTexturasPedra() {
  if (_texCache.pedra) return _texCache.pedra;
  const tam = 512;
  const canvas = criarCanvas(tam);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(tam, tam);
  const altura = new Float32Array(tam * tam);
  const rugos = new Float32Array(tam * tam);

  for (let y = 0; y < tam; y++) {
    const v = y / tam;
    for (let x = 0; x < tam; x++) {
      const u = x / tam;
      const base = fbmPeriodico(u, v, 6, 6, 4, 241);
      const poro = fbmPeriodico(u, v, 24, 24, 3, 257);
      const friso = Math.abs(Math.sin(v * Math.PI * 8)) < 0.08 ? 0.72 : 1.0;
      const h = (base * 0.68 + poro * 0.32) * friso;
      altura[y * tam + x] = h;
      rugos[y * tam + x] = 0.68 + (1 - h) * 0.25;

      const tom = 0.64 + h * 0.44;
      const idx = (y * tam + x) * 4;
      img.data[idx] = Math.min(255, Math.round(168 * tom));
      img.data[idx + 1] = Math.min(255, Math.round(156 * tom));
      img.data[idx + 2] = Math.min(255, Math.round(140 * tom));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  _texCache.pedra = {
    map: configurarTexturaCor(canvas, true),
    normalMap: normalMapDeAltura(altura, tam, 3.2, true),
    roughnessMap: mapaLinearDeEscalar(rugos, tam, true),
  };
  return _texCache.pedra;
}

// ============================================================================
// 1. CAIXOTE (comum | mola | checkpoint | nomo)
// ============================================================================
const _caixoteCache = {};

// Posiciona uma geometria nas 4 faces laterais (+Z, -Z, +X, -X) e opcionalmente no topo (+Y) e fundo (-Y)
function replicarNasFaces(geoBase, destino, distFace, incluirTopo = true, incluirFundo = false, corHex = null) {
  const rotacoes = [
    [0, 0, 0, 0, 0, distFace],
    [0, Math.PI, 0, 0, 0, -distFace],
    [0, Math.PI * 0.5, 0, distFace, 0, 0],
    [0, -Math.PI * 0.5, 0, -distFace, 0, 0],
  ];
  if (incluirTopo) rotacoes.push([-Math.PI * 0.5, 0, 0, 0, distFace, 0]);
  if (incluirFundo) rotacoes.push([Math.PI * 0.5, 0, 0, 0, -distFace, 0]);

  for (const [rx, ry, rz, px, py, pz] of rotacoes) {
    const g = prepararGeo(geoBase, corHex);
    g.rotateX(rx);
    g.rotateY(ry);
    g.rotateZ(rz);
    g.translate(px, py, pz);
    destino.push(g);
  }
}

// Constroi moldura robusta de 12 vigas chanfradas + 8 cantoneiras de metal + pregos
function montarEstruturaCaixa(incluirTabuas = true, incluirTopo = true) {
  const partesCorpo = [];
  const partesMetal = [];

  // 12 vigas da moldura externa (cubo 1x1x1 exato)
  const espViga = 0.13;
  const off = 0.5 - espViga * 0.5;
  const vigaX = caixaChanfrada(0.99, espViga, espViga, 0.018, 1);
  const vigaY = caixaChanfrada(espViga, 0.99, espViga, 0.018, 1);
  const vigaZ = caixaChanfrada(espViga, espViga, 0.99, 0.018, 1);

  for (const sy of [-1, 1]) {
    if (!incluirTopo && sy > 0) continue;
    for (const sz of [-1, 1]) {
      const g = prepararGeo(vigaX);
      g.translate(0, sy * off, sz * off);
      partesCorpo.push(g);
    }
    for (const sx of [-1, 1]) {
      const g = prepararGeo(vigaZ);
      g.translate(sx * off, sy * off, 0);
      partesCorpo.push(g);
    }
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const g = prepararGeo(vigaY);
      g.translate(sx * off, 0, sz * off);
      partesCorpo.push(g);
    }
  }
  vigaX.dispose();
  vigaY.dispose();
  vigaZ.dispose();

  // Tabuas separadas com chanfro nas faces
  if (incluirTabuas) {
    const tabuaGeo = caixaChanfrada(0.76, 0.225, 0.055, 0.014, 1);
    const painelBase = [];
    for (const ty of [-0.25, 0, 0.25]) {
      const t = prepararGeo(tabuaGeo);
      t.translate(0, ty, 0);
      painelBase.push(t);
    }
    const painel = mesclarPartes(painelBase);
    tabuaGeo.dispose();

    replicarNasFaces(painel, partesCorpo, 0.435, incluirTopo, true);
    painel.dispose();
  }

  // 8 cantoneiras de metal em L + pregos nos cantos
  const chapaCanto = caixaChanfrada(0.17, 0.17, 0.028, 0.006, 1);
  const pregoGeo = new THREE.CylinderGeometry(0.016, 0.019, 0.022, 6);
  pregoGeo.rotateX(Math.PI * 0.5);

  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      if (!incluirTopo && sy > 0) continue;
      for (const sz of [-1, 1]) {
        const cxC = sx * 0.415;
        const cyC = sy * 0.415;
        const czC = sz * 0.415;

        // 3 abas da cantoneira
        const abaZ = prepararGeo(chapaCanto);
        abaZ.translate(cxC, cyC, sz * 0.492);
        partesMetal.push(abaZ);

        const abaX = prepararGeo(chapaCanto);
        abaX.rotateY(Math.PI * 0.5);
        abaX.translate(sx * 0.492, cyC, czC);
        partesMetal.push(abaX);

        const abaY = prepararGeo(chapaCanto);
        abaY.rotateX(Math.PI * 0.5);
        abaY.translate(cxC, sy * 0.492, czC);
        partesMetal.push(abaY);

        // Pregos visiveis nas abas laterais
        const pZ = prepararGeo(pregoGeo);
        pZ.translate(sx * 0.375, sy * 0.375, sz * 0.506);
        partesMetal.push(pZ);

        const pX = prepararGeo(pregoGeo);
        pX.rotateY(Math.PI * 0.5);
        pX.translate(sx * 0.506, sy * 0.375, sz * 0.375);
        partesMetal.push(pX);
      }
    }
  }
  chapaCanto.dispose();
  pregoGeo.dispose();

  return { partesCorpo, partesMetal };
}

function criarRelevoBombomFace() {
  // Silhueta de bombom embrulhado em relevo para faces do caixote comum
  const shape = new THREE.Shape();
  shape.moveTo(-0.28, -0.11);
  shape.lineTo(-0.15, -0.04);
  shape.quadraticCurveTo(-0.11, -0.14, 0, -0.14);
  shape.quadraticCurveTo(0.11, -0.14, 0.15, -0.04);
  shape.lineTo(0.28, -0.11);
  shape.lineTo(0.23, 0);
  shape.lineTo(0.28, 0.11);
  shape.lineTo(0.15, 0.04);
  shape.quadraticCurveTo(0.11, 0.14, 0, 0.14);
  shape.quadraticCurveTo(-0.11, 0.14, -0.15, 0.04);
  shape.lineTo(-0.28, 0.11);
  shape.lineTo(-0.23, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.035,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.012,
    bevelSegments: 2,
    curveSegments: 8,
  });
  geo.center();
  return geo;
}

function criarRelevoSeta() {
  const s = new THREE.Shape();
  s.moveTo(0, 0.25);
  s.lineTo(0.22, 0.03);
  s.lineTo(0.1, 0.03);
  s.lineTo(0.1, -0.24);
  s.lineTo(-0.1, -0.24);
  s.lineTo(-0.1, 0.03);
  s.lineTo(-0.22, 0.03);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.045,
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

function criarRelevoLetraC() {
  const s = new THREE.Shape();
  const rOut = 0.25;
  const rIn = 0.135;
  const aIni = 0.62;
  const aFim = Math.PI * 2 - 0.62;
  const passos = 18;
  for (let i = 0; i <= passos; i++) {
    const a = aIni + (aFim - aIni) * (i / passos);
    const x = Math.cos(a) * rOut;
    const y = Math.sin(a) * rOut;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  for (let i = passos; i >= 0; i--) {
    const a = aIni + (aFim - aIni) * (i / passos);
    s.lineTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
  }
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.042,
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

function criarRelevoGorroGnomo() {
  // Gorro pontudo dobrado com pompom na ponta e aba fofa
  const partes = [];
  const s = new THREE.Shape();
  s.moveTo(-0.22, -0.16);
  s.quadraticCurveTo(-0.2, 0.05, -0.05, 0.22);
  s.quadraticCurveTo(0.06, 0.28, 0.2, 0.16);
  s.quadraticCurveTo(0.11, 0.12, 0.14, -0.02);
  s.quadraticCurveTo(0.18, -0.1, 0.22, -0.16);
  s.closePath();

  const cone = new THREE.ExtrudeGeometry(s, {
    depth: 0.04,
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.012,
    bevelSegments: 2,
    curveSegments: 8,
  });
  cone.center();
  partes.push(prepararGeo(cone));
  cone.dispose();

  const aba = caixaChanfrada(0.48, 0.09, 0.072, 0.02, 2);
  aba.translate(0, -0.19, 0.008);
  partes.push(prepararGeo(aba));
  aba.dispose();

  const pompom = new THREE.SphereGeometry(0.055, 8, 6);
  pompom.translate(0.21, 0.14, 0.012);
  partes.push(prepararGeo(pompom));
  pompom.dispose();

  return mesclarPartes(partes);
}

function obterCacheCaixote(tipo) {
  if (_caixoteCache[tipo]) return _caixoteCache[tipo];

  const texMad = obterTexturasMadeira();
  const texMet = obterTexturasMetal();

  if (tipo === 'mola') {
    // Caixa metalica azul com mola helicoidal visivel no interior e seta amarela em relevo
    const { partesCorpo, partesMetal } = montarEstruturaCaixa(false, true);

    // Painel central vazado nas laterais (faixa inferior e placa superior de apoio)
    const placaTopo = caixaChanfrada(0.84, 0.09, 0.84, 0.018, 1);
    placaTopo.translate(0, 0.44, 0);
    partesCorpo.push(prepararGeo(placaTopo));
    placaTopo.dispose();

    const placaFundo = caixaChanfrada(0.84, 0.09, 0.84, 0.018, 1);
    placaFundo.translate(0, -0.44, 0);
    partesCorpo.push(prepararGeo(placaFundo));
    placaFundo.dispose();

    // Paineis laterais estreitos para segurar a seta sem esconder a mola
    const barraCentro = caixaChanfrada(0.42, 0.56, 0.04, 0.012, 1);
    replicarNasFaces(barraCentro, partesCorpo, 0.42, false, false);
    barraCentro.dispose();

    // Mola helicoidal 3D real no centro da caixa
    const ptsMola = [];
    const voltas = 3.5;
    const passosMola = 34;
    for (let i = 0; i <= passosMola; i++) {
      const f = i / passosMola;
      const ang = f * voltas * Math.PI * 2;
      ptsMola.push(new THREE.Vector3(Math.cos(ang) * 0.25, -0.34 + f * 0.68, Math.sin(ang) * 0.25));
    }
    const curvaMola = new THREE.CatmullRomCurve3(ptsMola);
    const geoMola = new THREE.TubeGeometry(curvaMola, 44, 0.042, 7, false);
    partesMetal.push(prepararGeo(geoMola));
    geoMola.dispose();

    // Setas em relevo nas 4 faces laterais e no topo
    const partesSeta = [];
    const setaBase = criarRelevoSeta();
    replicarNasFaces(setaBase, partesSeta, 0.475, true, false);
    setaBase.dispose();

    const matAzul = new THREE.MeshStandardMaterial({
      color: 0x2068e2,
      map: texMet.map,
      normalMap: texMet.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: texMet.roughnessMap,
      roughness: 0.36,
      metalness: 0.58,
    });
    const matCromo = new THREE.MeshStandardMaterial({
      color: 0xd9e4f2,
      map: texMet.map,
      normalMap: texMet.normalMap,
      roughness: 0.22,
      metalness: 0.88,
    });
    const matSeta = new THREE.MeshStandardMaterial({
      color: 0xffd23f,
      roughness: 0.28,
      metalness: 0.35,
      emissive: 0xffa614,
      emissiveIntensity: 0.45,
    });

    _caixoteCache[tipo] = {
      geoCorpo: mesclarPartes(partesCorpo),
      matCorpo: matAzul,
      geoMetal: mesclarPartes(partesMetal),
      matMetal: matCromo,
      geoDetalhe: mesclarPartes(partesSeta),
      matDetalhe: matSeta,
    };
    return _caixoteCache[tipo];
  }

  if (tipo === 'checkpoint') {
    // Verde esmeralda com tampa articulavel e "C" em relevo que brilha
    const { partesCorpo, partesMetal } = montarEstruturaCaixa(true, false);

    // Tampa separada com pivo na borda traseira (-z, +y) para userData.abrir()
    const partesTampa = [];
    const tampaCorpo = caixaChanfrada(0.98, 0.12, 0.98, 0.02, 1);
    tampaCorpo.translate(0, 0, 0.46);
    partesTampa.push(prepararGeo(tampaCorpo));
    tampaCorpo.dispose();

    const partesC = [];
    const cBase = criarRelevoLetraC();
    replicarNasFaces(cBase, partesC, 0.485, false, false);

    // "C" tambem no topo da tampa
    const cTopo = prepararGeo(cBase);
    cTopo.rotateX(-Math.PI * 0.5);
    cTopo.translate(0, 0.07, 0.46);
    cBase.dispose();

    // Cristal/nucleo interior que brilha ao abrir
    const cristalGeo = new THREE.OctahedronGeometry(0.24, 0);

    const matVerde = new THREE.MeshStandardMaterial({
      color: 0x169955,
      map: texMad.map,
      normalMap: texMad.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: texMad.roughnessMap,
      roughness: 0.56,
      metalness: 0.14,
    });
    const matMetalOuro = new THREE.MeshStandardMaterial({
      color: 0xdcb45c,
      map: texMet.map,
      normalMap: texMet.normalMap,
      roughness: 0.3,
      metalness: 0.82,
    });
    const matC = new THREE.MeshStandardMaterial({
      color: 0x9bffc6,
      roughness: 0.25,
      metalness: 0.2,
      emissive: 0x2cff88,
      emissiveIntensity: 0.95,
    });
    const matCAceso = new THREE.MeshStandardMaterial({
      color: 0xe6fff2,
      roughness: 0.16,
      metalness: 0.15,
      emissive: 0x4dff9e,
      emissiveIntensity: 2.2,
    });

    _caixoteCache[tipo] = {
      geoCorpo: mesclarPartes(partesCorpo),
      matCorpo: matVerde,
      geoMetal: mesclarPartes(partesMetal),
      matMetal: matMetalOuro,
      geoDetalhe: mesclarPartes(partesC),
      matDetalhe: matC,
      matDetalheAceso: matCAceso,
      geoTampa: mesclarPartes(partesTampa),
      geoCTopo: cTopo,
      geoCristal: cristalGeo,
    };
    return _caixoteCache[tipo];
  }

  if (tipo === 'nomo') {
    // Caixa rosa magica com gorro de gnomo em relevo e brilho
    const { partesCorpo, partesMetal } = montarEstruturaCaixa(true, true);
    const partesGorro = [];
    const gorroBase = criarRelevoGorroGnomo();
    replicarNasFaces(gorroBase, partesGorro, 0.485, true, false);
    gorroBase.dispose();

    const matRosa = new THREE.MeshStandardMaterial({
      color: 0xde3b8c,
      map: texMad.map,
      normalMap: texMad.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: texMad.roughnessMap,
      roughness: 0.5,
      metalness: 0.12,
    });
    const matMetalOuro = new THREE.MeshStandardMaterial({
      color: 0xf4c861,
      map: texMet.map,
      normalMap: texMet.normalMap,
      roughness: 0.26,
      metalness: 0.85,
    });
    const matGorro = new THREE.MeshStandardMaterial({
      color: 0xffd0ea,
      roughness: 0.26,
      metalness: 0.2,
      emissive: 0xff5eb8,
      emissiveIntensity: 1.2,
    });

    _caixoteCache[tipo] = {
      geoCorpo: mesclarPartes(partesCorpo),
      matCorpo: matRosa,
      geoMetal: mesclarPartes(partesMetal),
      matMetal: matMetalOuro,
      geoDetalhe: mesclarPartes(partesGorro),
      matDetalhe: matGorro,
    };
    return _caixoteCache[tipo];
  }

  // Tipo 'comum': madeira quente com bombom entalhado em relevo em cada face
  const { partesCorpo, partesMetal } = montarEstruturaCaixa(true, true);
  const partesBombom = [];
  const bombomBase = criarRelevoBombomFace();
  replicarNasFaces(bombomBase, partesBombom, 0.478, true, true);
  bombomBase.dispose();

  const matMadeira = new THREE.MeshStandardMaterial({
    color: 0xf2be85,
    map: texMad.map,
    normalMap: texMad.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: texMad.roughnessMap,
    roughness: 0.72,
    metalness: 0.04,
  });
  const matFerro = new THREE.MeshStandardMaterial({
    color: 0x5c4b42,
    map: texMet.map,
    normalMap: texMet.normalMap,
    roughness: 0.42,
    metalness: 0.78,
  });
  const matEntalhe = new THREE.MeshStandardMaterial({
    color: 0xffd17a,
    map: texMad.map,
    normalMap: texMad.normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughness: 0.48,
    metalness: 0.18,
  });

  _caixoteCache.comum = {
    geoCorpo: mesclarPartes(partesCorpo),
    matCorpo: matMadeira,
    geoMetal: mesclarPartes(partesMetal),
    matMetal: matFerro,
    geoDetalhe: mesclarPartes(partesBombom),
    matDetalhe: matEntalhe,
  };
  return _caixoteCache.comum;
}

export function caixote(tipo = 'comum') {
  const chave = (tipo === 'mola' || tipo === 'checkpoint' || tipo === 'nomo') ? tipo : 'comum';
  const cache = obterCacheCaixote(chave);
  const grupo = new THREE.Group();

  const corpo = new THREE.Mesh(cache.geoCorpo, cache.matCorpo);
  corpo.castShadow = true;
  corpo.receiveShadow = true;
  grupo.add(corpo);

  const metal = new THREE.Mesh(cache.geoMetal, cache.matMetal);
  metal.castShadow = true;
  metal.receiveShadow = true;
  grupo.add(metal);

  const detalhe = new THREE.Mesh(cache.geoDetalhe, cache.matDetalhe);
  detalhe.castShadow = true;
  detalhe.receiveShadow = true;
  grupo.add(detalhe);

  if (chave === 'checkpoint') {
    const pivoTampa = new THREE.Group();
    pivoTampa.position.set(0, 0.44, -0.46);

    const tampa = new THREE.Mesh(cache.geoTampa, cache.matCorpo);
    tampa.castShadow = true;
    tampa.receiveShadow = true;
    pivoTampa.add(tampa);

    const cTopo = new THREE.Mesh(cache.geoCTopo, cache.matDetalhe);
    cTopo.castShadow = true;
    cTopo.receiveShadow = true;
    pivoTampa.add(cTopo);

    grupo.add(pivoTampa);

    const cristal = new THREE.Mesh(cache.geoCristal, cache.matDetalheAceso);
    cristal.position.set(0, 0.15, 0);
    cristal.visible = false;
    grupo.add(cristal);

    let aberto = false;
    grupo.userData.abrir = () => {
      if (aberto) return;
      aberto = true;
      pivoTampa.rotation.x = -Math.PI * 0.62;
      detalhe.material = cache.matDetalheAceso;
      cTopo.material = cache.matDetalheAceso;
      cristal.visible = true;
      cristal.position.y = 0.52;
    };
  }

  return grupo;
}

// ============================================================================
// 2. GEOMETRIAS BOMBOM (para InstancedMesh, <= 900 triangulos, 2 materiais)
// ============================================================================
let _bombomCache = null;

function criarPontaTorcidaBombom(sinal) {
  const segsRad = 10;
  const segsAlt = 4;
  const pos = [];
  const uvs = [];
  const idx = [];

  for (let iy = 0; iy <= segsAlt; iy++) {
    const t = iy / segsAlt; // 0 no no, 1 na ponta aberta
    const y = sinal * (0.145 + t * 0.145);
    const raioBase = 0.032 + Math.pow(t, 1.15) * 0.125;
    const torcao = t * 1.15 * sinal;

    for (let ir = 0; ir <= segsRad; ir++) {
      const a = (ir / segsRad) * Math.PI * 2;
      // Pregas de papel dobrado nas pontas
      const prega = 1 + Math.sin(a * 5) * 0.24 * t;
      const r = raioBase * prega;
      const x = Math.cos(a + torcao) * r;
      const z = Math.sin(a + torcao) * r * (0.72 + 0.28 * (1 - t));
      pos.push(x, y, z);
      uvs.push(ir / segsRad, t);
    }
  }

  const passo = segsRad + 1;
  for (let iy = 0; iy < segsAlt; iy++) {
    for (let ir = 0; ir < segsRad; ir++) {
      const a = iy * passo + ir;
      const b = a + 1;
      const c = a + passo;
      const d = c + 1;
      if (sinal > 0) {
        idx.push(a, c, b, b, c, d);
      } else {
        idx.push(a, b, c, b, d, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

export function geometriasBombom() {
  if (_bombomCache) return _bombomCache;

  const texPapel = obterTexturasPapelBombom();
  const inclinacao = 0.34; // inclinacao estilosa de ~20 graus

  // Material 1: Papel dourado metalico com corpo almofadado e 2 pontas torcidas (~360 tris)
  const partesOuro = [];

  // Perfil do corpo (LatheGeometry de 12 segmentos x 6 passos = 144 tris)
  const ptsCorpo = [
    new THREE.Vector2(0.032, -0.15),
    new THREE.Vector2(0.115, -0.12),
    new THREE.Vector2(0.168, -0.06),
    new THREE.Vector2(0.182, 0.0),
    new THREE.Vector2(0.168, 0.06),
    new THREE.Vector2(0.115, 0.12),
    new THREE.Vector2(0.032, 0.15),
  ];
  const corpoGeo = new THREE.LatheGeometry(ptsCorpo, 12);
  // Leve achatamento e pregas sutis no corpo
  const pAttr = corpoGeo.attributes.position;
  for (let i = 0; i < pAttr.count; i++) {
    const px = pAttr.getX(i);
    const py = pAttr.getY(i);
    const pz = pAttr.getZ(i);
    const ang = Math.atan2(pz, px);
    const ruga = 1 + Math.sin(ang * 6) * 0.035 * (Math.abs(py) / 0.15);
    pAttr.setXYZ(i, px * ruga, py, pz * 0.86 * ruga);
  }
  corpoGeo.computeVertexNormals();
  partesOuro.push(prepararGeo(corpoGeo));
  corpoGeo.dispose();

  const pontaCima = criarPontaTorcidaBombom(1);
  const pontaBaixo = criarPontaTorcidaBombom(-1);
  partesOuro.push(prepararGeo(pontaCima));
  partesOuro.push(prepararGeo(pontaBaixo));
  pontaCima.dispose();
  pontaBaixo.dispose();

  const geoOuro = mesclarPartes(partesOuro);
  geoOuro.rotateZ(inclinacao);
  // Ajusta altura exata para 0.6 m mantendo origem no centro
  geoOuro.computeBoundingBox();
  const altAtual = geoOuro.boundingBox.max.y - geoOuro.boundingBox.min.y;
  const esc = 0.6 / Math.max(0.001, altAtual);
  geoOuro.scale(esc, esc, esc);

  // Material 2: Faixa marrom central e dois aneis nos nos (~192 tris)
  const partesFaixa = [];
  const ptsFaixa = [
    new THREE.Vector2(0.174, -0.056),
    new THREE.Vector2(0.19, 0.0),
    new THREE.Vector2(0.174, 0.056),
  ];
  const faixaGeo = new THREE.LatheGeometry(ptsFaixa, 12);
  faixaGeo.scale(1, 1, 0.86);
  partesFaixa.push(prepararGeo(faixaGeo));
  faixaGeo.dispose();

  const noGeo = new THREE.TorusGeometry(0.044, 0.015, 5, 8);
  noGeo.rotateX(Math.PI * 0.5);
  for (const sy of [-1, 1]) {
    const gNo = prepararGeo(noGeo);
    gNo.translate(0, sy * 0.148, 0);
    partesFaixa.push(gNo);
  }
  noGeo.dispose();

  const geoFaixa = mesclarPartes(partesFaixa);
  geoFaixa.rotateZ(inclinacao);
  geoFaixa.scale(esc, esc, esc);

  // Total aproximado: ~550 triangulos (bem abaixo do limite de 900)
  const matOuro = new THREE.MeshStandardMaterial({
    color: 0xffd54a,
    map: texPapel.map,
    normalMap: texPapel.normalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    metalness: 0.78,
    roughness: 0.24,
    emissive: 0xffa61a,
    emissiveIntensity: 0.55,
    side: THREE.DoubleSide,
  });

  const matFaixa = new THREE.MeshStandardMaterial({
    color: 0x56230d,
    roughness: 0.34,
    metalness: 0.22,
    emissive: 0x8f4a14,
    emissiveIntensity: 0.25,
  });

  _bombomCache = [
    { geometria: geoOuro, material: matOuro },
    { geometria: geoFaixa, material: matFaixa },
  ];
  return _bombomCache;
}

// ============================================================================
// 3. BARRA DE CHOCOLATE (topo em y=0, espessura 0.45, mordida + calda)
// ============================================================================
const _barraCache = {};
let _matsBarra = null;

function obterMateriaisBarra() {
  if (_matsBarra) return _matsBarra;
  const texTab = obterTexturasTableteChocolate();

  // Clearcoat exclusivo no chocolate
  const matCorpo = new THREE.MeshPhysicalMaterial({
    color: 0x5a2811,
    roughness: 0.26,
    metalness: 0.04,
    clearcoat: 0.78,
    clearcoatRoughness: 0.16,
  });

  const matTablete = new THREE.MeshPhysicalMaterial({
    color: 0x7c3b1b,
    map: texTab.map,
    normalMap: texTab.normalMap,
    normalScale: new THREE.Vector2(1.4, 1.4),
    roughness: 0.28,
    metalness: 0.04,
    clearcoat: 0.82,
    clearcoatRoughness: 0.14,
  });

  const matCalda = new THREE.MeshPhysicalMaterial({
    color: 0x3b1507,
    roughness: 0.12,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });

  _matsBarra = { matCorpo, matTablete, matCalda };
  return _matsBarra;
}

// Cria forma retangular no plano XY com borda mordida concava no canto (+hx, +hy)
function criarFormaBarraMordida(larg, prof, raioMordida) {
  const hx = larg * 0.5;
  const hy = prof * 0.5;
  const r = 0.14;
  const rm = Math.min(raioMordida, hx * 0.85, hy * 0.85);
  const s = new THREE.Shape();

  // Centro da mordida exatamente no canto (+hx, +hy)
  const mx = hx;
  const my = hy;

  // Comeca no canto inferior esquerdo (-hx, -hy)
  s.moveTo(-hx + r, -hy);
  s.lineTo(hx - r, -hy);
  s.quadraticCurveTo(hx, -hy, hx, -hy + r);

  // Sobe pela lateral direita ate o inicio da mordida (hx, hy - rm)
  s.lineTo(hx, hy - rm);

  // Arco concavo entrando para dentro da barra de -PI/2 ate -PI com 3 dentinhos suaves
  const passos = 18;
  for (let i = 1; i <= passos; i++) {
    const t = i / passos;
    const ang = -Math.PI * 0.5 - t * Math.PI * 0.5;
    const dentinho = Math.sin(t * Math.PI * 3) * 0.045 * Math.sin(t * Math.PI);
    const rad = rm + dentinho;
    const px = mx + Math.cos(ang) * rad;
    const py = my + Math.sin(ang) * rad;
    s.lineTo(px, py);
  }

  s.lineTo(-hx + r, hy);
  s.quadraticCurveTo(-hx, hy, -hx, hy - r);
  s.lineTo(-hx, -hy + r);
  s.quadraticCurveTo(-hx, -hy, -hx + r, -hy);
  s.closePath();

  return { shape: s, mx, my };
}

// Tronco de piramide com topo plano UV [0..1] para receber o "F" em baixo relevo
function criarTableteChanfrado(lx, lz, alt) {
  const bx = lx * 0.5;
  const bz = lz * 0.5;
  const tx = lx * 0.39;
  const tz = lz * 0.39;
  const y0 = 0;
  const y1 = alt;

  // 5 faces (topo + 4 rampas laterais chanfradas)
  const pos = [
    // Topo (y = y1)
    -tx, y1, -tz, -tx, y1, tz, tx, y1, tz,
    -tx, y1, -tz, tx, y1, tz, tx, y1, -tz,
    // Frente (+z)
    -tx, y1, tz, -bx, y0, bz, bx, y0, bz,
    -tx, y1, tz, bx, y0, bz, tx, y1, tz,
    // Tras (-z)
    tx, y1, -tz, bx, y0, -bz, -bx, y0, -bz,
    tx, y1, -tz, -bx, y0, -bz, -tx, y1, -tz,
    // Direita (+x)
    tx, y1, tz, bx, y0, bz, bx, y0, -bz,
    tx, y1, tz, bx, y0, -bz, tx, y1, -tz,
    // Esquerda (-x)
    -tx, y1, -tz, -bx, y0, -bz, -bx, y0, bz,
    -tx, y1, -tz, -bx, y0, bz, -tx, y1, tz,
  ];

  // UVs: topo mapeia 0..1 inteiro (com "F" centralizado); laterais mapeiam borda limpa
  const uvs = [
    0, 1, 0, 0, 1, 0,
    0, 1, 1, 0, 1, 1,
    0.04, 0.04, 0.04, 0.08, 0.08, 0.08,
    0.04, 0.04, 0.08, 0.08, 0.08, 0.04,
    0.04, 0.04, 0.04, 0.08, 0.08, 0.08,
    0.04, 0.04, 0.08, 0.08, 0.08, 0.04,
    0.04, 0.04, 0.04, 0.08, 0.08, 0.08,
    0.04, 0.04, 0.08, 0.08, 0.08, 0.04,
    0.04, 0.04, 0.04, 0.08, 0.08, 0.08,
    0.04, 0.04, 0.08, 0.08, 0.08, 0.04,
  ];

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function criarGotaCalda(raio, altura) {
  const pts = [
    new THREE.Vector2(0.001, -altura),
    new THREE.Vector2(raio * 0.85, -altura * 0.86),
    new THREE.Vector2(raio, -altura * 0.62),
    new THREE.Vector2(raio * 0.58, -altura * 0.25),
    new THREE.Vector2(raio * 0.95, 0),
    new THREE.Vector2(0.001, 0),
  ];
  return new THREE.LatheGeometry(pts, 8);
}

export function barraChocolate(larg = 3.2, prof = 3.6) {
  const chave = `${larg.toFixed(2)}x${prof.toFixed(2)}`;
  const mats = obterMateriaisBarra();

  if (!_barraCache[chave]) {
    const espessura = 0.45;
    const altTablete = 0.11;
    const espBase = espessura - altTablete; // 0.34
    const raioMordida = Math.min(larg, prof) * 0.24;

    // 1. Corpo base da barra (de y = -0.45 ate y = -altTablete)
    const { shape, mx, my } = criarFormaBarraMordida(larg, prof, raioMordida);
    const chanfro = 0.045;
    const corpoRaw = new THREE.ExtrudeGeometry(shape, {
      depth: espBase - chanfro * 2,
      bevelEnabled: true,
      bevelThickness: chanfro,
      bevelSize: chanfro,
      bevelSegments: 2,
      curveSegments: 8,
    });
    // Extrude esta em XY (profundidade em +Z). Rotaciona para XZ com topo em -altTablete
    corpoRaw.rotateX(-Math.PI * 0.5);
    corpoRaw.computeBoundingBox();
    const dyCorpo = -altTablete - corpoRaw.boundingBox.max.y;
    corpoRaw.translate(0, dyCorpo, 0);
    const geoCorpo = prepararGeo(corpoRaw);
    corpoRaw.dispose();

    // 2. Quadradinhos chanfrados no topo (culminando exatamente em y = 0)
    const cols = Math.max(2, Math.round(larg / 0.82));
    const rows = Math.max(2, Math.round(prof / 0.82));
    const margem = 0.16;
    const passoX = (larg - margem * 2) / cols;
    const passoZ = (prof - margem * 2) / rows;
    const partesTabletes = [];

    // Nota: apos rotateX(-PI/2), y da shape vira -z no mundo, entao a mordida (+mx, +my) fica em (+mx, -my)
    const mzMordida = -my;

    for (let ix = 0; ix < cols; ix++) {
      for (let iz = 0; iz < rows; iz++) {
        const px = -larg * 0.5 + margem + (ix + 0.5) * passoX;
        const pz = -prof * 0.5 + margem + (iz + 0.5) * passoZ;
        // Pula quadradinho atingido pela mordida
        const distMordida = Math.hypot(px - mx, pz - mzMordida);
        if (distMordida < raioMordida * 1.18) continue;

        const tab = criarTableteChanfrado(passoX * 0.88, passoZ * 0.88, altTablete);
        tab.translate(px, -altTablete, pz);
        partesTabletes.push(prepararGeo(tab));
        tab.dispose();
      }
    }
    const geoTabletes = mesclarPartes(partesTabletes);

    // 3. Chocolate escorrendo nas bordas e embaixo da barra
    const partesCalda = [];
    const totalGotasBorda = 18;
    for (let i = 0; i < totalGotasBorda; i++) {
      const sementeRnd = hash2(i, cols * 10 + rows, 307);
      const lado = i % 4;
      const t = ((Math.floor(i / 4) + 0.5) / Math.ceil(totalGotasBorda / 4)) * 1.6 - 0.8;
      let gx = 0;
      let gz = 0;
      if (lado === 0) { gx = t * larg * 0.48; gz = prof * 0.5 - 0.02; }
      else if (lado === 1) { gx = t * larg * 0.48; gz = -prof * 0.5 + 0.02; }
      else if (lado === 2) { gx = larg * 0.5 - 0.02; gz = t * prof * 0.48; }
      else { gx = -larg * 0.5 + 0.02; gz = t * prof * 0.48; }

      if (Math.hypot(gx - mx, gz - mzMordida) < raioMordida * 0.95) continue;

      const rGota = 0.075 + sementeRnd * 0.065;
      const altGota = 0.16 + hash2(i, 19, 313) * 0.24;
      const gota = criarGotaCalda(rGota, altGota);
      gota.translate(gx, -espessura + 0.06, gz);
      partesCalda.push(prepararGeo(gota));
      gota.dispose();
    }

    // Gotas grossas pingando sob a face inferior
    for (let i = 0; i < 8; i++) {
      const gx = (hash2(i, 3, 331) - 0.5) * larg * 0.68;
      const gz = (hash2(i, 7, 337) - 0.5) * prof * 0.68;
      if (Math.hypot(gx - mx, gz - mzMordida) < raioMordida * 1.05) continue;
      const rG = 0.09 + hash2(i, 11, 347) * 0.07;
      const aG = 0.14 + hash2(i, 17, 353) * 0.18;
      const gota = criarGotaCalda(rG, aG);
      gota.translate(gx, -espessura + 0.02, gz);
      partesCalda.push(prepararGeo(gota));
      gota.dispose();
    }

    const geoCalda = mesclarPartes(partesCalda);
    _barraCache[chave] = { geoCorpo, geoTabletes, geoCalda };
  }

  const c = _barraCache[chave];
  const grupo = new THREE.Group();

  const mCorpo = new THREE.Mesh(c.geoCorpo, mats.matCorpo);
  mCorpo.castShadow = true;
  mCorpo.receiveShadow = true;
  grupo.add(mCorpo);

  const mTab = new THREE.Mesh(c.geoTabletes, mats.matTablete);
  mTab.castShadow = true;
  mTab.receiveShadow = true;
  grupo.add(mTab);

  const mCalda = new THREE.Mesh(c.geoCalda, mats.matCalda);
  mCalda.castShadow = true;
  mCalda.receiveShadow = true;
  grupo.add(mCalda);

  return grupo;
}

// ============================================================================
// 4. BRIGADEIRO (esfera com granulado 3D real, <= 6000 triangulos, sem forminha)
// ============================================================================
const _brigadeiroCache = {};

export function brigadeiro(raio = 0.9) {
  const chave = raio.toFixed(3);

  if (!_brigadeiroCache[chave]) {
    const texMassa = obterTexturasMassaBrigadeiro();

    // Esfera de massa de brigadeiro (~864 tris) com leve irregularidade artesanal
    const esferaGeo = new THREE.SphereGeometry(raio * 0.955, 24, 18);
    const posAttr = esferaGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      const onda = 1 + (Math.sin(x * 5.2 + y * 4.1) * Math.cos(z * 4.8)) * 0.018;
      posAttr.setXYZ(i, x * onda, y * onda, z * onda);
    }
    esferaGeo.computeVertexNormals();

    // Granulado 3D real: 270 bastoezinhos pentagonais (16 tris cada = 4320 tris; total ~5184 tris <= 6000)
    const qtdGran = 270;
    const bastaoBase = new THREE.CylinderGeometry(raio * 0.036, raio * 0.034, raio * 0.17, 5, 1);
    const coresChoc = [0x1c0a04, 0x2c1106, 0x451d0b, 0x5f2b12];
    const coresAlegres = [0xffd23f, 0xff5a99, 0x4bc8ff, 0x4fd984, 0xff8c40, 0xfff0cc];

    const partesGran = [];
    const phiAureo = Math.PI * (3 - Math.sqrt(5));
    const normalP = new THREE.Vector3();
    const tang1 = new THREE.Vector3();
    const tang2 = new THREE.Vector3();
    const dirBastao = new THREE.Vector3();
    const refVec = new THREE.Vector3();

    for (let i = 0; i < qtdGran; i++) {
      // Distribuicao Fibonacci uniforme na esfera
      const ty = 1 - (i / (qtdGran - 1)) * 2;
      const rCirc = Math.sqrt(Math.max(0, 1 - ty * ty));
      const theta = phiAureo * i;

      normalP.set(Math.cos(theta) * rCirc, ty, Math.sin(theta) * rCirc).normalize();
      refVec.set(Math.abs(normalP.y) < 0.9 ? 0 : 1, Math.abs(normalP.y) < 0.9 ? 1 : 0, 0);
      tang1.crossVectors(normalP, refVec).normalize();
      tang2.crossVectors(normalP, tang1).normalize();

      const angGiro = hash2(i, 13, 401) * Math.PI * 2;
      const incl = (hash2(i, 29, 409) - 0.5) * 0.32;
      dirBastao
        .copy(tang1).multiplyScalar(Math.cos(angGiro))
        .addScaledVector(tang2, Math.sin(angGiro))
        .addScaledVector(normalP, incl)
        .normalize();

      const ehColorido = hash2(i, 41, 419) > 0.68;
      const corHex = ehColorido
        ? coresAlegres[i % coresAlegres.length]
        : coresChoc[i % coresChoc.length];

      const g = prepararGeo(bastaoBase, corHex);
      const escComp = 0.8 + hash2(i, 53, 421) * 0.45;
      _quatTmp.setFromUnitVectors(_eixoY, dirBastao);
      _vTmp1.copy(normalP).multiplyScalar(raio * (0.955 + hash2(i, 61, 431) * 0.025));
      _vTmp2.set(1, escComp, 1);
      _matTmp.compose(_vTmp1, _quatTmp, _vTmp2);
      g.applyMatrix4(_matTmp);
      partesGran.push(g);
    }
    bastaoBase.dispose();
    const geoGran = mesclarPartes(partesGran);

    const matMassa = new THREE.MeshPhysicalMaterial({
      color: 0x3b1809,
      map: texMassa.map,
      normalMap: texMassa.normalMap,
      normalScale: new THREE.Vector2(1.3, 1.3),
      roughness: 0.34,
      metalness: 0.03,
      clearcoat: 0.72,
      clearcoatRoughness: 0.24,
    });

    const matGran = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.26,
      metalness: 0.04,
      clearcoat: 0.88,
      clearcoatRoughness: 0.14,
    });

    _brigadeiroCache[chave] = { esferaGeo, matMassa, geoGran, matGran };
  }

  const c = _brigadeiroCache[chave];
  const grupo = new THREE.Group();

  const mEsfera = new THREE.Mesh(c.esferaGeo, c.matMassa);
  mEsfera.castShadow = true;
  mEsfera.receiveShadow = true;
  grupo.add(mEsfera);

  const mGran = new THREE.Mesh(c.geoGran, c.matGran);
  mGran.castShadow = true;
  mGran.receiveShadow = true;
  grupo.add(mGran);

  return grupo;
}

// ============================================================================
// 5. TORA (deitada no eixo X, origem no centro, casca, aneis, musgo, cogumelos, galho)
// ============================================================================
const _toraCache = {};
let _matsTora = null;

function obterMateriaisTora() {
  if (_matsTora) return _matsTora;
  const texCasca = obterTexturasCasca();
  const texAneis = obterTexturasAneis();

  const matCasca = new THREE.MeshStandardMaterial({
    color: 0xdcb999,
    map: texCasca.map,
    normalMap: texCasca.normalMap,
    normalScale: new THREE.Vector2(1.5, 1.5),
    roughnessMap: texCasca.roughnessMap,
    roughness: 0.88,
    metalness: 0.02,
  });

  const matAneis = new THREE.MeshStandardMaterial({
    color: 0xf4dcbe,
    map: texAneis.map,
    normalMap: texAneis.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughness: 0.76,
    metalness: 0.02,
  });

  const matOrganico = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.02,
  });

  _matsTora = { matCasca, matAneis, matOrganico };
  return _matsTora;
}

function criarCogumelinho(escala, corChapeu, destino) {
  const pe = new THREE.CylinderGeometry(0.022 * escala, 0.032 * escala, 0.11 * escala, 7);
  pe.translate(0, 0.055 * escala, 0);
  destino.push(prepararGeo(pe, 0xf6ebd4));
  pe.dispose();

  const ptsChap = [
    new THREE.Vector2(0.015 * escala, 0.095 * escala),
    new THREE.Vector2(0.088 * escala, 0.098 * escala),
    new THREE.Vector2(0.072 * escala, 0.145 * escala),
    new THREE.Vector2(0.032 * escala, 0.175 * escala),
    new THREE.Vector2(0.001, 0.182 * escala),
  ];
  const chap = new THREE.LatheGeometry(ptsChap, 9);
  destino.push(prepararGeo(chap, corChapeu));
  chap.dispose();
}

export function tora(comprimento = 4.8, raio = 0.35) {
  const chave = `${comprimento.toFixed(2)}x${raio.toFixed(2)}`;
  const mats = obterMateriaisTora();

  if (!_toraCache[chave]) {
    const partesCasca = [];
    const partesAneis = [];
    const partesOrg = [];

    // Tronco principal deitado no eixo X (cilindro sem tampas para separar UV de casca e aneis)
    const corpo = new THREE.CylinderGeometry(raio * 0.96, raio * 1.04, comprimento, 18, 12, true);
    const pA = corpo.attributes.position;
    for (let i = 0; i < pA.count; i++) {
      const vx = pA.getX(i);
      const vy = pA.getY(i);
      const vz = pA.getZ(i);
      const ang = Math.atan2(vz, vx);
      // Sulcos longitudinais e leve curvatura natural
      const relevo = 1 + Math.sin(ang * 7 + vy * 0.8) * 0.045 + Math.cos(ang * 11 - vy * 1.4) * 0.025;
      pA.setXYZ(i, vx * relevo, vy, vz * relevo);
    }
    corpo.computeVertexNormals();
    corpo.rotateZ(-Math.PI * 0.5); // eixo Y vai para +X
    partesCasca.push(prepararGeo(corpo));
    corpo.dispose();

    // Tampas das duas pontas com aneis de crescimento
    const tampaEsq = new THREE.CircleGeometry(raio * 1.03, 18);
    tampaEsq.rotateY(-Math.PI * 0.5);
    tampaEsq.translate(-comprimento * 0.5, 0, 0);
    partesAneis.push(prepararGeo(tampaEsq));
    tampaEsq.dispose();

    const tampaDir = new THREE.CircleGeometry(raio * 0.96, 18);
    tampaDir.rotateY(Math.PI * 0.5);
    tampaDir.translate(comprimento * 0.5, 0, 0);
    partesAneis.push(prepararGeo(tampaDir));
    tampaDir.dispose();

    // Galho cortado saindo em angulo no terco direito-frontal
    const rGalho = raio * 0.38;
    const compGalho = raio * 1.45;
    const xGalho = comprimento * 0.22;
    const galho = new THREE.CylinderGeometry(rGalho * 0.85, rGalho * 1.15, compGalho, 10, 2, true);
    galho.translate(0, compGalho * 0.5, 0);
    galho.rotateZ(-0.55);
    galho.rotateX(0.42);
    galho.translate(xGalho, raio * 0.55, raio * 0.25);
    partesCasca.push(prepararGeo(galho));
    galho.dispose();

    const tampaGalho = new THREE.CircleGeometry(rGalho * 0.85, 10);
    tampaGalho.rotateX(-Math.PI * 0.5);
    tampaGalho.translate(0, compGalho, 0);
    tampaGalho.rotateZ(-0.55);
    tampaGalho.rotateX(0.42);
    tampaGalho.translate(xGalho, raio * 0.55, raio * 0.25);
    partesAneis.push(prepararGeo(tampaGalho));
    tampaGalho.dispose();

    // Almofadas de musgo verde no topo do tronco
    const locaisMusgo = [
      [-comprimento * 0.3, 0.24, 0.14],
      [-comprimento * 0.08, 0.32, 0.18],
      [comprimento * 0.1, 0.22, 0.12],
      [comprimento * 0.34, 0.26, 0.15],
    ];
    for (let i = 0; i < locaisMusgo.length; i++) {
      const [mx, rxM, rzM] = locaisMusgo[i];
      const musgo = new THREE.SphereGeometry(1, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.6);
      musgo.scale(rxM, 0.085, rzM);
      musgo.translate(mx, raio * 0.88, (i % 2 === 0 ? 1 : -1) * raio * 0.22);
      partesOrg.push(prepararGeo(musgo, i % 2 === 0 ? 0x4f9436 : 0x67ad42));
      musgo.dispose();
    }

    // Dois grupinhos de cogumelinhos coloridos sobre o musgo
    const cogDefs = [
      { x: -comprimento * 0.28, z: raio * 0.22, esc: 1.05, cor: 0xe6522e, rz: 0.12 },
      { x: -comprimento * 0.23, z: raio * 0.32, esc: 0.72, cor: 0xf48c32, rz: -0.18 },
      { x: -comprimento * 0.06, z: -raio * 0.2, esc: 0.9, cor: 0xd9483b, rz: -0.1 },
      { x: comprimento * 0.33, z: -raio * 0.16, esc: 0.85, cor: 0xf27d29, rz: 0.14 },
      { x: comprimento * 0.37, z: -raio * 0.06, esc: 0.6, cor: 0xffb347, rz: -0.2 },
    ];
    for (const cd of cogDefs) {
      const tmpCog = [];
      criarCogumelinho(cd.esc, cd.cor, tmpCog);
      const unidoCog = mesclarPartes(tmpCog);
      unidoCog.rotateZ(cd.rz);
      unidoCog.translate(cd.x, raio * 0.92, cd.z);
      partesOrg.push(unidoCog);
    }

    _toraCache[chave] = {
      geoCasca: mesclarPartes(partesCasca),
      geoAneis: mesclarPartes(partesAneis),
      geoOrg: mesclarPartes(partesOrg),
    };
  }

  const c = _toraCache[chave];
  const grupo = new THREE.Group();

  const mCasca = new THREE.Mesh(c.geoCasca, mats.matCasca);
  mCasca.castShadow = true;
  mCasca.receiveShadow = true;
  grupo.add(mCasca);

  const mAneis = new THREE.Mesh(c.geoAneis, mats.matAneis);
  mAneis.castShadow = true;
  mAneis.receiveShadow = true;
  grupo.add(mAneis);

  const mOrg = new THREE.Mesh(c.geoOrg, mats.matOrganico);
  mOrg.castShadow = true;
  mOrg.receiveShadow = true;
  grupo.add(mOrg);

  return grupo;
}

// ============================================================================
// 6. SEMENTE DE CACAU DOURADA (0.9 m, facetada, luminosa, halo e aneis girando)
// ============================================================================
let _sementeCache = null;

function criarMaterialHaloSemente() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTempo: { value: 0 },
      uNebDen: { value: clima.den },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vDist;
      void main() {
        vUv = uv;
        vec4 mvCentro = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        // Billboard voltado a camera em espaco de visao
        mvCentro.xy += position.xy;
        vDist = length(mvCentro.xyz);
        gl_Position = projectionMatrix * mvCentro;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTempo;
      uniform float uNebDen;
      varying vec2 vUv;
      varying float vDist;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        float ang = atan(p.y, p.x);
        float raios = 0.78 + 0.22 * sin(ang * 8.0 + uTempo * 2.2) * cos(ang * 4.0 - uTempo * 1.4);
        float nucleo = exp(-r * r * 5.2);
        float aura = pow(max(0.0, 1.0 - r), 2.2) * raios;
        float pulso = 0.9 + 0.1 * sin(uTempo * 3.6);
        float intensidade = (nucleo * 0.9 + aura * 0.55) * pulso;
        // Cor linear dourada quente com atenuacao de neblina para blending aditivo
        vec3 cor = mix(vec3(1.1, 0.52, 0.04), vec3(1.8, 1.45, 0.55), nucleo);
        float fNeb = 1.0 - exp(-uNebDen * uNebDen * vDist * vDist);
        cor *= intensidade * (1.0 - fNeb);
        gl_FragColor = vec4(cor, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function obterCacheSemente() {
  if (_sementeCache) return _sementeCache;

  // Semente de cacau facetada com 8 gomos e altura exata de 0.9 m
  const perfil = [
    new THREE.Vector2(0.001, -0.45),
    new THREE.Vector2(0.11, -0.37),
    new THREE.Vector2(0.225, -0.22),
    new THREE.Vector2(0.285, -0.05),
    new THREE.Vector2(0.275, 0.11),
    new THREE.Vector2(0.195, 0.27),
    new THREE.Vector2(0.09, 0.39),
    new THREE.Vector2(0.001, 0.45),
  ];
  const rawLathe = new THREE.LatheGeometry(perfil, 16);
  const p = rawLathe.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const ang = Math.atan2(z, x);
    // 8 gomos de fruto de cacau bem definidos
    const gomo = 1 + Math.cos(ang * 8) * 0.095 * (1 - Math.abs(y / 0.45));
    p.setXYZ(i, x * gomo, y, z * gomo);
  }
  // Converte para nao-indexada e recalcula normais por face para efeito facetado de joia
  const geoSemente = rawLathe.toNonIndexed();
  rawLathe.dispose();
  geoSemente.computeVertexNormals();

  // Anel orbital elegante com 4 losangos brilhantes
  const partesAnel = [];
  const aro = new THREE.TorusGeometry(0.62, 0.022, 6, 28);
  partesAnel.push(prepararGeo(aro));
  aro.dispose();
  const gema = new THREE.OctahedronGeometry(0.06, 0);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) * 0.5;
    const g = prepararGeo(gema);
    g.translate(Math.cos(a) * 0.62, Math.sin(a) * 0.62, 0);
    partesAnel.push(g);
  }
  gema.dispose();
  const geoAnel = mesclarPartes(partesAnel);

  const geoHalo = new THREE.PlaneGeometry(2.3, 2.3);

  const matOuro = new THREE.MeshStandardMaterial({
    color: 0xffd23a,
    metalness: 0.88,
    roughness: 0.16,
    emissive: 0xff9f14,
    emissiveIntensity: 1.25,
    flatShading: true,
  });

  const matAnel = new THREE.MeshStandardMaterial({
    color: 0xfff0a0,
    metalness: 0.9,
    roughness: 0.14,
    emissive: 0xffc63d,
    emissiveIntensity: 1.5,
  });

  const matHalo = criarMaterialHaloSemente();

  _sementeCache = { geoSemente, geoAnel, geoHalo, matOuro, matAnel, matHalo };
  return _sementeCache;
}

export function semente() {
  const c = obterCacheSemente();
  const grupo = new THREE.Group();

  const corpo = new THREE.Mesh(c.geoSemente, c.matOuro);
  corpo.castShadow = true;
  corpo.receiveShadow = true;
  grupo.add(corpo);

  const anel1 = new THREE.Mesh(c.geoAnel, c.matAnel);
  anel1.rotation.set(0.55, 0, 0.25);
  grupo.add(anel1);

  const anel2 = new THREE.Mesh(c.geoAnel, c.matAnel);
  anel2.scale.setScalar(0.84);
  anel2.rotation.set(-0.62, 0.8, -0.3);
  grupo.add(anel2);

  const halo = new THREE.Mesh(c.geoHalo, c.matHalo);
  halo.renderOrder = 3;
  halo.onBeforeRender = () => {
    c.matHalo.uniforms.uNebDen.value = clima.den;
  };
  grupo.add(halo);

  grupo.userData.atualizar = (t) => {
    anel1.rotation.z = t * 1.35;
    anel1.rotation.x = 0.55 + Math.sin(t * 1.1) * 0.22;
    anel2.rotation.z = -t * 1.75;
    anel2.rotation.y = 0.8 + t * 0.6;
    c.matHalo.uniforms.uTempo.value = t;
    c.matHalo.uniforms.uNebDen.value = clima.den;
    const esc = 1 + Math.sin(t * 3.4) * 0.04;
    corpo.scale.setScalar(esc);
  };

  return grupo;
}

// ============================================================================
// 7. PEDESTAL (2 m de diametro, 0.8 m de altura, pedra e chocolate esculpidos, origem na base)
// ============================================================================
let _pedestalCache = null;

function obterCachePedestal() {
  if (_pedestalCache) return _pedestalCache;
  const texPedra = obterTexturasPedra();

  // Base em pedra esculpida (LatheGeometry, raio 1.0 na base, altura 0.8)
  const ptsPedra = [
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(1.0, 0.0),
    new THREE.Vector2(1.0, 0.12),
    new THREE.Vector2(0.94, 0.17),
    new THREE.Vector2(0.86, 0.2),
    new THREE.Vector2(0.76, 0.26),
    new THREE.Vector2(0.72, 0.44),
    new THREE.Vector2(0.76, 0.6),
    new THREE.Vector2(0.9, 0.67),
    new THREE.Vector2(0.94, 0.74),
    new THREE.Vector2(0.88, 0.8),
    new THREE.Vector2(0.001, 0.8),
  ];
  const baseLathe = new THREE.LatheGeometry(ptsPedra, 24);
  const partesPedra = [prepararGeo(baseLathe)];
  baseLathe.dispose();

  // 8 colunas/nervuras esculpidas ao redor do corpo do pedestal
  const nervura = caixaChanfrada(0.14, 0.44, 0.16, 0.02, 1);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const g = prepararGeo(nervura);
    g.rotateY(-a);
    g.translate(Math.cos(a) * 0.74, 0.42, Math.sin(a) * 0.74);
    partesPedra.push(g);
  }
  nervura.dispose();
  const geoPedra = mesclarPartes(partesPedra);

  // Calda de chocolate esculpida derramando pela borda superior do pedestal
  const partesChoc = [];
  const discoTopo = new THREE.CylinderGeometry(0.84, 0.87, 0.055, 24);
  discoTopo.translate(0, 0.79, 0);
  partesChoc.push(prepararGeo(discoTopo));
  discoTopo.dispose();

  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + 0.12;
    const altEsc = 0.18 + hash2(i, 7, 503) * 0.28;
    const rEsc = 0.075 + hash2(i, 13, 509) * 0.045;
    const gota = criarGotaCalda(rEsc, altEsc);
    gota.translate(Math.cos(a) * 0.89, 0.76, Math.sin(a) * 0.89);
    partesChoc.push(prepararGeo(gota));
    gota.dispose();
  }
  const geoChoc = mesclarPartes(partesChoc);

  // Aro dourado ornamentado no topo e na base
  const partesOuro = [];
  const aroTopo = new THREE.TorusGeometry(0.76, 0.028, 7, 28);
  aroTopo.rotateX(Math.PI * 0.5);
  aroTopo.translate(0, 0.815, 0);
  partesOuro.push(prepararGeo(aroTopo));
  aroTopo.dispose();

  const aroMeio = new THREE.TorusGeometry(0.76, 0.024, 6, 24);
  aroMeio.rotateX(Math.PI * 0.5);
  aroMeio.translate(0, 0.22, 0);
  partesOuro.push(prepararGeo(aroMeio));
  aroMeio.dispose();
  const geoOuro = mesclarPartes(partesOuro);

  const matPedra = new THREE.MeshStandardMaterial({
    color: 0xdccbb8,
    map: texPedra.map,
    normalMap: texPedra.normalMap,
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughnessMap: texPedra.roughnessMap,
    roughness: 0.8,
    metalness: 0.04,
  });

  const matChoc = new THREE.MeshPhysicalMaterial({
    color: 0x451b09,
    roughness: 0.16,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });

  const matOuro = new THREE.MeshStandardMaterial({
    color: 0xf4c44e,
    roughness: 0.24,
    metalness: 0.86,
    emissive: 0xa66b12,
    emissiveIntensity: 0.25,
  });

  _pedestalCache = { geoPedra, geoChoc, geoOuro, matPedra, matChoc, matOuro };
  return _pedestalCache;
}

export function pedestal() {
  const c = obterCachePedestal();
  const grupo = new THREE.Group();

  const mPedra = new THREE.Mesh(c.geoPedra, c.matPedra);
  mPedra.castShadow = true;
  mPedra.receiveShadow = true;
  grupo.add(mPedra);

  const mChoc = new THREE.Mesh(c.geoChoc, c.matChoc);
  mChoc.castShadow = true;
  mChoc.receiveShadow = true;
  grupo.add(mChoc);

  const mOuro = new THREE.Mesh(c.geoOuro, c.matOuro);
  mOuro.castShadow = true;
  mOuro.receiveShadow = true;
  grupo.add(mOuro);

  return grupo;
}

// ============================================================================
// 8. FAISCAS, ANEL DE CHOQUE E RASTRO DE GIRO (zero alocacao por quadro)
// ============================================================================
let _atlasFaiscas = null;

// Atlas 512x256 (4 colunas x 2 linhas = 8 sprites de 128x128)
// 0: brilho | 1: estrela | 2: fumaca | 3: gota | 4: confete | 5: folha | 6: lasca
function obterAtlasFaiscas() {
  if (_atlasFaiscas) return _atlasFaiscas;
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  const centro = (col, lin) => [col * 128 + 64, lin * 128 + 64];

  // 0: brilho radial suave
  {
    const [cx, cy] = centro(0, 0);
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, 56);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.28, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.65, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, 58, 0, Math.PI * 2);
    ctx.fill();
  }

  // 1: estrela de 4 pontas brilhante
  {
    const [cx, cy] = centro(1, 0);
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, 44);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.28)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, 44, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const r = i % 2 === 0 ? 56 : 13;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  }

  // 2: fumaca / poeira organica macia
  {
    const [cx, cy] = centro(2, 0);
    const bolhas = [
      [0, 0, 42, 0.72],
      [-20, 8, 30, 0.55],
      [20, 6, 32, 0.55],
      [-8, -18, 28, 0.5],
      [14, -14, 26, 0.5],
    ];
    for (const [ox, oy, rad, op] of bolhas) {
      const g = ctx.createRadialGradient(cx + ox, cy + oy, 4, cx + ox, cy + oy, rad);
      g.addColorStop(0, `rgba(255,255,255,${op})`);
      g.addColorStop(0.65, `rgba(240,240,240,${op * 0.45})`);
      g.addColorStop(1, 'rgba(220,220,220,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx + ox, cy + oy, rad, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 3: gota liquida brilhante
  {
    const [cx, cy] = centro(3, 0);
    ctx.fillStyle = '#e8e8e8';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 48);
    ctx.bezierCurveTo(cx + 34, cy - 6, cx + 38, cy + 44, cx, cy + 48);
    ctx.bezierCurveTo(cx - 38, cy + 44, cx - 34, cy - 6, cx, cy - 48);
    ctx.closePath();
    ctx.fill();
    // Ponto especular
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(cx - 10, cy + 6, 7, 15, -0.35, 0, Math.PI * 2);
    ctx.fill();
  }

  // 4: confete retangular
  {
    const [cx, cy] = centro(0, 1);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(cx - 34, cy - 22, 68, 44, 6);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.fillRect(cx - 30, cy - 18, 60, 10);
  }

  // 5: folha estilizada
  {
    const [cx, cy] = centro(1, 1);
    ctx.fillStyle = '#f2f2f2';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 48);
    ctx.quadraticCurveTo(cx + 42, cy - 8, cx, cy + 48);
    ctx.quadraticCurveTo(cx - 42, cy - 8, cx, cy - 48);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(180,180,180,0.8)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 36);
    ctx.lineTo(cx, cy + 42);
    ctx.stroke();
  }

  // 6: lasca de madeira angular
  {
    const [cx, cy] = centro(2, 1);
    ctx.fillStyle = '#f0f0f0';
    ctx.beginPath();
    ctx.moveTo(cx - 44, cy - 12);
    ctx.lineTo(cx + 32, cy - 26);
    ctx.lineTo(cx + 48, cy + 4);
    ctx.lineTo(cx - 18, cy + 26);
    ctx.lineTo(cx - 46, cy + 12);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(160,160,160,0.65)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 34, cy - 2);
    ctx.lineTo(cx + 32, cy - 8);
    ctx.moveTo(cx - 24, cy + 12);
    ctx.lineTo(cx + 26, cy + 6);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.flipY = false;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  _atlasFaiscas = tex;
  return _atlasFaiscas;
}

const TIPO_PARA_INFO = {
  // celula (0..6), aditivo (0 ou 1), modo3D (0 = billboard, 1 = gira em 3D)
  brilho: [0, 1, 0],
  estrela: [1, 1, 0],
  fumaca: [2, 0, 0],
  gota: [3, 0, 0],
  confete: [4, 0, 1],
  folha: [5, 0, 1],
  lasca: [6, 0, 1],
};

// Fita dourada dinamica de rastro (para o giro ou qualquer alvo)
export function rastro(alvo, cena = null) {
  const N = 18;
  const largBase = 0.28;
  const posicoes = new Float32Array(N * 2 * 3);
  const uvs = new Float32Array(N * 2 * 2);
  const indices = [];

  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    uvs[i * 4] = t;
    uvs[i * 4 + 1] = 0;
    uvs[i * 4 + 2] = t;
    uvs[i * 4 + 3] = 1;
    if (i < N - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  const attrPos = new THREE.BufferAttribute(posicoes, 3);
  attrPos.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', attrPos);
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uNebDen: { value: clima.den },
      uOpacidade: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vDist;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vDist = length(mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNebDen;
      uniform float uOpacidade;
      varying vec2 vUv;
      varying float vDist;
      void main() {
        float borda = 1.0 - abs(vUv.y * 2.0 - 1.0);
        float perfil = pow(max(0.0, borda), 1.4);
        float cauda = pow(max(0.0, 1.0 - vUv.x), 1.5);
        float alpha = perfil * cauda * uOpacidade;
        if (alpha < 0.005) discard;
        // Cor linear dourada luminosa com atenuacao de neblina para aditivo
        vec3 cor = mix(vec3(1.15, 0.55, 0.06), vec3(1.9, 1.55, 0.65), perfil);
        float fNeb = 1.0 - exp(-uNebDen * uNebDen * vDist * vDist);
        cor *= alpha * (1.0 - fNeb);
        gl_FragColor = vec4(cor, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const malha = new THREE.Mesh(geo, mat);
  malha.frustumCulled = false;
  malha.visible = false;
  if (cena) cena.add(malha);

  const histX = new Float32Array(N);
  const histY = new Float32Array(N);
  const histZ = new Float32Array(N);
  let inicializado = false;
  let angOrbita = 0;
  let opacidade = 0;

  const lerPosAlvo = (out) => {
    if (!alvo) return false;
    if (alvo.isVector3) {
      out.copy(alvo);
      return true;
    }
    if (alvo.position && alvo.position.isVector3) {
      out.copy(alvo.position);
      return true;
    }
    if (alvo.pos && alvo.pos.isVector3) {
      out.copy(alvo.pos);
      return true;
    }
    return false;
  };

  const limpar = () => {
    inicializado = false;
    opacidade = 0;
    malha.visible = false;
  };

  const atualizar = (dt, forcarAtivo = undefined) => {
    mat.uniforms.uNebDen.value = clima.den;
    if (!lerPosAlvo(_vTmp1)) {
      malha.visible = false;
      return;
    }
    const ativo = forcarAtivo !== undefined
      ? Boolean(forcarAtivo)
      : (alvo && typeof alvo.girando === 'boolean' ? alvo.girando : true);

    if (ativo) {
      opacidade = Math.min(1, opacidade + dt * 14);
      angOrbita += dt * 22;
      // Ponto na borda do giro em volta do personagem
      const ox = Math.cos(angOrbita) * 0.72;
      const oz = Math.sin(angOrbita) * 0.72;
      const hx = _vTmp1.x + ox;
      const hy = _vTmp1.y + 0.82;
      const hz = _vTmp1.z + oz;

      if (!inicializado) {
        for (let i = 0; i < N; i++) {
          histX[i] = hx;
          histY[i] = hy;
          histZ[i] = hz;
        }
        inicializado = true;
      } else {
        for (let i = N - 1; i > 0; i--) {
          histX[i] = histX[i - 1];
          histY[i] = histY[i - 1];
          histZ[i] = histZ[i - 1];
        }
        histX[0] = hx;
        histY[0] = hy;
        histZ[0] = hz;
      }
    } else {
      opacidade = Math.max(0, opacidade - dt * 8);
      if (opacidade <= 0.005) {
        inicializado = false;
        malha.visible = false;
        return;
      }
    }

    malha.visible = true;
    mat.uniforms.uOpacidade.value = opacidade;

    for (let i = 0; i < N; i++) {
      const t = i / (N - 1);
      const meiaLarg = largBase * (1 - t * 0.82);
      const idxV = i * 6;
      posicoes[idxV] = histX[i];
      posicoes[idxV + 1] = histY[i] - meiaLarg;
      posicoes[idxV + 2] = histZ[i];
      posicoes[idxV + 3] = histX[i];
      posicoes[idxV + 4] = histY[i] + meiaLarg;
      posicoes[idxV + 5] = histZ[i];
    }
    attrPos.needsUpdate = true;
  };

  const remover = () => {
    if (malha.parent) malha.parent.remove(malha);
    geo.dispose();
    mat.dispose();
  };

  return { malha, atualizar, limpar, remover };
}

export function criarFaiscas(cena, max = 600) {
  const capacidade = Math.max(32, Math.floor(max));
  const atlas = obterAtlasFaiscas();

  // Um unico InstancedMesh de quads com blending unificado (normal + aditivo sem segundo draw call)
  const geoBase = new THREE.PlaneGeometry(1, 1);

  const bufPosTam = new Float32Array(capacidade * 4); // x, y, z, tam
  const bufCorModo = new Float32Array(capacidade * 4); // r, g, b (linear), modo (0..3)
  const bufRotCel = new Float32Array(capacidade * 4); // rotZ, rotX, celula, alfa

  const attrPosTam = new THREE.InstancedBufferAttribute(bufPosTam, 4);
  const attrCorModo = new THREE.InstancedBufferAttribute(bufCorModo, 4);
  const attrRotCel = new THREE.InstancedBufferAttribute(bufRotCel, 4);
  attrPosTam.setUsage(THREE.DynamicDrawUsage);
  attrCorModo.setUsage(THREE.DynamicDrawUsage);
  attrRotCel.setUsage(THREE.DynamicDrawUsage);

  geoBase.setAttribute('aPosTam', attrPosTam);
  geoBase.setAttribute('aCorModo', attrCorModo);
  geoBase.setAttribute('aRotCel', attrRotCel);

  const matFaiscas = new THREE.ShaderMaterial({
    uniforms: {
      uAtlas: { value: atlas },
      uNebCor: { value: clima.neb },
      uNebDen: { value: clima.den },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aPosTam;
      attribute vec4 aCorModo;
      attribute vec4 aRotCel;

      varying vec2 vUv;
      varying vec3 vCor;
      varying float vAditivo;
      varying float vAlfa;
      varying float vDist;

      void main() {
        float tam = aPosTam.w;
        if (tam <= 0.0001) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vUv = vec2(0.0);
          vCor = vec3(0.0);
          vAditivo = 0.0;
          vAlfa = 0.0;
          vDist = 0.0;
          return;
        }

        // Decodifica celula do atlas 4x2
        float cel = floor(aRotCel.z + 0.5);
        float col = mod(cel, 4.0);
        float lin = floor(cel * 0.25);
        vUv = vec2((col + uv.x) * 0.25, (lin + (1.0 - uv.y)) * 0.5);

        vCor = aCorModo.rgb;
        float modo = aCorModo.w;
        vAditivo = step(0.5, mod(modo, 2.0));
        float modo3D = step(1.5, modo);
        vAlfa = aRotCel.w;

        float cz = cos(aRotCel.x);
        float sz = sin(aRotCel.x);

        vec4 mvPos;
        if (modo3D > 0.5) {
          // Quad girando em 3D (confete, folha, lasca)
          vec3 p = vec3(position.x * tam, position.y * tam, 0.0);
          // Rotacao em Z
          vec3 p1 = vec3(p.x * cz - p.y * sz, p.x * sz + p.y * cz, p.z);
          // Tombamento em X e Y
          float cx = cos(aRotCel.y);
          float sx = sin(aRotCel.y);
          vec3 p2 = vec3(p1.x, p1.y * cx - p1.z * sx, p1.y * sx + p1.z * cx);
          float cy = cos(aRotCel.x * 0.7 + aRotCel.y * 0.5);
          float sy = sin(aRotCel.x * 0.7 + aRotCel.y * 0.5);
          vec3 p3 = vec3(p2.x * cy + p2.z * sy, p2.y, -p2.x * sy + p2.z * cy);
          mvPos = modelViewMatrix * vec4(aPosTam.xyz + p3, 1.0);
        } else {
          // Quad voltado a camera em espaco de visao
          vec2 p = vec2(
            position.x * cz - position.y * sz,
            position.x * sz + position.y * cz
          ) * tam;
          mvPos = modelViewMatrix * vec4(aPosTam.xyz, 1.0);
          mvPos.xy += p;
        }

        vDist = length(mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAtlas;
      uniform vec3 uNebCor;
      uniform float uNebDen;

      varying vec2 vUv;
      varying vec3 vCor;
      varying float vAditivo;
      varying float vAlfa;
      varying float vDist;

      void main() {
        vec4 tex = texture2D(uAtlas, vUv);
        float a = tex.a * vAlfa;
        if (a < 0.01) discard;

        float fNeb = 1.0 - exp(-uNebDen * uNebDen * vDist * vDist);
        vec3 corLinear = vCor * tex.rgb;

        if (vAditivo > 0.5) {
          // Aditivo puro em premultiplied alpha (alpha=0 soma sem escurecer o fundo)
          vec3 brilho = corLinear * (a * 1.55 * (1.0 - fNeb));
          gl_FragColor = vec4(brilho, 0.0);
        } else {
          // Alpha blending normal com neblina exp2
          vec3 finalCor = mix(corLinear, uNebCor, fNeb);
          gl_FragColor = vec4(finalCor * a, a);
        }
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendEquation: THREE.AddEquation,
  });

  const malha = new THREE.InstancedMesh(geoBase, matFaiscas, capacidade);
  malha.frustumCulled = false;
  cena.add(malha);

  // Arrays paralelos de estado fisico das particulas (zero objetos no laco)
  const ativa = new Uint8Array(capacidade);
  const px = new Float32Array(capacidade);
  const py = new Float32Array(capacidade);
  const pz = new Float32Array(capacidade);
  const vx = new Float32Array(capacidade);
  const vy = new Float32Array(capacidade);
  const vz = new Float32Array(capacidade);
  const gravP = new Float32Array(capacidade);
  const vidaP = new Float32Array(capacidade);
  const vidaMaxP = new Float32Array(capacidade);
  const tamBase = new Float32Array(capacidade);
  const rotZ = new Float32Array(capacidade);
  const rotX = new Float32Array(capacidade);
  const vRotZ = new Float32Array(capacidade);
  const vRotX = new Float32Array(capacidade);
  const rIni = new Float32Array(capacidade);
  const gIni = new Float32Array(capacidade);
  const bIni = new Float32Array(capacidade);
  const rFim = new Float32Array(capacidade);
  const gFim = new Float32Array(capacidade);
  const bFim = new Float32Array(capacidade);
  const celulaP = new Float32Array(capacidade);
  const modoP = new Float32Array(capacidade);
  const arrastoP = new Float32Array(capacidade);

  let cursor = 0;

  // Pool de aneis de onda de choque no chao (16 simultaneos, 1 draw call)
  const MAX_ANEIS = 16;
  const geoAnelBase = new THREE.PlaneGeometry(2, 2);
  geoAnelBase.rotateX(-Math.PI * 0.5);

  const bufAnelPos = new Float32Array(MAX_ANEIS * 4); // x, y, z, raioAtual
  const bufAnelCor = new Float32Array(MAX_ANEIS * 4); // r, g, b, progresso(0..1)
  const attrAnelPos = new THREE.InstancedBufferAttribute(bufAnelPos, 4);
  const attrAnelCor = new THREE.InstancedBufferAttribute(bufAnelCor, 4);
  attrAnelPos.setUsage(THREE.DynamicDrawUsage);
  attrAnelCor.setUsage(THREE.DynamicDrawUsage);
  geoAnelBase.setAttribute('aAnelPos', attrAnelPos);
  geoAnelBase.setAttribute('aAnelCor', attrAnelCor);

  const matAnel = new THREE.ShaderMaterial({
    uniforms: {
      uNebDen: { value: clima.den },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aAnelPos;
      attribute vec4 aAnelCor;
      varying vec2 vUv;
      varying vec3 vCor;
      varying float vProg;
      varying float vDist;
      void main() {
        float r = aAnelPos.w;
        if (r <= 0.0001) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vUv = vec2(0.0);
          vCor = vec3(0.0);
          vProg = 1.0;
          vDist = 0.0;
          return;
        }
        vUv = uv * 2.0 - 1.0;
        vCor = aAnelCor.rgb;
        vProg = aAnelCor.w;
        vec3 posMundo = aAnelPos.xyz + vec3(position.x * r, 0.0, position.z * r);
        vec4 mv = modelViewMatrix * vec4(posMundo, 1.0);
        vDist = length(mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNebDen;
      varying vec2 vUv;
      varying vec3 vCor;
      varying float vProg;
      varying float vDist;
      void main() {
        float d = length(vUv);
        if (d > 1.0) discard;
        // Anel principal fino + segundo anel interno suave
        float esp = mix(0.22, 0.07, vProg);
        float a1 = smoothstep(1.0, 1.0 - esp * 0.5, d) * smoothstep(1.0 - esp * 1.8, 1.0 - esp * 0.45, d);
        float a2 = smoothstep(0.76, 0.68, d) * smoothstep(0.52, 0.66, d) * 0.35;
        float fade = (1.0 - vProg) * (1.0 - vProg);
        float intensidade = (a1 + a2) * fade * 1.65;
        if (intensidade < 0.005) discard;
        float fNeb = 1.0 - exp(-uNebDen * uNebDen * vDist * vDist);
        vec3 cor = vCor * intensidade * (1.0 - fNeb);
        gl_FragColor = vec4(cor, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const malhaAneis = new THREE.InstancedMesh(geoAnelBase, matAnel, MAX_ANEIS);
  malhaAneis.frustumCulled = false;
  malhaAneis.renderOrder = 2;
  cena.add(malhaAneis);

  const anelAtivo = new Uint8Array(MAX_ANEIS);
  const anelX = new Float32Array(MAX_ANEIS);
  const anelY = new Float32Array(MAX_ANEIS);
  const anelZ = new Float32Array(MAX_ANEIS);
  const anelRaioMax = new Float32Array(MAX_ANEIS);
  const anelVida = new Float32Array(MAX_ANEIS);
  const anelVidaMax = new Float32Array(MAX_ANEIS);
  const anelR = new Float32Array(MAX_ANEIS);
  const anelG = new Float32Array(MAX_ANEIS);
  const anelB = new Float32Array(MAX_ANEIS);
  let cursorAnel = 0;

  // Lista de rastros criados via faiscas.rastro(alvo)
  const rastros = [];

  function emitir(opcoes) {
    if (!opcoes) return;
    const x = opcoes.x || 0;
    const y = opcoes.y || 0;
    const z = opcoes.z || 0;
    const n = Math.max(1, Math.min(capacidade, Math.floor(opcoes.n || 1)));
    const vel = opcoes.vel !== undefined ? opcoes.vel : 3.5;
    const vida = opcoes.vida !== undefined ? opcoes.vida : 0.6;
    const tam = opcoes.tam !== undefined ? opcoes.tam : 0.26;
    const grav = opcoes.grav !== undefined ? opcoes.grav : 12;
    const tipo = opcoes.tipo || 'brilho';
    const info = TIPO_PARA_INFO[tipo] || TIPO_PARA_INFO.brilho;
    const cel = info[0];
    const aditivo = info[1];
    const modo3D = info[2];
    const modoCod = aditivo + modo3D * 2;

    _corTmp.set(opcoes.cor !== undefined ? opcoes.cor : 0xffffff);
    _corTmp2.set(opcoes.cor2 !== undefined ? opcoes.cor2 : _corTmp);

    const ehFumaca = tipo === 'fumaca';
    const ehFolha = tipo === 'folha';
    const ehConfete = tipo === 'confete';

    for (let k = 0; k < n; k++) {
      const i = cursor;
      cursor = (cursor + 1) % capacidade;

      ativa[i] = 1;
      const espalha = ehFumaca ? 0.25 : 0.16;
      px[i] = x + (Math.random() - 0.5) * espalha;
      py[i] = y + (Math.random() - 0.5) * espalha;
      pz[i] = z + (Math.random() - 0.5) * espalha;

      const ang = Math.random() * Math.PI * 2;
      const elev = ehFumaca
        ? (0.25 + Math.random() * 0.6)
        : (0.2 + Math.random() * 0.95);
      const spd = vel * (0.45 + Math.random() * 0.75);

      vx[i] = Math.cos(ang) * spd * (ehFumaca ? 0.55 : 0.82);
      vy[i] = spd * elev;
      vz[i] = Math.sin(ang) * spd * (ehFumaca ? 0.55 : 0.82);

      gravP[i] = grav;
      const vTot = vida * (0.76 + Math.random() * 0.44);
      vidaP[i] = vTot;
      vidaMaxP[i] = Math.max(0.02, vTot);
      tamBase[i] = tam * (0.75 + Math.random() * 0.55);

      rotZ[i] = Math.random() * Math.PI * 2;
      rotX[i] = Math.random() * Math.PI * 2;
      vRotZ[i] = (Math.random() - 0.5) * (modo3D ? 11.0 : 3.6);
      vRotX[i] = (Math.random() - 0.5) * (modo3D ? 9.5 : 0.0);

      // Mistura sutil entre cor e cor2 na emissao
      const mCor = Math.random();
      rIni[i] = _corTmp.r + (_corTmp2.r - _corTmp.r) * mCor;
      gIni[i] = _corTmp.g + (_corTmp2.g - _corTmp.g) * mCor;
      bIni[i] = _corTmp.b + (_corTmp2.b - _corTmp.b) * mCor;

      rFim[i] = _corTmp2.r;
      gFim[i] = _corTmp2.g;
      bFim[i] = _corTmp2.b;

      celulaP[i] = cel;
      modoP[i] = modoCod;
      arrastoP[i] = ehFumaca ? 2.4 : (ehConfete || ehFolha ? 1.8 : 0.45);
    }
  }

  function anel(x, y, z, raio = 2.0, cor = 0xffe29a, vida = 0.5) {
    const i = cursorAnel;
    cursorAnel = (cursorAnel + 1) % MAX_ANEIS;
    anelAtivo[i] = 1;
    anelX[i] = x;
    anelY[i] = y;
    anelZ[i] = z;
    anelRaioMax[i] = Math.max(0.2, raio);
    const v = Math.max(0.05, vida);
    anelVida[i] = v;
    anelVidaMax[i] = v;
    _corTmp.set(cor);
    anelR[i] = _corTmp.r;
    anelG[i] = _corTmp.g;
    anelB[i] = _corTmp.b;
  }

  function criarRastroNaCena(alvo) {
    const r = rastro(alvo, cena);
    rastros.push(r);
    return r;
  }

  function limpar() {
    for (let i = 0; i < capacidade; i++) {
      ativa[i] = 0;
      bufPosTam[i * 4 + 3] = 0;
    }
    attrPosTam.needsUpdate = true;

    for (let i = 0; i < MAX_ANEIS; i++) {
      anelAtivo[i] = 0;
      bufAnelPos[i * 4 + 3] = 0;
    }
    attrAnelPos.needsUpdate = true;

    for (let i = 0; i < rastros.length; i++) {
      rastros[i].limpar();
    }
  }

  function atualizar(dt) {
    matFaiscas.uniforms.uNebDen.value = clima.den;
    matAnel.uniforms.uNebDen.value = clima.den;

    let mudouP = false;
    for (let i = 0; i < capacidade; i++) {
      if (!ativa[i]) continue;
      mudouP = true;
      vidaP[i] -= dt;
      const i4 = i * 4;

      if (vidaP[i] <= 0) {
        ativa[i] = 0;
        bufPosTam[i4 + 3] = 0;
        continue;
      }

      const arr = Math.max(0, 1 - arrastoP[i] * dt);
      vx[i] *= arr;
      vz[i] *= arr;
      vy[i] = vy[i] * arr - gravP[i] * dt;

      // Folhas e confetes flutuam de um lado para outro ao cair
      const cel = celulaP[i];
      if (cel === 4 || cel === 5) {
        vx[i] += Math.sin(rotZ[i] * 2.0) * 1.4 * dt;
      }

      px[i] += vx[i] * dt;
      py[i] += vy[i] * dt;
      pz[i] += vz[i] * dt;

      rotZ[i] += vRotZ[i] * dt;
      rotX[i] += vRotX[i] * dt;

      const frac = 1 - vidaP[i] / vidaMaxP[i]; // 0 -> 1
      const inv = 1 - frac;

      // Escala e alfa variam conforme o tipo
      let esc = tamBase[i];
      let alfa = inv;
      if (cel === 2) {
        // Fumaca expande e dissolve suavemente
        esc = tamBase[i] * (0.55 + frac * 1.35);
        alfa = Math.sin(Math.min(1, frac * 4) * Math.PI * 0.5) * inv * 0.65;
      } else if (cel === 0 || cel === 1) {
        // Brilho e estrela pulsam rapido no comeco e afinam no fim
        esc = tamBase[i] * (0.35 + 0.85 * Math.sin(Math.min(1, frac * 3.5) * Math.PI * 0.5) * inv);
        alfa = inv * inv;
      } else {
        // Gotas, lascas, confete e folhas diminuem suavemente no terco final
        esc = tamBase[i] * (frac > 0.65 ? (1 - (frac - 0.65) / 0.35) : 1.0);
        alfa = frac > 0.72 ? (1 - (frac - 0.72) / 0.28) : 1.0;
      }

      bufPosTam[i4] = px[i];
      bufPosTam[i4 + 1] = py[i];
      bufPosTam[i4 + 2] = pz[i];
      bufPosTam[i4 + 3] = esc;

      bufCorModo[i4] = rIni[i] + (rFim[i] - rIni[i]) * frac;
      bufCorModo[i4 + 1] = gIni[i] + (gFim[i] - gIni[i]) * frac;
      bufCorModo[i4 + 2] = bIni[i] + (bFim[i] - bIni[i]) * frac;
      bufCorModo[i4 + 3] = modoP[i];

      bufRotCel[i4] = rotZ[i];
      bufRotCel[i4 + 1] = rotX[i];
      bufRotCel[i4 + 2] = cel;
      bufRotCel[i4 + 3] = alfa;
    }

    if (mudouP) {
      attrPosTam.needsUpdate = true;
      attrCorModo.needsUpdate = true;
      attrRotCel.needsUpdate = true;
    }

    // Atualiza aneis de choque no chao
    let mudouA = false;
    for (let i = 0; i < MAX_ANEIS; i++) {
      if (!anelAtivo[i]) continue;
      mudouA = true;
      anelVida[i] -= dt;
      const i4 = i * 4;
      if (anelVida[i] <= 0) {
        anelAtivo[i] = 0;
        bufAnelPos[i4 + 3] = 0;
        continue;
      }
      const prog = 1 - anelVida[i] / anelVidaMax[i];
      const ease = 1 - Math.pow(1 - prog, 3);
      bufAnelPos[i4] = anelX[i];
      bufAnelPos[i4 + 1] = anelY[i];
      bufAnelPos[i4 + 2] = anelZ[i];
      bufAnelPos[i4 + 3] = anelRaioMax[i] * (0.15 + 0.85 * ease);

      bufAnelCor[i4] = anelR[i];
      bufAnelCor[i4 + 1] = anelG[i];
      bufAnelCor[i4 + 2] = anelB[i];
      bufAnelCor[i4 + 3] = prog;
    }

    if (mudouA) {
      attrAnelPos.needsUpdate = true;
      attrAnelCor.needsUpdate = true;
    }

    // Atualiza rastros registrados
    for (let i = 0; i < rastros.length; i++) {
      rastros[i].atualizar(dt);
    }
  }

  return { emitir, atualizar, anel, rastro: criarRastroNaCena, limpar };
}
