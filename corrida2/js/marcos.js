// Construcoes autorais e marcos tematicos das zonas da fase.
// Exporta criarMarcos(tex) -> { itens: [{ s, objeto }], atualizar(t, s) }.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Y_CHOCOLATE, cx, gy, segEm } from './trajeto.js';
import { clima, SOL_DIR } from './zonas.js';
import { alturaTerreno } from './terreno.js';

// Gerador pseudoaleatorio deterministico (Mulberry32)
function criarRng(semente) {
  let a = semente >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const COR_TEMP = new THREE.Color();
const MAT_TEMP = new THREE.Matrix4();
const POS_TEMP = new THREE.Vector3();
const QUAT_TEMP = new THREE.Quaternion();
const ESC_TEMP = new THREE.Vector3();
const EULER_TEMP = new THREE.Euler();

// Normaliza atributos para permitir mergeGeometries sem falhas
function prepararGeo(geo, corHex) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  geo.dispose();

  if (!g.attributes.normal) {
    g.computeVertexNormals();
  }

  const pos = g.attributes.position;
  if (!g.attributes.uv) {
    const uvs = new Float32Array(pos.count * 2);
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }

  // Remove atributos excedentes para manter esquema identico no lote
  const manter = new Set(['position', 'normal', 'uv']);
  if (corHex !== undefined && corHex !== null) {
    manter.add('color');
    COR_TEMP.set(corHex);
    const cores = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      cores[i * 3] = COR_TEMP.r;
      cores[i * 3 + 1] = COR_TEMP.g;
      cores[i * 3 + 2] = COR_TEMP.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cores, 3));
  }

  for (const nome of Object.keys(g.attributes)) {
    if (!manter.has(nome)) {
      g.deleteAttribute(nome);
    }
  }
  return g;
}

// Aplica transformacao de posicao, rotacao e escala diretamente na geometria
function transformarGeo(geo, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  POS_TEMP.set(x, y, z);
  EULER_TEMP.set(rx, ry, rz);
  QUAT_TEMP.setFromEuler(EULER_TEMP);
  ESC_TEMP.set(sx, sy, sz);
  MAT_TEMP.compose(POS_TEMP, QUAT_TEMP, ESC_TEMP);
  geo.applyMatrix4(MAT_TEMP);
  return geo;
}

// Acumulador de geometrias agrupadas por material para garantir poucos desenhos por marco
function criarLote() {
  const baldes = new Map();

  function add(mat, geo, corHex) {
    if (!geo || !mat) return;
    const usaCor = Boolean(mat.vertexColors);
    const g = prepararGeo(geo, usaCor ? (corHex !== undefined ? corHex : 0xffffff) : null);
    let lista = baldes.get(mat);
    if (!lista) {
      lista = [];
      baldes.set(mat, lista);
    }
    lista.push(g);
  }

  function construir(opcoes = {}) {
    const grupo = new THREE.Group();
    const sombraPadrao = opcoes.castShadow !== undefined ? opcoes.castShadow : true;
    const recebePadrao = opcoes.receiveShadow !== undefined ? opcoes.receiveShadow : true;
    const semCastSet = opcoes.semCast || null;
    const semReceiveSet = opcoes.semReceive || null;

    for (const [mat, lista] of baldes.entries()) {
      if (lista.length === 0) continue;
      const unida = mergeGeometries(lista, false);
      for (const g of lista) g.dispose();
      if (!unida) continue;
      const malha = new THREE.Mesh(unida, mat);
      malha.castShadow = semCastSet && semCastSet.has(mat) ? false : sombraPadrao;
      malha.receiveShadow = semReceiveSet && semReceiveSet.has(mat) ? false : recebePadrao;
      grupo.add(malha);
    }
    baldes.clear();
    return grupo;
  }

  return { add, construir };
}

// Gera mapa de normais (espaco tangente) a partir de um canvas em escala de cinza
function gerarNormalMap(canvasAltura, forca = 2.5) {
  const w = canvasAltura.width;
  const h = canvasAltura.height;
  const ctxA = canvasAltura.getContext('2d');
  const dados = ctxA.getImageData(0, 0, w, h).data;

  const canvasN = document.createElement('canvas');
  canvasN.width = w;
  canvasN.height = h;
  const ctxN = canvasN.getContext('2d');
  const imgN = ctxN.createImageData(w, h);
  const out = imgN.data;

  const amostra = (x, y) => {
    const xx = ((x % w) + w) % w;
    const yy = ((y % h) + h) % h;
    return dados[(yy * w + xx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const e = amostra(x - 1, y);
      const d = amostra(x + 1, y);
      const c = amostra(x, y - 1);
      const b = amostra(x, y + 1);
      const dx = (e - d) * forca;
      const dy = (c - b) * forca;
      const dz = 1.0;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);
      const i = (y * w + x) * 4;
      out[i] = Math.round((dx * inv * 0.5 + 0.5) * 255);
      out[i + 1] = Math.round((dy * inv * 0.5 + 0.5) * 255);
      out[i + 2] = Math.round((dz * inv * 0.5 + 0.5) * 255);
      out[i + 3] = 255;
    }
  }
  ctxN.putImageData(imgN, 0, 0);

  const textura = new THREE.CanvasTexture(canvasN);
  textura.wrapS = THREE.RepeatWrapping;
  textura.wrapT = THREE.RepeatWrapping;
  textura.colorSpace = THREE.NoColorSpace;
  return textura;
}

// Textura da placa do portico "TERRA MAGICA FLORYBAL"
function criarTexturaPlaca() {
  const w = 1024;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // Fundo madeira quente com tabuas
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#6e3b1b');
  grad.addColorStop(0.5, '#542a12');
  grad.addColorStop(1, '#3e1e0c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Veios e divisoes de tabuas
  ctx.strokeStyle = 'rgba(28, 12, 4, 0.55)';
  ctx.lineWidth = 4;
  for (let y = 64; y < h; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  const rng = criarRng(901);
  for (let i = 0; i < 80; i++) {
    const yy = rng() * h;
    ctx.strokeStyle = rng() > 0.5 ? 'rgba(130, 74, 34, 0.22)' : 'rgba(25, 10, 3, 0.2)';
    ctx.lineWidth = 1.5 + rng() * 3;
    ctx.beginPath();
    ctx.moveTo(0, yy);
    ctx.bezierCurveTo(w * 0.33, yy + (rng() - 0.5) * 14, w * 0.66, yy + (rng() - 0.5) * 14, w, yy);
    ctx.stroke();
  }

  // Moldura interna dourada entalhada
  ctx.strokeStyle = '#d99a32';
  ctx.lineWidth = 10;
  ctx.strokeRect(18, 18, w - 36, h - 36);
  ctx.strokeStyle = '#311507';
  ctx.lineWidth = 4;
  ctx.strokeRect(27, 27, w - 54, h - 54);

  // Pregos dourados nos quatro cantos
  const cantos = [[42, 42], [w - 42, 42], [42, h - 42], [w - 42, h - 42]];
  for (const [px, py] of cantos) {
    ctx.fillStyle = '#331506';
    ctx.beginPath();
    ctx.arc(px + 2, py + 3, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f2be4b';
    ctx.beginPath();
    ctx.arc(px, py, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff1b8';
    ctx.beginPath();
    ctx.arc(px - 2.5, py - 2.5, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ornamentos de estrela de cacau nas laterais
  const desenharEstrela = (cxp, cyp, rExt, rInt) => {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const ang = (i * Math.PI) / 5 - Math.PI / 2;
      const r = i % 2 === 0 ? rExt : rInt;
      const x = cxp + Math.cos(ang) * r;
      const y = cyp + Math.sin(ang) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = '#f5be42';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#3a1908';
    ctx.stroke();
  };
  desenharEstrela(96, h * 0.54, 26, 12);
  desenharEstrela(w - 96, h * 0.54, 26, 12);

  // Texto principal bem legivel
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Linha 1: TERRA MAGICA
  ctx.font = '900 54px "Trebuchet MS", "Arial Black", sans-serif';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 11;
  ctx.strokeStyle = '#2a1105';
  ctx.strokeText('TERRA MÁGICA', w / 2, 86);
  const g1 = ctx.createLinearGradient(0, 54, 0, 112);
  g1.addColorStop(0, '#fff7cf');
  g1.addColorStop(1, '#f4b63d');
  ctx.fillStyle = g1;
  ctx.fillText('TERRA MÁGICA', w / 2, 86);

  // Linha 2: FLORYBAL
  ctx.font = '900 96px "Trebuchet MS", "Arial Black", sans-serif';
  ctx.lineWidth = 16;
  ctx.strokeStyle = '#240d04';
  ctx.strokeText('FLORYBAL', w / 2, 174);
  const g2 = ctx.createLinearGradient(0, 128, 0, 218);
  g2.addColorStop(0, '#fff4b8');
  g2.addColorStop(0.55, '#ffd04d');
  g2.addColorStop(1, '#d87d1a');
  ctx.fillStyle = g2;
  ctx.fillText('FLORYBAL', w / 2, 174);

  const textura = new THREE.CanvasTexture(c);
  textura.colorSpace = THREE.SRGBColorSpace;
  textura.anisotropy = 4;
  return textura;
}

// Textura quadriculada de wafer com relevo
function criarTexturasWafer() {
  const tam = 256;
  const corC = document.createElement('canvas');
  corC.width = tam;
  corC.height = tam;
  const ctxC = corC.getContext('2d');

  const altC = document.createElement('canvas');
  altC.width = tam;
  altC.height = tam;
  const ctxA = altC.getContext('2d');

  ctxC.fillStyle = '#d49546';
  ctxC.fillRect(0, 0, tam, tam);
  ctxA.fillStyle = '#404040';
  ctxA.fillRect(0, 0, tam, tam);

  const cel = 32;
  for (let y = 0; y < tam; y += cel) {
    for (let x = 0; x < tam; x += cel) {
      // Borda elevada do quadriculado
      ctxC.fillStyle = '#e8b366';
      ctxC.fillRect(x, y, cel, 6);
      ctxC.fillRect(x, y, 6, cel);
      // Fundo afundado levemente tostado
      ctxC.fillStyle = '#b4712a';
      ctxC.fillRect(x + 7, y + 7, cel - 10, cel - 10);
      ctxC.fillStyle = '#c9873c';
      ctxC.fillRect(x + 9, y + 9, cel - 14, cel - 14);

      // Mapa de altura correspondente
      ctxA.fillStyle = '#f0f0f0';
      ctxA.fillRect(x, y, cel, 7);
      ctxA.fillRect(x, y, 7, cel);
      ctxA.fillStyle = '#2a2a2a';
      ctxA.fillRect(x + 8, y + 8, cel - 12, cel - 12);
    }
  }

  const map = new THREE.CanvasTexture(corC);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 2);
  map.colorSpace = THREE.SRGBColorSpace;

  const normalMap = gerarNormalMap(altC, 3.2);
  normalMap.repeat.set(2, 2);
  return { map, normalMap };
}

// Textura de corda trançada
function criarTexturasCorda() {
  const tam = 128;
  const corC = document.createElement('canvas');
  corC.width = tam;
  corC.height = tam;
  const ctxC = corC.getContext('2d');

  const altC = document.createElement('canvas');
  altC.width = tam;
  altC.height = tam;
  const ctxA = altC.getContext('2d');

  ctxC.fillStyle = '#b58b52';
  ctxC.fillRect(0, 0, tam, tam);
  ctxA.fillStyle = '#707070';
  ctxA.fillRect(0, 0, tam, tam);

  for (let i = -tam; i < tam * 2; i += 16) {
    ctxC.strokeStyle = '#d6b074';
    ctxC.lineWidth = 7;
    ctxC.beginPath();
    ctxC.moveTo(i, 0);
    ctxC.lineTo(i + tam, tam);
    ctxC.stroke();

    ctxC.strokeStyle = '#78562b';
    ctxC.lineWidth = 3;
    ctxC.beginPath();
    ctxC.moveTo(i + 5, 0);
    ctxC.lineTo(i + tam + 5, tam);
    ctxC.stroke();

    ctxA.strokeStyle = '#ebebeb';
    ctxA.lineWidth = 6;
    ctxA.beginPath();
    ctxA.moveTo(i, 0);
    ctxA.lineTo(i + tam, tam);
    ctxA.stroke();

    ctxA.strokeStyle = '#202020';
    ctxA.lineWidth = 3;
    ctxA.beginPath();
    ctxA.moveTo(i + 6, 0);
    ctxA.lineTo(i + tam + 6, tam);
    ctxA.stroke();
  }

  const map = new THREE.CanvasTexture(corC);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(6, 1);
  map.colorSpace = THREE.SRGBColorSpace;

  const normalMap = gerarNormalMap(altC, 2.8);
  normalMap.repeat.set(6, 1);
  return { map, normalMap };
}

// Textura de osso pre-historico marfim com fissuras suaves
function criarTexturasOsso() {
  const tam = 256;
  const corC = document.createElement('canvas');
  corC.width = tam;
  corC.height = tam;
  const ctxC = corC.getContext('2d');

  const altC = document.createElement('canvas');
  altC.width = tam;
  altC.height = tam;
  const ctxA = altC.getContext('2d');

  ctxC.fillStyle = '#e7dcc4';
  ctxC.fillRect(0, 0, tam, tam);
  ctxA.fillStyle = '#b0b0b0';
  ctxA.fillRect(0, 0, tam, tam);

  const rng = criarRng(512);
  for (let i = 0; i < 120; i++) {
    const x = rng() * tam;
    const y = rng() * tam;
    const r = 8 + rng() * 26;
    ctxC.fillStyle = rng() > 0.45 ? 'rgba(184, 160, 124, 0.22)' : 'rgba(255, 250, 238, 0.25)';
    ctxC.beginPath();
    ctxC.arc(x, y, r, 0, Math.PI * 2);
    ctxC.fill();
  }
  for (let i = 0; i < 45; i++) {
    const x = rng() * tam;
    const y = rng() * tam;
    const comp = 25 + rng() * 70;
    ctxC.strokeStyle = 'rgba(110, 88, 62, 0.28)';
    ctxC.lineWidth = 1.2 + rng() * 1.4;
    ctxC.beginPath();
    ctxC.moveTo(x, y);
    ctxC.lineTo(x + (rng() - 0.5) * 18, y + comp);
    ctxC.stroke();

    ctxA.strokeStyle = '#383838';
    ctxA.lineWidth = 2;
    ctxA.beginPath();
    ctxA.moveTo(x, y);
    ctxA.lineTo(x + (rng() - 0.5) * 18, y + comp);
    ctxA.stroke();
  }

  const map = new THREE.CanvasTexture(corC);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = gerarNormalMap(altC, 1.8);
  return { map, normalMap };
}

// Textura de casca de ovo de dinossauro salpicada
function criarTexturasOvo() {
  const tam = 256;
  const corC = document.createElement('canvas');
  corC.width = tam;
  corC.height = tam;
  const ctxC = corC.getContext('2d');

  const altC = document.createElement('canvas');
  altC.width = tam;
  altC.height = tam;
  const ctxA = altC.getContext('2d');

  ctxC.fillStyle = '#efe2c2';
  ctxC.fillRect(0, 0, tam, tam);
  ctxA.fillStyle = '#888888';
  ctxA.fillRect(0, 0, tam, tam);

  const rng = criarRng(777);
  const manchas = ['#5f8c54', '#c9783e', '#4b7e76', '#9a683a'];
  for (let i = 0; i < 75; i++) {
    const x = rng() * tam;
    const y = rng() * tam;
    const rx = 4 + rng() * 14;
    const ry = 4 + rng() * 11;
    const cor = manchas[Math.floor(rng() * manchas.length)];
    ctxC.fillStyle = cor;
    ctxC.globalAlpha = 0.58;
    ctxC.beginPath();
    ctxC.ellipse(x, y, rx, ry, rng() * Math.PI, 0, Math.PI * 2);
    ctxC.fill();

    ctxA.fillStyle = '#a5a5a5';
    ctxA.beginPath();
    ctxA.ellipse(x, y, rx * 0.8, ry * 0.8, 0, 0, Math.PI * 2);
    ctxA.fill();
  }
  ctxC.globalAlpha = 1;

  const map = new THREE.CanvasTexture(corC);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = gerarNormalMap(altC, 1.4);
  return { map, normalMap };
}

// Textura de piso radial ornamentado para a praca da chegada
function criarTexturasPraca() {
  const tam = 512;
  const corC = document.createElement('canvas');
  corC.width = tam;
  corC.height = tam;
  const ctxC = corC.getContext('2d');

  const altC = document.createElement('canvas');
  altC.width = tam;
  altC.height = tam;
  const ctxA = altC.getContext('2d');

  const cxp = tam / 2;
  const cyp = tam / 2;

  ctxC.fillStyle = '#c8aa7a';
  ctxC.fillRect(0, 0, tam, tam);
  ctxA.fillStyle = '#b0b0b0';
  ctxA.fillRect(0, 0, tam, tam);

  // Aneis concentricos de pedra e mosaico dourado
  const aneis = [
    { r: 248, cor: '#7d5636' },
    { r: 236, cor: '#d7be8f' },
    { r: 196, cor: '#c39e68' },
    { r: 184, cor: '#e3c78f' },
    { r: 132, cor: '#b98f55' },
    { r: 118, cor: '#e9cf96' },
    { r: 68, cor: '#8e572b' },
    { r: 58, cor: '#f0c65c' },
  ];
  for (const a of aneis) {
    ctxC.fillStyle = a.cor;
    ctxC.beginPath();
    ctxC.arc(cxp, cyp, a.r, 0, Math.PI * 2);
    ctxC.fill();

    ctxC.strokeStyle = '#5f4024';
    ctxC.lineWidth = 3;
    ctxC.stroke();

    ctxA.strokeStyle = '#303030';
    ctxA.lineWidth = 4;
    ctxA.beginPath();
    ctxA.arc(cxp, cyp, a.r, 0, Math.PI * 2);
    ctxA.stroke();
  }

  // Raios de ladrilhos
  for (let i = 0; i < 24; i++) {
    const ang = (i / 24) * Math.PI * 2;
    ctxC.strokeStyle = 'rgba(85, 56, 30, 0.55)';
    ctxC.lineWidth = 3;
    ctxC.beginPath();
    ctxC.moveTo(cxp + Math.cos(ang) * 68, cyp + Math.sin(ang) * 68);
    ctxC.lineTo(cxp + Math.cos(ang) * 236, cyp + Math.sin(ang) * 236);
    ctxC.stroke();

    ctxA.strokeStyle = '#3a3a3a';
    ctxA.lineWidth = 3;
    ctxA.beginPath();
    ctxA.moveTo(cxp + Math.cos(ang) * 68, cyp + Math.sin(ang) * 68);
    ctxA.lineTo(cxp + Math.cos(ang) * 236, cyp + Math.sin(ang) * 236);
    ctxA.stroke();
  }

  // Estrela central de 8 pontas
  ctxC.beginPath();
  for (let i = 0; i < 16; i++) {
    const ang = (i * Math.PI) / 8;
    const r = i % 2 === 0 ? 52 : 24;
    const x = cxp + Math.cos(ang) * r;
    const y = cyp + Math.sin(ang) * r;
    if (i === 0) ctxC.moveTo(x, y);
    else ctxC.lineTo(x, y);
  }
  ctxC.closePath();
  ctxC.fillStyle = '#fff0b2';
  ctxC.fill();
  ctxC.strokeStyle = '#734218';
  ctxC.lineWidth = 4;
  ctxC.stroke();

  const map = new THREE.CanvasTexture(corC);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const normalMap = gerarNormalMap(altC, 2.2);
  return { map, normalMap };
}

// Aplica ondulacao leve de vento em tecidos usando uv.y como fator de liberdade
function aplicarVentoTecido(mat, uTempo, intensidade = 0.14) {
  mat.customProgramCacheKey = () => `marcos-vento-${intensidade.toFixed(2)}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTempoVento = uTempo;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      uniform float uTempoVento;`
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float pesoVento = clamp(uv.y, 0.0, 1.0);
      float faseV = uTempoVento * 3.4 + position.x * 0.85 + position.z * 0.65;
      transformed.z += sin(faseV) * ${intensidade.toFixed(3)} * pesoVento;
      transformed.x += cos(faseV * 0.82) * ${(intensidade * 0.45).toFixed(3)} * pesoVento;`
    );
  };
}

// Geometria de flâmula triangular com uv.y = 0 no topo preso e 1 na ponta solta
function criarGeoFlamula(largura, altura) {
  const g = new THREE.BufferGeometry();
  const hw = largura * 0.5;
  const pos = new Float32Array([
    -hw, 0, 0,
    hw, 0, 0,
    0, -altura, 0,
  ]);
  const nor = new Float32Array([
    0, 0, 1,
    0, 0, 1,
    0, 0, 1,
  ]);
  const uv = new Float32Array([
    0, 0,
    1, 0,
    0.5, 1,
  ]);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

// Geometria de bandeira retangular subdividida presa na esquerda (uv.y = 0 no mastro, 1 na ponta)
function criarGeoBandeira(comp, alt) {
  const segX = 6;
  const segY = 2;
  const g = new THREE.PlaneGeometry(comp, alt, segX, segY);
  // Move origem para a borda esquerda (mastro) e usa uv.y como distancia do mastro
  g.translate(comp * 0.5, 0, 0);
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const t = Math.max(0, Math.min(1, px / comp));
    // Recorte leve em cauda de andorinha na ponta direita
    if (t > 0.82 && Math.abs(py) < alt * 0.25) {
      pos.setX(i, px - comp * 0.14);
    }
    uv.setXY(i, (py / alt) + 0.5, t);
  }
  g.computeVertexNormals();
  return g;
}

// Cria tubo com raio variavel ao longo de uma curva (para costelas, raizes, gotas)
function criarTuboAfilado(curva, segComp, segRad, raioFn) {
  const frames = curva.computeFrenetFrames(segComp, false);
  const pos = [];
  const nor = [];
  const uv = [];
  const idx = [];
  const P = new THREE.Vector3();
  const N = new THREE.Vector3();

  for (let i = 0; i <= segComp; i++) {
    const u = i / segComp;
    curva.getPointAt(u, P);
    const normal = frames.normals[i];
    const binormal = frames.binormals[i];
    const r = raioFn(u);

    for (let j = 0; j <= segRad; j++) {
      const v = (j / segRad) * Math.PI * 2;
      const cos = Math.cos(v);
      const sin = Math.sin(v);
      N.set(
        cos * normal.x + sin * binormal.x,
        cos * normal.y + sin * binormal.y,
        cos * normal.z + sin * binormal.z
      ).normalize();
      pos.push(P.x + r * N.x, P.y + r * N.y, P.z + r * N.z);
      nor.push(N.x, N.y, N.z);
      uv.push(u * 4, j / segRad);
    }
  }

  const passo = segRad + 1;
  for (let i = 0; i < segComp; i++) {
    for (let j = 0; j < segRad; j++) {
      const a = i * passo + j;
      const b = (i + 1) * passo + j;
      const c = (i + 1) * passo + (j + 1);
      const d = i * passo + (j + 1);
      idx.push(a, b, d, b, c, d);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

// Cria cristal hexagonal pontudo com origem na base
function criarGeoCristal(raio, altura) {
  const perfil = [
    new THREE.Vector2(raio * 0.82, 0),
    new THREE.Vector2(raio, altura * 0.25),
    new THREE.Vector2(raio * 0.92, altura * 0.72),
    new THREE.Vector2(0.01, altura),
  ];
  const g = new THREE.LatheGeometry(perfil, 6);
  g.computeVertexNormals();
  return g;
}

// Cria ovo de dinossauro (origem na base)
function criarGeoOvo(raio, altura) {
  const pts = [];
  const seg = 10;
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const ang = t * Math.PI;
    // Perfil ovoide mais largo embaixo e afilado no topo
    const r = Math.sin(ang) * raio * (1.08 - 0.32 * t);
    const y = (1 - Math.cos(ang)) * 0.5 * altura;
    pts.push(new THREE.Vector2(Math.max(0.004, r), y));
  }
  const g = new THREE.LatheGeometry(pts, 12);
  g.computeVertexNormals();
  return g;
}

// Cria geometria de cogumelo gigante (caule, chapeu, pintas)
function criarPartesCogumelo(altura, raioChapeu, curvatura) {
  // Caule
  const ptsCaule = [
    new THREE.Vector2(raioChapeu * 0.36, 0),
    new THREE.Vector2(raioChapeu * 0.28, altura * 0.22),
    new THREE.Vector2(raioChapeu * 0.19, altura * 0.6),
    new THREE.Vector2(raioChapeu * 0.26, altura * 0.8),
    new THREE.Vector2(raioChapeu * 0.21, altura * 0.96),
  ];
  const caule = new THREE.LatheGeometry(ptsCaule, 10);

  // Chapeu carnudo com aba
  const ptsChapeu = [
    new THREE.Vector2(raioChapeu * 0.16, altura * 0.86),
    new THREE.Vector2(raioChapeu * 0.88, altura * 0.88),
    new THREE.Vector2(raioChapeu * 1.04, altura * 0.95),
    new THREE.Vector2(raioChapeu * 0.94, altura * 1.12),
    new THREE.Vector2(raioChapeu * 0.62, altura * 1.3),
    new THREE.Vector2(raioChapeu * 0.22, altura * 1.39),
    new THREE.Vector2(0.01, altura * 1.42),
  ];
  const chapeu = new THREE.LatheGeometry(ptsChapeu, 14);

  // Aplica curvatura organica no caule e desloca o chapeu
  const pC = caule.attributes.position;
  for (let i = 0; i < pC.count; i++) {
    const py = pC.getY(i);
    const f = (py / altura) * (py / altura);
    pC.setX(i, pC.getX(i) + curvatura * f);
  }
  caule.computeVertexNormals();

  // Ondulacao na aba do chapeu + inclinacao natural
  const pCh = chapeu.attributes.position;
  for (let i = 0; i < pCh.count; i++) {
    const px = pCh.getX(i);
    const py = pCh.getY(i);
    const pz = pCh.getZ(i);
    const ang = Math.atan2(pz, px);
    const dist = Math.hypot(px, pz);
    const onda = Math.sin(ang * 5.0) * 0.08 * raioChapeu * (dist / raioChapeu);
    pCh.setY(i, py + onda);
  }
  transformarGeo(chapeu, curvatura, 0, 0, 0, 0, -curvatura * 0.22);
  chapeu.computeVertexNormals();

  // Pintas luminosas e anel de lamelas
  const pintas = [];
  const anel = new THREE.TorusGeometry(raioChapeu * 0.62, raioChapeu * 0.06, 6, 14);
  transformarGeo(anel, curvatura, altura * 0.88, 0, Math.PI / 2, 0, -curvatura * 0.22);
  pintas.push(anel);

  const qtdPintas = 7;
  for (let i = 0; i < qtdPintas; i++) {
    const ang = (i / qtdPintas) * Math.PI * 2 + 0.3;
    const rr = raioChapeu * (0.42 + (i % 2) * 0.26);
    const py = altura * (1.28 - (i % 2) * 0.14);
    const esf = new THREE.SphereGeometry(raioChapeu * (0.09 + (i % 3) * 0.02), 6, 5);
    transformarGeo(
      esf,
      curvatura + Math.cos(ang) * rr,
      py,
      Math.sin(ang) * rr,
      0, 0, 0,
      1.1, 0.55, 1.1
    );
    pintas.push(esf);
  }

  return { caule, chapeu, pintas };
}

// Cria ShaderMaterial linear com fog exp2 para o chocolate escorrendo das fontes
function criarMaterialChocolateFonte(uTempo) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTempo,
      uNebCor: { value: clima.neb },
      uNebDen: { value: clima.den },
      uSolCor: { value: clima.sol },
      uSolDir: { value: SOL_DIR },
    },
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalM;
      varying vec3 vPosM;
      varying float vDist;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vPosM = wp.xyz;
        vNormalM = normalize(mat3(modelMatrix) * normal);
        vec4 mv = viewMatrix * wp;
        vDist = length(mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTempo;
      uniform vec3 uNebCor;
      uniform float uNebDen;
      uniform vec3 uSolCor;
      uniform vec3 uSolDir;
      varying vec2 vUv;
      varying vec3 vNormalM;
      varying vec3 vPosM;
      varying float vDist;
      void main() {
        vec3 n = normalize(vNormalM);
        vec3 v = normalize(cameraPosition - vPosM);
        vec3 l = normalize(uSolDir);

        // Escoamento vertical com estrias cremosas
        float fluxo = vUv.y * 5.0 + uTempo * 2.4;
        float fio = 0.5 + 0.5 * sin(vUv.x * 26.0 + sin(fluxo) * 1.4) * sin(fluxo * 2.1);

        // Cores lineares de chocolate ao leite e caramelo claro
        vec3 chocEscuro = vec3(0.065, 0.022, 0.008);
        vec3 chocMedio = vec3(0.16, 0.058, 0.02);
        vec3 caramelo = vec3(0.36, 0.16, 0.045);

        vec3 base = mix(chocEscuro, chocMedio, 0.45 + 0.55 * fio);
        base = mix(base, caramelo, smoothstep(0.75, 1.0, fio) * 0.45);

        float ndl = max(dot(n, l), 0.0);
        vec3 h = normalize(l + v);
        float esp = pow(max(dot(n, h), 0.0), 42.0);
        float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);

        vec3 cor = base * (0.48 + 0.95 * ndl) + uSolCor * esp * 0.72 + vec3(0.24, 0.12, 0.06) * fres * 0.5;
        float fNeb = 1.0 - exp(-uNebDen * uNebDen * vDist * vDist);
        cor = mix(cor, uNebCor, clamp(fNeb, 0.0, 1.0));
        gl_FragColor = vec4(cor, 1.0);
      }
    `,
  });
}

// Cria sistema unico de vagalumes (Points animado no shader) para a floresta encantada
function criarVagalumes(uTempo) {
  const rng = criarRng(1830);
  const qtd = 210;
  const pos = new Float32Array(qtd * 3);
  const fases = new Float32Array(qtd);
  const raios = new Float32Array(qtd * 3);
  const tams = new Float32Array(qtd);
  const cores = new Float32Array(qtd * 3);

  const paleta = [
    new THREE.Color(0xffe178),
    new THREE.Color(0x9effa8),
    new THREE.Color(0x7af5ff),
    new THREE.Color(0xffc966),
  ];

  for (let i = 0; i < qtd; i++) {
    const s = 149 + rng() * 68;
    const lado = rng() > 0.5 ? 1 : -1;
    // Mais denso nas bordas e alguns bem altos sobre a pista
    const sobrePista = rng() < 0.25;
    const dx = sobrePista ? (rng() - 0.5) * 9.0 : lado * (4.6 + rng() * 7.8);
    const x = cx(s) + dx;
    const yChao = Math.abs(dx) < 5.5 ? gy(s) : alturaTerreno(s, x);
    const y = yChao + (sobrePista ? 2.2 + rng() * 4.5 : 0.8 + rng() * 5.2);

    pos[i * 3] = x;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = -s;

    fases[i] = rng() * Math.PI * 2;
    raios[i * 3] = 0.45 + rng() * 1.1;
    raios[i * 3 + 1] = 0.35 + rng() * 0.9;
    raios[i * 3 + 2] = 0.45 + rng() * 1.1;
    tams[i] = 18 + rng() * 22;

    const c = paleta[Math.floor(rng() * paleta.length)];
    cores[i * 3] = c.r;
    cores[i * 3 + 1] = c.g;
    cores[i * 3 + 2] = c.b;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aFase', new THREE.BufferAttribute(fases, 1));
  geo.setAttribute('aRaio', new THREE.BufferAttribute(raios, 3));
  geo.setAttribute('aTam', new THREE.BufferAttribute(tams, 1));
  geo.setAttribute('aCor', new THREE.BufferAttribute(cores, 3));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTempo,
      uNebDen: { value: clima.den },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float aFase;
      attribute vec3 aRaio;
      attribute float aTam;
      attribute vec3 aCor;
      uniform float uTempo;
      varying vec3 vCor;
      varying float vBrilho;
      varying float vDist;
      void main() {
        float t = uTempo * 0.95 + aFase;
        vec3 p = position + vec3(
          sin(t * 1.1 + aFase) * aRaio.x,
          sin(t * 1.65 + aFase * 1.7) * aRaio.y,
          cos(t * 0.85 + aFase * 1.3) * aRaio.z
        );
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vDist = length(mv.xyz);
        vCor = aCor;
        vBrilho = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTempo * 2.4 + aFase * 3.1), 1.6);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(aTam * (14.0 / max(1.0, -mv.z)), 2.5, 42.0);
      }
    `,
    fragmentShader: `
      uniform float uNebDen;
      varying vec3 vCor;
      varying float vBrilho;
      varying float vDist;
      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float d = length(uv) * 2.0;
        if (d > 1.0) discard;
        float nucleo = exp(-d * d * 8.5);
        float halo = pow(1.0 - d, 2.2) * 0.55;
        float fNeb = 1.0 - exp(-uNebDen * uNebDen * vDist * vDist);
        float vis = (1.0 - clamp(fNeb, 0.0, 1.0));
        vec3 cor = vCor * (nucleo * 2.4 + halo * 0.9) * vBrilho * vis;
        gl_FragColor = vec4(cor, (nucleo + halo) * vBrilho * vis);
      }
    `,
  });

  const pontos = new THREE.Points(geo, mat);
  pontos.frustumCulled = false;
  return { pontos, mat };
}

// Cria sistema unico de vapor animado para todos os geiseres da zona dos dinossauros
function criarVaporGeiseres(listaGeiseres, uTempo) {
  const rng = criarRng(2780);
  const porGeiser = 36;
  const total = listaGeiseres.length * porGeiser;
  const pos = new Float32Array(total * 3);
  const dados = new Float32Array(total * 4); // x: faseLocal, y: faseGeiser, z: abertura, w: tamanho

  let k = 0;
  for (let g = 0; g < listaGeiseres.length; g++) {
    const gei = listaGeiseres[g];
    const faseG = g * 1.37;
    for (let i = 0; i < porGeiser; i++) {
      pos[k * 3] = gei.x;
      pos[k * 3 + 1] = gei.y;
      pos[k * 3 + 2] = -gei.s;

      dados[k * 4] = i / porGeiser;
      dados[k * 4 + 1] = faseG;
      dados[k * 4 + 2] = rng() * Math.PI * 2;
      dados[k * 4 + 3] = 36 + rng() * 34;
      k++;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aDados', new THREE.BufferAttribute(dados, 4));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTempo,
      uNebCor: { value: clima.neb },
      uNebDen: { value: clima.den },
      uSolCor: { value: clima.sol },
    },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute vec4 aDados;
      uniform float uTempo;
      varying float vVida;
      varying float vDist;
      varying float vAng;
      void main() {
        float ciclo = fract(aDados.x + uTempo * 0.42);
        // Pulso de erupcao do geiser (alterna entre vapor baixo e jato alto)
        float erupcao = 0.42 + 0.58 * smoothstep(-0.2, 0.7, sin(uTempo * 0.72 + aDados.y));
        float altura = ciclo * (5.0 + 6.5 * erupcao);
        float espalha = (0.18 + ciclo * ciclo * 1.9);
        float ang = aDados.z + uTempo * 0.55;
        vec3 p = position + vec3(
          cos(ang) * espalha + ciclo * 0.7,
          altura,
          sin(ang) * espalha
        );
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vDist = length(mv.xyz);
        vVida = ciclo;
        vAng = aDados.z + ciclo * 1.4;
        gl_Position = projectionMatrix * mv;
        float escala = aDados.w * (0.55 + ciclo * 1.65) * (15.0 / max(1.0, -mv.z));
        gl_PointSize = clamp(escala, 6.0, 128.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uNebCor;
      uniform float uNebDen;
      uniform vec3 uSolCor;
      varying float vVida;
      varying float vDist;
      varying float vAng;
      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float ca = cos(vAng);
        float sa = sin(vAng);
        vec2 ruv = vec2(uv.x * ca - uv.y * sa, uv.x * sa + uv.y * ca);
        float d = length(ruv) * 2.0;
        if (d > 1.0) discard;
        // Nuvem macia com leve recorte organico
        float lofo = 0.5 + 0.5 * sin(ruv.x * 11.0) * cos(ruv.y * 11.0);
        float mascara = pow(1.0 - d, 1.75) * (0.78 + 0.22 * lofo);
        float alpha = mascara * smoothstep(0.0, 0.14, vVida) * (1.0 - smoothstep(0.45, 1.0, vVida)) * 0.44;
        if (alpha < 0.01) discard;

        // Vapor quente iluminado pelo sol em espaco linear
        vec3 corVapor = mix(vec3(0.62, 0.56, 0.52), vec3(0.95, 0.88, 0.78) * (0.6 + 0.4 * uSolCor), 1.0 - d * 0.6);
        float fNeb = 1.0 - exp(-uNebDen * uNebDen * vDist * vDist);
        corVapor = mix(corVapor, uNebCor, clamp(fNeb, 0.0, 1.0));
        gl_FragColor = vec4(corVapor, alpha * (1.0 - clamp(fNeb, 0.0, 0.85)));
      }
    `,
  });

  const pontos = new THREE.Points(geo, mat);
  pontos.frustumCulled = false;
  return { pontos, mat };
}

export function criarMarcos(tex) {
  const itens = [];
  const uTempo = { value: 0 };

  // Materiais base recebidos do mundo (com fallback seguro)
  const matPedra = (tex && tex.pedra) || new THREE.MeshStandardMaterial({
    color: 0x7b7268,
    roughness: 0.88,
    metalness: 0.05,
  });
  const matCasca = (tex && tex.casca) || new THREE.MeshStandardMaterial({
    color: 0x62432a,
    roughness: 0.9,
    metalness: 0.02,
  });
  const matMusgo = (tex && tex.musgo) || new THREE.MeshStandardMaterial({
    color: 0x3b6e2c,
    roughness: 0.86,
    metalness: 0.0,
  });

  // Texturas procedurais geradas uma vez
  const texPlaca = criarTexturaPlaca();
  const texWafer = criarTexturasWafer();
  const texCorda = criarTexturasCorda();
  const texOsso = criarTexturasOsso();
  const texOvo = criarTexturasOvo();
  const texPraca = criarTexturasPraca();

  // Materiais compartilhados entre os marcos
  const matChocolate = new THREE.MeshPhysicalMaterial({
    color: 0x4b2410,
    roughness: 0.19,
    metalness: 0.04,
    clearcoat: 0.85,
    clearcoatRoughness: 0.16,
  });

  const matPlaca = new THREE.MeshStandardMaterial({
    map: texPlaca,
    roughness: 0.58,
    metalness: 0.08,
  });

  const matLanterna = new THREE.MeshStandardMaterial({
    color: 0xffd57a,
    emissive: 0xffa62e,
    emissiveIntensity: 2.1,
    roughness: 0.25,
  });

  const matFerro = new THREE.MeshStandardMaterial({
    color: 0x342c28,
    roughness: 0.45,
    metalness: 0.72,
  });

  const matOuro = new THREE.MeshStandardMaterial({
    color: 0xe3b13c,
    roughness: 0.32,
    metalness: 0.78,
  });

  const matCorda = new THREE.MeshStandardMaterial({
    map: texCorda.map,
    normalMap: texCorda.normalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughness: 0.92,
  });

  const matRebocoCabana = new THREE.MeshStandardMaterial({
    color: 0xf0d6ad,
    roughness: 0.84,
    metalness: 0.02,
  });

  const matTelhadoCabana = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.62,
    metalness: 0.04,
    vertexColors: true,
  });

  const matBandeirola = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.7,
    side: THREE.DoubleSide,
  });
  aplicarVentoTecido(matBandeirola, uTempo, 0.15);

  const matBandeiraPraca = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.65,
    side: THREE.DoubleSide,
  });
  aplicarVentoTecido(matBandeiraPraca, uTempo, 0.22);

  const matWafer = new THREE.MeshStandardMaterial({
    map: texWafer.map,
    normalMap: texWafer.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughness: 0.72,
    metalness: 0.02,
  });

  const matCristal = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    vertexColors: true,
    emissive: 0xffd2a8,
    emissiveIntensity: 0.28,
    roughness: 0.14,
    metalness: 0.08,
    clearcoat: 0.9,
    clearcoatRoughness: 0.1,
  });

  const matCauleCogu = new THREE.MeshStandardMaterial({
    color: 0xeadbc2,
    roughness: 0.78,
  });

  const matChapeuCogu = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    emissive: 0x7b3fff,
    emissiveIntensity: 1.15,
    roughness: 0.42,
  });

  const matPintasCogu = new THREE.MeshStandardMaterial({
    color: 0xbefeff,
    emissive: 0x62f5ff,
    emissiveIntensity: 1.9,
    roughness: 0.25,
  });

  const matBulboCipo = new THREE.MeshStandardMaterial({
    color: 0xffe999,
    emissive: 0xffc84a,
    emissiveIntensity: 1.85,
    roughness: 0.25,
  });

  const matOsso = new THREE.MeshStandardMaterial({
    map: texOsso.map,
    normalMap: texOsso.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.72,
  });

  const matOvo = new THREE.MeshStandardMaterial({
    map: texOvo.map,
    normalMap: texOvo.normalMap,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughness: 0.52,
  });

  const matEnxofre = new THREE.MeshStandardMaterial({
    color: 0xc29e44,
    roughness: 0.85,
  });

  const matPisoPraca = new THREE.MeshStandardMaterial({
    map: texPraca.map,
    normalMap: texPraca.normalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughness: 0.68,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const matFlores = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.65,
  });

  const matTocha = new THREE.MeshStandardMaterial({
    color: 0xffe494,
    emissive: 0xff9a24,
    emissiveIntensity: 2.3,
    roughness: 0.2,
  });

  const matChocFonte = criarMaterialChocolateFonte(uTempo);

  const semCast = new Set([
    matLanterna,
    matPintasCogu,
    matBulboCipo,
    matBandeirola,
    matBandeiraPraca,
    matPisoPraca,
    matTocha,
    matChocFonte,
  ]);

  const semReceive = new Set([
    matLanterna,
    matPintasCogu,
    matBulboCipo,
    matTocha,
    matChocFonte,
  ]);

  const opSombra = { semCast, semReceive };

  // ============================================================================
  // 1. ZONA DE ENTRADA (s = 0 a 60): PORTICO EM s = 14
  // ============================================================================
  {
    const s = 14;
    const xC = cx(s);
    const yC = gy(s);
    const lote = criarLote();

    // Dois pilares fora da pista (face interna em +-5.4 m, vao livre > 10.6 m)
    for (const lado of [-1, 1]) {
      const px = lado * 6.35;
      // Base escalonada de pedra
      lote.add(matPedra, transformarGeo(new THREE.BoxGeometry(2.7, 0.75, 2.7), px, 0.25, 0));
      lote.add(matPedra, transformarGeo(new THREE.BoxGeometry(2.25, 0.6, 2.25), px, 0.9, 0));

      // Blocos esculpidos do fuste com leve variacao para silhueta artesanal
      const blocos = [
        { y: 1.75, h: 1.2, w: 1.85, d: 1.85, r: 0.03 * lado },
        { y: 2.95, h: 1.25, w: 1.75, d: 1.78, r: -0.02 * lado },
        { y: 4.15, h: 1.2, w: 1.82, d: 1.75, r: 0.025 * lado },
        { y: 5.35, h: 1.25, w: 1.78, d: 1.82, r: -0.02 * lado },
        { y: 6.45, h: 1.0, w: 2.05, d: 2.05, r: 0 },
      ];
      for (const b of blocos) {
        lote.add(matPedra, transformarGeo(new THREE.BoxGeometry(b.w, b.h, b.d), px, b.y, 0, 0, b.r, 0));
      }

      // Capitel de pedra alargado acima de 7 m
      lote.add(matPedra, transformarGeo(new THREE.BoxGeometry(2.55, 0.55, 2.55), px, 7.2, 0));
      // Pinaculo de pedra no topo dos pilares
      lote.add(matPedra, transformarGeo(new THREE.CylinderGeometry(0.45, 0.95, 1.15, 6), px, 9.55, 0));

      // Troncos laterais reforcando o arco
      lote.add(matCasca, transformarGeo(new THREE.CylinderGeometry(0.24, 0.28, 7.0, 8), px - lado * 0.92, 3.5, 0.85));
      lote.add(matCasca, transformarGeo(new THREE.CylinderGeometry(0.24, 0.28, 7.0, 8), px - lado * 0.92, 3.5, -0.85));

      // Mao francesa inclinada (acima de 6.1 m para manter vao livre)
      lote.add(
        matCasca,
        transformarGeo(new THREE.CylinderGeometry(0.18, 0.22, 1.9, 8), lado * 4.9, 6.75, 0, 0, 0, lado * 0.72)
      );

      // Lanterna acesa na face frontal de cada pilar (fora de |x| < 5)
      const lx = lado * 5.65;
      const ly = 4.45;
      const lz = 1.38;
      lote.add(matFerro, transformarGeo(new THREE.BoxGeometry(0.14, 0.14, 0.75), lx, ly + 0.58, lz - 0.35));
      lote.add(matFerro, transformarGeo(new THREE.ConeGeometry(0.36, 0.28, 6), lx, ly + 0.42, lz));
      lote.add(matFerro, transformarGeo(new THREE.CylinderGeometry(0.28, 0.22, 0.12, 6), lx, ly - 0.32, lz));
      lote.add(matLanterna, transformarGeo(new THREE.CylinderGeometry(0.22, 0.18, 0.58, 6), lx, ly + 0.03, lz));

      // Segunda lanterna pendurada sob a travessa em altura segura (y = 6.35)
      const l2x = lado * 4.1;
      const l2y = 6.35;
      lote.add(matFerro, transformarGeo(new THREE.CylinderGeometry(0.04, 0.04, 0.45, 6), l2x, l2y + 0.42, 0));
      lote.add(matFerro, transformarGeo(new THREE.ConeGeometry(0.32, 0.24, 6), l2x, l2y + 0.22, 0));
      lote.add(matLanterna, transformarGeo(new THREE.CylinderGeometry(0.2, 0.16, 0.46, 6), l2x, l2y - 0.08, 0));
    }

    // Travessa superior principal (base em y = 6.75 -> vao livre > 6.7 m)
    lote.add(matCasca, transformarGeo(new THREE.BoxGeometry(14.8, 0.65, 1.55), 0, 7.08, 0));
    lote.add(matPedra, transformarGeo(new THREE.BoxGeometry(15.2, 0.72, 2.05), 0, 9.15, 0));
    // Telhadinho em duas aguas no coroamento do portico
    lote.add(matCasca, transformarGeo(new THREE.BoxGeometry(15.6, 0.32, 1.7), 0, 9.82, 0.68, 0.42, 0, 0));
    lote.add(matCasca, transformarGeo(new THREE.BoxGeometry(15.6, 0.32, 1.7), 0, 9.82, -0.68, -0.42, 0, 0));

    // Calda grossa de chocolate escorrendo pelo topo do portico
    lote.add(matChocolate, transformarGeo(new THREE.BoxGeometry(14.6, 0.38, 2.18), 0, 9.42, 0));
    const gotasX = [-6.4, -5.2, -3.9, -2.5, -1.1, 0.4, 1.8, 3.2, 4.7, 6.1];
    for (let i = 0; i < gotasX.length; i++) {
      const gx = gotasX[i];
      const comp = Math.abs(gx) < 4.3 ? 0.2 : 0.55 + (i % 3) * 0.32; // curtos sobre a placa
      const rG = 0.19 + (i % 2) * 0.06;
      lote.add(
        matChocolate,
        transformarGeo(new THREE.CylinderGeometry(rG, rG * 0.82, comp, 8), gx, 9.28 - comp * 0.5, 1.06)
      );
      lote.add(
        matChocolate,
        transformarGeo(new THREE.SphereGeometry(rG * 0.92, 8, 6), gx, 9.28 - comp, 1.06)
      );
      lote.add(
        matChocolate,
        transformarGeo(new THREE.CylinderGeometry(rG * 0.85, rG * 0.7, comp * 0.8, 8), gx + 0.35, 9.28 - comp * 0.4, -1.06)
      );
    }

    // Moldura de madeira e placa "TERRA MAGICA FLORYBAL" voltada para +z (e verso em -z)
    lote.add(matCasca, transformarGeo(new THREE.BoxGeometry(8.9, 2.25, 0.46), 0, 8.05, 0.15));
    lote.add(matPlaca, transformarGeo(new THREE.PlaneGeometry(8.4, 2.05), 0, 8.05, 0.98));
    lote.add(matPlaca, transformarGeo(new THREE.PlaneGeometry(8.4, 2.05), 0, 8.05, -0.11, 0, Math.PI, 0));

    const portico = lote.construir(opSombra);
    portico.position.set(xC, yC, -s);
    itens.push({ s, objeto: portico });
  }

  // ============================================================================
  // 2. CERCAS DE TRONCO COM CORDA (s = 0 a 60, divididas em 2 trechos de 30 m)
  // ============================================================================
  {
    const rng = criarRng(202);
    const trechos = [
      { a: 0, b: 30, sRef: 15 },
      { a: 30, b: 60, sRef: 45 },
    ];

    for (const tr of trechos) {
      const lote = criarLote();
      const passo = 3.0;

      for (const lado of [-1, 1]) {
        const postes = [];
        for (let s = tr.a; s <= tr.b + 0.01; s += passo) {
          // Abre espaco ao redor dos pilares do portico (s = 12..16)
          if (s > 11.4 && s < 16.6) {
            if (postes.length > 1) {
              adicionarCordasCerca(lote, postes, matCorda);
            }
            postes.length = 0;
            continue;
          }

          const seg = segEm(s);
          const w = seg ? seg.w : 5;
          const x = cx(s) + lado * (w + 0.58);
          const y = gy(s);
          const hPoste = 1.24 + (rng() - 0.5) * 0.14;
          const incX = (rng() - 0.5) * 0.06;
          const incZ = (rng() - 0.5) * 0.07;

          // Poste principal com topo ligeiramente afinado
          lote.add(
            matCasca,
            transformarGeo(new THREE.CylinderGeometry(0.11, 0.145, hPoste, 7), x, y + hPoste * 0.46, -s, incX, rng() * 3, incZ)
          );
          // Tampa chanfrada no topo do poste
          lote.add(
            matCasca,
            transformarGeo(new THREE.ConeGeometry(0.115, 0.12, 7), x, y + hPoste * 0.96, -s, incX, 0, incZ)
          );

          postes.push({ x, y, z: -s, h: hPoste });
        }
        if (postes.length > 1) {
          adicionarCordasCerca(lote, postes, matCorda);
        }
      }

      const grupoCerca = lote.construir(opSombra);
      itens.push({ s: tr.sRef, objeto: grupoCerca });
    }
  }

  function adicionarCordasCerca(lote, postes, matCordaRef) {
    const alturas = [0.54, 0.98];
    for (const hRel of alturas) {
      for (let i = 0; i < postes.length - 1; i++) {
        const a = postes[i];
        const b = postes[i + 1];
        const mx = (a.x + b.x) * 0.5;
        const my = (a.y + b.y) * 0.5 + hRel - 0.16; // catenaria suave
        const mz = (a.z + b.z) * 0.5;
        const curva = new THREE.CatmullRomCurve3([
          new THREE.Vector3(a.x, a.y + hRel, a.z),
          new THREE.Vector3(mx, my, mz),
          new THREE.Vector3(b.x, b.y + hRel, b.z),
        ]);
        lote.add(matCordaRef, new THREE.TubeGeometry(curva, 8, 0.042, 6, false));
      }
      // Amarracao da corda envolvendo cada poste
      for (let i = 0; i < postes.length; i++) {
        const p = postes[i];
        lote.add(
          matCordaRef,
          transformarGeo(new THREE.TorusGeometry(0.135, 0.036, 5, 10), p.x, p.y + hRel, p.z, Math.PI / 2, 0, 0)
        );
      }
    }
  }

  // ============================================================================
  // 3. CABANA DE DUENDE DETALHADA EM s = 45
  // ============================================================================
  {
    const s = 45;
    const xBase = cx(s) + 11.4;
    const yBase = alturaTerreno(s, xBase) - 0.25;
    const lote = criarLote();

    // Fundacao circular de pedra rustica
    lote.add(matPedra, transformarGeo(new THREE.CylinderGeometry(3.25, 3.55, 0.95, 12), 0, 0.45, 0));
    // Degraus na frente da porta
    lote.add(matPedra, transformarGeo(new THREE.BoxGeometry(1.7, 0.32, 0.95), 0, 0.16, 3.35));
    lote.add(matPedra, transformarGeo(new THREE.BoxGeometry(1.35, 0.26, 0.65), 0, 0.42, 3.05));

    // Corpo curvo da cabana (perfil organico levemente bojudinho)
    const perfilCorpo = [
      new THREE.Vector2(2.85, 0.85),
      new THREE.Vector2(3.15, 2.0),
      new THREE.Vector2(2.98, 3.25),
      new THREE.Vector2(2.72, 3.75),
    ];
    lote.add(matRebocoCabana, new THREE.LatheGeometry(perfilCorpo, 14));

    // Pilares externos de madeira em torno do corpo
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + 0.35;
      const rx = Math.cos(ang) * 3.05;
      const rz = Math.sin(ang) * 3.05;
      lote.add(matCasca, transformarGeo(new THREE.CylinderGeometry(0.16, 0.2, 3.0, 7), rx, 2.3, rz, 0, -ang, 0.05));
    }

    // Porta arqueada de madeira com moldura
    lote.add(matCasca, transformarGeo(new THREE.BoxGeometry(1.38, 1.65, 0.45), 0, 1.72, 2.95));
    lote.add(matCasca, transformarGeo(new THREE.CylinderGeometry(0.69, 0.69, 0.45, 12), 0, 2.52, 2.95, Math.PI / 2, 0, 0));
    lote.add(matPedra, transformarGeo(new THREE.TorusGeometry(0.75, 0.16, 6, 12, Math.PI), 0, 2.52, 3.05));

    // Duas janelas redondas acesas (frente esquerda e lateral)
    const janelas = [
      { ang: 0.72, y: 2.25 },
      { ang: -0.78, y: 2.32 },
      { ang: 2.1, y: 2.2 },
    ];
    for (const j of janelas) {
      const jx = Math.sin(j.ang) * 3.04;
      const jz = Math.cos(j.ang) * 3.04;
      lote.add(matCasca, transformarGeo(new THREE.TorusGeometry(0.48, 0.1, 6, 12), jx, j.y, jz, 0, j.ang, 0));
      lote.add(matCasca, transformarGeo(new THREE.BoxGeometry(0.9, 0.08, 0.08), jx, j.y, jz, 0, j.ang, 0));
      lote.add(matCasca, transformarGeo(new THREE.BoxGeometry(0.08, 0.9, 0.08), jx, j.y, jz, 0, j.ang, 0));
      lote.add(matLanterna, transformarGeo(new THREE.CylinderGeometry(0.42, 0.42, 0.12, 12), jx, j.y, jz, Math.PI / 2, 0, -j.ang));
    }

    // Telhado conico estilo chapeu de duende com ponta inclinada
    const perfilTelhado = [
      new THREE.Vector2(4.25, 3.4),
      new THREE.Vector2(3.95, 3.85),
      new THREE.Vector2(3.15, 4.7),
      new THREE.Vector2(2.05, 5.85),
      new THREE.Vector2(1.02, 7.1),
      new THREE.Vector2(0.32, 8.15),
      new THREE.Vector2(0.02, 8.65),
    ];
    const geoTelhado = new THREE.LatheGeometry(perfilTelhado, 14);
    const pT = geoTelhado.attributes.position;
    for (let i = 0; i < pT.count; i++) {
      const py = pT.getY(i);
      const t = Math.max(0, (py - 3.4) / 5.25);
      // Curva charmosa na ponta do telhado
      pT.setX(i, pT.getX(i) + t * t * 1.15);
      pT.setZ(i, pT.getZ(i) - t * t * 0.45);
    }
    geoTelhado.computeVertexNormals();
    lote.add(matTelhadoCabana, geoTelhado, 0xd44f2c);

    // Beiral de cobertura de chocolate/telhas escuras e detalhes de musgo
    lote.add(matTelhadoCabana, transformarGeo(new THREE.TorusGeometry(4.05, 0.28, 7, 16), 0, 3.55, 0, Math.PI / 2, 0, 0), 0x5c2c14);

    // Chamine lateral de pedra com borda larga
    lote.add(matPedra, transformarGeo(new THREE.BoxGeometry(0.95, 3.6, 0.95), -2.45, 4.7, -1.35, 0, 0.2, 0.08));
    lote.add(matPedra, transformarGeo(new THREE.BoxGeometry(1.22, 0.34, 1.22), -2.6, 6.55, -1.35, 0, 0.2, 0.08));

    // Alpendre sobre a porta
    lote.add(matCasca, transformarGeo(new THREE.CylinderGeometry(0.11, 0.13, 2.3, 6), -1.05, 1.6, 3.55));
    lote.add(matCasca, transformarGeo(new THREE.CylinderGeometry(0.11, 0.13, 2.3, 6), 1.05, 1.6, 3.55));
    lote.add(matTelhadoCabana, transformarGeo(new THREE.BoxGeometry(2.6, 0.24, 1.5), 0, 2.95, 3.45, 0.32, 0, 0), 0xb84024);

    const cabana = lote.construir(opSombra);
    cabana.position.set(xBase, yBase, -s);
    cabana.rotation.y = -0.82;
    itens.push({ s, objeto: cabana });
  }

  // ============================================================================
  // 4. BANDEIROLAS DA ENTRADA (s = 6, 23, 35, 51, bem altas: minimo 6.9 m)
  // ============================================================================
  {
    const coresFlamula = [0xf24130, 0xffcc29, 0x2ec4b6, 0xff7b29, 0x7bd33b, 0xff5fa2];
    const gruposVarais = [
      { sRef: 16, listaS: [23] },
      { sRef: 43, listaS: [35, 51] },
    ];

    for (const grp of gruposVarais) {
      const lote = criarLote();
      let idxCor = 0;

      for (const s of grp.listaS) {
        const c = cx(s);
        const yPista = gy(s);
        const seg = segEm(s);
        const w = seg ? seg.w : 5;
        const xEsq = c - (w + 1.45);
        const xDir = c + (w + 1.45);
        const yEsq = alturaTerreno(s, xEsq) - 0.3;
        const yDir = alturaTerreno(s, xDir) - 0.3;
        const yTopo = yPista + 8.35;

        // Postes altos nas laterais (totalmente fora da pista)
        const hEsq = Math.max(2.0, yTopo - yEsq);
        const hDir = Math.max(2.0, yTopo - yDir);
        lote.add(matCasca, transformarGeo(new THREE.CylinderGeometry(0.14, 0.22, hEsq, 7), xEsq, yEsq + hEsq * 0.5, -s));
        lote.add(matCasca, transformarGeo(new THREE.CylinderGeometry(0.14, 0.22, hDir, 7), xDir, yDir + hDir * 0.5, -s));

        // Catenaria do varal (ponto mais baixo em yPista + 7.1 m)
        const p0 = new THREE.Vector3(xEsq, yTopo - 0.2, -s);
        const p1 = new THREE.Vector3(c, yPista + 7.1, -s);
        const p2 = new THREE.Vector3(xDir, yTopo - 0.2, -s);
        const curva = new THREE.CatmullRomCurve3([p0, p1, p2]);
        lote.add(matCorda, new THREE.TubeGeometry(curva, 16, 0.032, 5, false));

        // Flamulas triangulares ao longo do varal
        const qtd = 15;
        for (let i = 1; i < qtd; i++) {
          const u = i / qtd;
          const pt = curva.getPointAt(u);
          const tang = curva.getTangentAt(u);
          const rz = Math.atan2(tang.y, tang.x);
          const gF = criarGeoFlamula(0.68, 0.86);
          transformarGeo(gF, pt.x, pt.y - 0.02, pt.z, 0, 0, rz);
          lote.add(matBandeirola, gF, coresFlamula[idxCor % coresFlamula.length]);
          idxCor++;
        }
      }

      itens.push({ s: grp.sRef, objeto: lote.construir(opSombra) });
    }
  }

  // ============================================================================
  // 5. ZONA DO RIO (s = 84 a 152): ILHAS DE WAFER, ROCHA E CRISTAIS DE ACUCAR
  // ============================================================================
  {
    const rng = criarRng(1180);
    const coresCristal = [0xffc99e, 0xff9ec7, 0xfff0d4, 0xffb36b, 0xd8f3ff];

    // Posicoes cuidadosamente fora das plataformas do rio e livres das cascatas (104 dir, 118 esq, 143 dir)
    const ilhasLotes = [
      {
        sRef: 102,
        ilhas: [
          { s: 93, x: -10.0, r: 3.1, wafer: true, cristal: true },
          { s: 99, x: 9.8, r: 2.6, wafer: true, cristal: false },
          { s: 112, x: 11.2, r: 3.3, wafer: true, cristal: true },
        ],
      },
      {
        sRef: 132,
        ilhas: [
          { s: 122, x: -11.4, r: 3.2, wafer: true, cristal: true },
          { s: 131, x: 10.6, r: 3.0, wafer: true, cristal: true },
          { s: 139, x: -10.2, r: 2.9, wafer: false, cristal: true },
        ],
      },
    ];

    for (const bloco of ilhasLotes) {
      const lote = criarLote();

      for (const ilha of bloco.ilhas) {
        const ix = cx(ilha.s) + ilha.x;
        const iz = -ilha.s;
        const yRio = Y_CHOCOLATE;

        // Base de rocha escura emergindo do rio de chocolate
        const hBase = 1.9 + rng() * 0.9;
        lote.add(
          matPedra,
          transformarGeo(
            new THREE.CylinderGeometry(ilha.r * 0.78, ilha.r * 1.15, hBase, 9),
            ix,
            yRio + hBase * 0.5 - 0.75,
            iz,
            0,
            rng() * Math.PI,
            0
          )
        );
        // Pedras menores formando degraus na beira da ilha
        for (let k = 0; k < 3; k++) {
          const ang = (k / 3) * Math.PI * 2 + rng();
          const px = ix + Math.cos(ang) * ilha.r * 0.75;
          const pz = iz + Math.sin(ang) * ilha.r * 0.75;
          const rr = 0.65 + rng() * 0.65;
          lote.add(matPedra, transformarGeo(new THREE.DodecahedronGeometry(rr, 0), px, yRio + rr * 0.35, pz, rng(), rng(), 0));
        }

        const yTopoIlha = yRio + hBase - 0.8;

        // Formacoes de wafer recheado e canudinhos de wafer
        if (ilha.wafer) {
          for (let wIdx = 0; wIdx < 2; wIdx++) {
            const ang = rng() * Math.PI;
            const wx = ix + (wIdx === 0 ? -0.55 : 0.75);
            const wz = iz + (wIdx === 0 ? 0.35 : -0.55);
            const larg = 1.7 + rng() * 0.9;
            const alt = 2.6 + rng() * 1.6;
            const incX = (rng() - 0.5) * 0.32;
            const incZ = (rng() - 0.5) * 0.36;

            // Sanduiche: casquinha wafer + recheio chocolate + casquinha wafer
            lote.add(matWafer, transformarGeo(new THREE.BoxGeometry(larg, alt, 0.24), wx, yTopoIlha + alt * 0.42, wz - 0.22, incX, ang, incZ));
            lote.add(matChocolate, transformarGeo(new THREE.BoxGeometry(larg * 0.96, alt * 0.96, 0.24), wx, yTopoIlha + alt * 0.42, wz, incX, ang, incZ));
            lote.add(matWafer, transformarGeo(new THREE.BoxGeometry(larg, alt, 0.24), wx, yTopoIlha + alt * 0.42, wz + 0.22, incX, ang, incZ));
          }
          // Dois canudinhos de wafer fincados na diagonal
          for (let cIdx = 0; cIdx < 2; cIdx++) {
            const comp = 2.4 + rng() * 1.3;
            lote.add(
              matWafer,
              transformarGeo(
                new THREE.CylinderGeometry(0.24, 0.24, comp, 10),
                ix + (cIdx === 0 ? 1.2 : -1.1),
                yTopoIlha + comp * 0.35,
                iz + (cIdx === 0 ? 0.8 : -0.7),
                0.25 - cIdx * 0.4,
                rng(),
                0.32 * (cIdx === 0 ? 1 : -1)
              )
            );
          }
        }

        // Clusters de cristais de acucar brilhantes
        if (ilha.cristal) {
          const corBase = coresCristal[Math.floor(rng() * coresCristal.length)];
          const qtdC = 6;
          for (let i = 0; i < qtdC; i++) {
            const ang = (i / qtdC) * Math.PI * 2 + rng() * 0.4;
            const dist = i === 0 ? 0 : 0.45 + rng() * 0.95;
            const hC = i === 0 ? 2.8 + rng() * 1.1 : 1.1 + rng() * 1.6;
            const rC = i === 0 ? 0.55 : 0.26 + rng() * 0.24;
            const gC = criarGeoCristal(rC, hC);
            transformarGeo(
              gC,
              ix + Math.cos(ang) * dist,
              yTopoIlha - 0.15,
              iz + Math.sin(ang) * dist,
              (rng() - 0.5) * 0.52,
              rng() * Math.PI,
              (rng() - 0.5) * 0.52
            );
            lote.add(matCristal, gC, i % 2 === 0 ? corBase : 0xfff5e0);
          }
        }
      }

      itens.push({ s: bloco.sRef, objeto: lote.construir(opSombra) });
    }
  }

  // ============================================================================
  // 6. ZONA DA FLORESTA ENCANTADA (s = 150 a 215): COGUMELOS GIGANTES E CIPOS
  // ============================================================================
  {
    const rng = criarRng(1750);
    const coresChapeu = [0xc94bff, 0x45d9e8, 0xff5ca8, 0x6c63ff, 0x3ef0a8];

    const lotesFloresta = [
      { sRef: 166, a: 153, b: 181 },
      { sRef: 198, a: 183, b: 213 },
    ];

    for (const lf of lotesFloresta) {
      const lote = criarLote();

      // Cogumelos gigantes em pares e trios fora da pista (|dx| >= 7.2)
      for (let s = lf.a; s <= lf.b; s += 6.2) {
        for (const lado of [-1, 1]) {
          if (rng() < 0.28) continue;
          const sReal = s + (rng() - 0.5) * 2.4;
          const dx = lado * (7.4 + rng() * 5.2);
          const x = cx(sReal) + dx;
          const y = alturaTerreno(sReal, x) - 0.25;
          const z = -sReal;

          const altura = 2.6 + rng() * 2.9;
          const raio = 1.25 + rng() * 1.15;
          const curv = (rng() - 0.5) * 0.7;
          const cor = coresChapeu[Math.floor(rng() * coresChapeu.length)];

          const { caule, chapeu, pintas } = criarPartesCogumelo(altura, raio, curv);
          const rotY = rng() * Math.PI * 2;
          lote.add(matCauleCogu, transformarGeo(caule, x, y, z, 0, rotY, 0));
          lote.add(matChapeuCogu, transformarGeo(chapeu, x, y, z, 0, rotY, 0), cor);
          for (const p of pintas) {
            lote.add(matPintasCogu, transformarGeo(p, x, y, z, 0, rotY, 0));
          }

          // Um ou dois cogumelos satelites pequenos na base
          const subQtd = 1 + Math.floor(rng() * 2);
          for (let m = 0; m < subQtd; m++) {
            const angM = rng() * Math.PI * 2;
            const mx = x + Math.cos(angM) * (0.9 + rng() * 0.9);
            const mz = z + Math.sin(angM) * (0.9 + rng() * 0.9);
            const my = alturaTerreno(-mz, mx) - 0.18;
            const sub = criarPartesCogumelo(0.9 + rng() * 0.7, 0.45 + rng() * 0.35, (rng() - 0.5) * 0.2);
            lote.add(matCauleCogu, transformarGeo(sub.caule, mx, my, mz));
            lote.add(matChapeuCogu, transformarGeo(sub.chapeu, mx, my, mz), cor);
            for (const p of sub.pintas) {
              lote.add(matPintasCogu, transformarGeo(p, mx, my, mz));
            }
          }
        }
      }

      // Cipos luminosos pendentes nas laterais da floresta (fora da pista)
      for (let s = lf.a + 1; s <= lf.b - 1; s += 5.5) {
        for (const lado of [-1, 1]) {
          const dx = lado * (6.7 + rng() * 3.8);
          const x = cx(s) + dx;
          const yChao = alturaTerreno(s, x);
          const yTopo = yChao + 7.2 + rng() * 2.8;
          const comp = 3.6 + rng() * 2.6;

          const curva = new THREE.CatmullRomCurve3([
            new THREE.Vector3(x, yTopo, -s),
            new THREE.Vector3(x + Math.sin(s) * 0.35, yTopo - comp * 0.35, -s + 0.2),
            new THREE.Vector3(x - Math.cos(s) * 0.32, yTopo - comp * 0.72, -s - 0.18),
            new THREE.Vector3(x + 0.12 * lado, yTopo - comp, -s + 0.08),
          ]);
          lote.add(matMusgo, new THREE.TubeGeometry(curva, 10, 0.045, 5, false));

          // Bulbos luminosos pendurados ao longo do cipo
          for (let b = 1; b <= 4; b++) {
            const pt = curva.getPointAt(b / 4.2);
            lote.add(
              matBulboCipo,
              transformarGeo(new THREE.OctahedronGeometry(0.14 + (b % 2) * 0.05, 0), pt.x, pt.y, pt.z, 0, b, 0, 0.85, 1.35, 0.85)
            );
          }
        }
      }

      itens.push({ s: lf.sRef, objeto: lote.construir(opSombra) });
    }
  }

  // ============================================================================
  // 7. RAIZES EM ARCO SOBRE A PISTA (s = 160, 182, 204; vao livre >= 7.2 m)
  // ============================================================================
  {
    const posArcos = [160, 182, 204];
    for (let idx = 0; idx < posArcos.length; idx++) {
      const s = posArcos[idx];
      const c = cx(s);
      const yPista = gy(s);
      const lote = criarLote();

      const xE = c - 7.3;
      const xD = c + 7.3;
      const yE = alturaTerreno(s, xE) - 0.5;
      const yD = alturaTerreno(s, xD) - 0.5;
      const yCentro = yPista + 8.35 + (idx % 2) * 0.5;

      // Raiz principal formando arco robusto sobre a pista
      const curvaPrincipal = new THREE.CatmullRomCurve3([
        new THREE.Vector3(xE - 1.2, yE, -s + 1.0),
        new THREE.Vector3(xE + 0.4, yPista + 4.4, -s + 0.35),
        new THREE.Vector3(c - 3.2, yCentro - 0.35, -s - 0.2),
        new THREE.Vector3(c, yCentro + 0.35, -s),
        new THREE.Vector3(c + 3.2, yCentro - 0.25, -s + 0.25),
        new THREE.Vector3(xD - 0.4, yPista + 4.3, -s - 0.35),
        new THREE.Vector3(xD + 1.2, yD, -s - 0.9),
      ]);
      lote.add(
        matCasca,
        criarTuboAfilado(curvaPrincipal, 28, 8, (u) => {
          const borda = Math.abs(u - 0.5) * 2.0; // 0 no meio, 1 nas bases
          return 0.42 + borda * borda * 0.52;
        })
      );

      // Segunda raiz entrelacada ao redor da principal
      const curvaSec = new THREE.CatmullRomCurve3([
        new THREE.Vector3(xE - 0.2, yE, -s - 1.1),
        new THREE.Vector3(xE + 0.8, yPista + 4.8, -s - 0.2),
        new THREE.Vector3(c - 2.6, yCentro + 0.45, -s + 0.5),
        new THREE.Vector3(c + 0.4, yCentro - 0.15, -s - 0.45),
        new THREE.Vector3(c + 3.4, yCentro + 0.25, -s + 0.4),
        new THREE.Vector3(xD + 0.4, yD, -s + 1.0),
      ]);
      lote.add(
        matCasca,
        criarTuboAfilado(curvaSec, 24, 7, (u) => 0.22 + Math.abs(u - 0.5) * 0.36)
      );

      // Almofadas de musgo no topo do arco e gavinhas luminosas pendentes acima de 7 m
      for (let m = 0; m < 7; m++) {
        const u = 0.16 + (m / 6) * 0.68;
        const pt = curvaPrincipal.getPointAt(u);
        lote.add(
          matMusgo,
          transformarGeo(new THREE.DodecahedronGeometry(0.45 + (m % 2) * 0.18, 0), pt.x, pt.y + 0.28, pt.z, m, m * 0.7, 0, 1.4, 0.65, 1.1)
        );
        // Bulbos luminosos pendurados com folga total acima de 7.1 m
        if (m >= 1 && m <= 5) {
          const drop = 0.65 + (m % 2) * 0.3;
          lote.add(matMusgo, transformarGeo(new THREE.CylinderGeometry(0.025, 0.02, drop, 5), pt.x, pt.y - drop * 0.5 - 0.25, pt.z));
          lote.add(matBulboCipo, transformarGeo(new THREE.OctahedronGeometry(0.16, 0), pt.x, pt.y - drop - 0.32, pt.z, 0, m, 0, 0.9, 1.35, 0.9));
        }
      }

      itens.push({ s, objeto: lote.construir(opSombra) });
    }
  }

  // Vagalumes da floresta encantada (1 unico Points)
  const sistVagalumes = criarVagalumes(uTempo);
  itens.push({ s: 183, objeto: sistVagalumes.pontos });

  // ============================================================================
  // 8. ZONA DOS DINOSSAUROS (s = 215 a 334): PORTAL DE COSTELAS EM s = 219
  // ============================================================================
  {
    const s = 219;
    const c = cx(s);
    const yPista = gy(s);
    const lote = criarLote();

    // 4 pares de costelas colossais com base fora da pista (|dx| >= 6.0, w = 5.5) e arco alto (> 7.4 m)
    const offsetsS = [-2.5, -0.8, 0.9, 2.6];
    for (let i = 0; i < offsetsS.length; i++) {
      const sCost = s + offsetsS[i];
      const cc = cx(sCost);
      const yP = gy(sCost);
      const fatorAlt = i === 1 || i === 2 ? 1.0 : 0.95;

      for (const lado of [-1, 1]) {
        const xBase = cc + lado * 6.3;
        const yBase = alturaTerreno(sCost, xBase) - 0.5;
        const curvCostela = new THREE.CatmullRomCurve3([
          new THREE.Vector3(xBase + lado * 0.7, yBase, -sCost),
          new THREE.Vector3(cc + lado * 6.4, yP + 3.6 * fatorAlt, -sCost + 0.15 * lado),
          new THREE.Vector3(cc + lado * 4.8, yP + 7.35 * fatorAlt, -sCost),
          new THREE.Vector3(cc + lado * 2.1, yP + 9.05 * fatorAlt, -sCost - 0.1 * lado),
          new THREE.Vector3(cc + lado * 0.55, yP + 9.45 * fatorAlt, -sCost),
        ]);
        const geoCost = criarTuboAfilado(curvCostela, 20, 7, (u) => {
          // Mais grossa na base, afinando ate a ponta com no articular
          const afilamento = 0.44 * (1 - u * 0.62);
          const cabeca = u > 0.9 ? 0.08 : 0;
          return afilamento + cabeca;
        });
        lote.add(matOsso, geoCost);
      }

      // Vertebra de ligacao no apice das costelas centrais
      if (i === 1 || i === 2) {
        lote.add(
          matOsso,
          transformarGeo(new THREE.CylinderGeometry(0.55, 0.62, 1.35, 8), cc, yP + 9.35, -sCost, Math.PI / 2, 0, 0)
        );
        lote.add(
          matOsso,
          transformarGeo(new THREE.BoxGeometry(0.42, 1.15, 0.95), cc, yP + 10.1, -sCost)
        );
      }
    }

    // Bases rochosas e musgo envolvendo os pes do portal de costelas
    for (const lado of [-1, 1]) {
      const rx = c + lado * 6.9;
      const ry = alturaTerreno(s, rx) - 0.2;
      lote.add(matPedra, transformarGeo(new THREE.DodecahedronGeometry(1.75, 0), rx, ry + 0.6, -s + 1.5, 0.3, 0.7, 0, 1.2, 0.85, 1.5));
      lote.add(matPedra, transformarGeo(new THREE.DodecahedronGeometry(1.55, 0), rx + lado * 0.3, ry + 0.5, -s - 1.6, 0.1, 1.4, 0.2, 1.1, 0.8, 1.4));
      lote.add(matMusgo, transformarGeo(new THREE.SphereGeometry(1.05, 7, 5), rx - lado * 0.2, ry + 1.35, -s, 0, 0, 0, 1.2, 0.45, 2.2));
    }

    itens.push({ s, objeto: lote.construir(opSombra) });
  }

  // ============================================================================
  // 9. OSSOS MEIO ENTERRADOS, NINHOS COM OVOS E GEISERES DE VAPOR (s = 225 a 328)
  // ============================================================================
  const posGeiseres = [
    { s: 232, lado: 1, dx: 13.0 },
    { s: 256, lado: -1, dx: 13.5 },
    { s: 272, lado: 1, dx: 12.8 },
    { s: 292, lado: -1, dx: 13.8 },
    { s: 312, lado: 1, dx: 13.2 },
    { s: 325, lado: -1, dx: 12.5 },
  ];
  const geiseresMundo = [];

  {
    const rng = criarRng(2640);
    const lotesDinos = [
      {
        sRef: 238,
        ossos: [
          { s: 228, x: -8.6 },
          { s: 236, x: 9.2 },
          { s: 245, x: -9.8 },
        ],
        ninhos: [
          { s: 227, x: 8.6 },
          { s: 243, x: -8.8 },
        ],
        geiseresIdx: [0],
      },
      {
        sRef: 276,
        ossos: [
          { s: 259, x: 8.8 },
          { s: 269, x: -9.4 },
          { s: 284, x: 9.0 },
          { s: 294, x: -8.5 },
        ],
        ninhos: [
          { s: 264, x: -8.4 },
          { s: 288, x: 8.9 },
        ],
        geiseresIdx: [1, 2, 3],
      },
      {
        sRef: 314,
        ossos: [
          { s: 304, x: 9.2 },
          { s: 315, x: -8.8 },
          { s: 324, x: 8.6 },
        ],
        ninhos: [
          { s: 309, x: -8.6 },
          { s: 321, x: 8.5 },
        ],
        geiseresIdx: [4, 5],
      },
    ];

    for (const bloco of lotesDinos) {
      const lote = criarLote();

      // Ossos gigantes meio enterrados (costelas soltas + femures + vertebras)
      for (const o of bloco.ossos) {
        const ox = cx(o.s) + o.x;
        const oy = alturaTerreno(o.s, ox) - 0.15;
        const oz = -o.s;

        // Par de costelas fincadas saindo do chao
        for (let k = 0; k < 2; k++) {
          const sx = ox + (k - 0.5) * 1.1;
          const sz = oz + (k - 0.5) * 0.9;
          const dir = o.x > 0 ? -1 : 1;
          const curvaO = new THREE.CatmullRomCurve3([
            new THREE.Vector3(sx, oy - 0.3, sz),
            new THREE.Vector3(sx + dir * 0.5, oy + 1.2 + k * 0.4, sz + 0.2),
            new THREE.Vector3(sx + dir * 1.35, oy + 2.1 + k * 0.35, sz + 0.1),
          ]);
          lote.add(matOsso, criarTuboAfilado(curvaO, 12, 6, (u) => 0.24 * (1 - u * 0.55)));
        }

        // Femur gigante deitado meio enterrado
        const rotF = rng() * Math.PI;
        const compF = 2.4 + rng() * 0.8;
        const fx = ox + (o.x > 0 ? 1.1 : -1.1);
        const fz = oz - 0.8;
        const fy = alturaTerreno(-fz, fx) + 0.12;
        lote.add(matOsso, transformarGeo(new THREE.CylinderGeometry(0.18, 0.22, compF, 8), fx, fy, fz, Math.PI / 2 - 0.12, rotF, 0));
        // Condilos (pontas redondas do femur)
        const dxF = Math.sin(rotF) * compF * 0.5;
        const dzF = Math.cos(rotF) * compF * 0.5;
        lote.add(matOsso, transformarGeo(new THREE.SphereGeometry(0.32, 7, 6), fx + dxF, fy + 0.08, fz + dzF));
        lote.add(matOsso, transformarGeo(new THREE.SphereGeometry(0.28, 7, 6), fx - dxF, fy - 0.05, fz - dzF));
      }

      // Ninhos de galhos com ovos de dinossauro
      for (const n of bloco.ninhos) {
        const nx = cx(n.s) + n.x;
        const ny = alturaTerreno(n.s, nx) - 0.18;
        const nz = -n.s;

        // Bacia do ninho (anel trançado + fundo)
        lote.add(matCasca, transformarGeo(new THREE.TorusGeometry(1.45, 0.42, 7, 14), nx, ny + 0.42, nz, Math.PI / 2, 0, 0));
        lote.add(matCasca, transformarGeo(new THREE.CylinderGeometry(1.35, 1.65, 0.42, 12), nx, ny + 0.2, nz));
        // Galhos saindo pela borda do ninho
        for (let g = 0; g < 6; g++) {
          const ang = (g / 6) * Math.PI * 2 + rng() * 0.4;
          lote.add(
            matCasca,
            transformarGeo(
              new THREE.CylinderGeometry(0.06, 0.09, 1.3, 5),
              nx + Math.cos(ang) * 1.45,
              ny + 0.45,
              nz + Math.sin(ang) * 1.45,
              0.3,
              ang + 1.1,
              Math.PI / 2 - 0.2
            )
          );
        }

        // 4 ovos dentro do ninho
        const ovosPos = [
          { dx: -0.45, dz: -0.25, h: 1.05, r: 0.42, rx: 0.18, rz: 0.22 },
          { dx: 0.48, dz: -0.18, h: 0.92, r: 0.37, rx: -0.14, rz: -0.24 },
          { dx: 0.05, dz: 0.45, h: 0.98, r: 0.39, rx: 0.26, rz: -0.08 },
          { dx: -0.08, dz: -0.58, h: 0.85, r: 0.34, rx: -0.22, rz: 0.15 },
        ];
        for (const ov of ovosPos) {
          lote.add(
            matOvo,
            transformarGeo(criarGeoOvo(ov.r, ov.h), nx + ov.dx, ny + 0.26, nz + ov.dz, ov.rx, rng() * 3, ov.rz)
          );
        }
      }

      // Cones de geiseres de vapor (longe da pista)
      for (const idxG of bloco.geiseresIdx) {
        const gInfo = posGeiseres[idxG];
        const gx = cx(gInfo.s) + gInfo.lado * gInfo.dx;
        const gyBase = alturaTerreno(gInfo.s, gx) - 0.35;
        const gz = -gInfo.s;

        const perfilCone = [
          new THREE.Vector2(2.35, 0),
          new THREE.Vector2(1.75, 0.75),
          new THREE.Vector2(1.12, 1.55),
          new THREE.Vector2(0.82, 1.95),
          new THREE.Vector2(0.46, 1.92),
          new THREE.Vector2(0.35, 1.45),
        ];
        lote.add(matPedra, transformarGeo(new THREE.LatheGeometry(perfilCone, 10), gx, gyBase, gz));
        // Crosta mineral amarelada na boca do geiser
        lote.add(matEnxofre, transformarGeo(new THREE.TorusGeometry(0.68, 0.18, 6, 10), gx, gyBase + 1.9, gz, Math.PI / 2, 0, 0));

        geiseresMundo.push({ x: gx, y: gyBase + 1.85, s: gInfo.s });
      }

      itens.push({ s: bloco.sRef, objeto: lote.construir(opSombra) });
    }
  }

  // Sistema unico de vapor dos 6 geiseres
  const sistVapor = criarVaporGeiseres(geiseresMundo, uTempo);
  itens.push({ s: 278, objeto: sistVapor.pontos });

  // ============================================================================
  // 10. ZONA DA CHEGADA (s = 334 a 385): PRACA, CANTEIROS, FONTES, BANDEIRAS E PEDESTAL
  // ============================================================================
  function adicionarFonteChocolate(lote, fx, fy, fz) {
    // Base e 3 bacias escalonadas de pedra
    const perfilBase = [
      new THREE.Vector2(1.85, 0),
      new THREE.Vector2(1.72, 0.42),
      new THREE.Vector2(1.98, 0.65),
      new THREE.Vector2(1.92, 0.92),
      new THREE.Vector2(1.58, 0.92),
      new THREE.Vector2(1.52, 0.55),
      new THREE.Vector2(0.48, 0.55),
      new THREE.Vector2(0.42, 1.75),
      new THREE.Vector2(1.22, 1.95),
      new THREE.Vector2(1.16, 2.15),
      new THREE.Vector2(0.32, 1.95),
      new THREE.Vector2(0.26, 2.85),
      new THREE.Vector2(0.68, 3.0),
      new THREE.Vector2(0.62, 3.14),
      new THREE.Vector2(0.18, 3.02),
      new THREE.Vector2(0.04, 3.45),
    ];
    lote.add(matPedra, transformarGeo(new THREE.LatheGeometry(perfilBase, 14), fx, fy, fz));
    // Friso dourado na borda da bacia principal
    lote.add(matOuro, transformarGeo(new THREE.TorusGeometry(1.95, 0.08, 6, 16), fx, fy + 0.92, fz, Math.PI / 2, 0, 0));

    // Piscina de chocolate na bacia e duas cortinas de chocolate caindo com shader animado
    lote.add(matChocFonte, transformarGeo(new THREE.CylinderGeometry(1.62, 1.62, 0.14, 14), fx, fy + 0.78, fz));
    lote.add(matChocFonte, transformarGeo(new THREE.CylinderGeometry(0.62, 1.15, 1.05, 12, 1, true), fx, fy + 2.52, fz));
    lote.add(matChocFonte, transformarGeo(new THREE.CylinderGeometry(1.12, 1.48, 1.25, 14, 1, true), fx, fy + 1.44, fz));
  }

  function adicionarCanteiroFlorido(lote, cx0, cy0, cz0, rotY, rng) {
    const coresFlor = [0xff5470, 0xffd23f, 0xff8c42, 0xfff5e4, 0xd966ff];
    // Mureta oval/retangular chanfrada de pedra
    lote.add(matPedra, transformarGeo(new THREE.CylinderGeometry(2.1, 2.25, 0.55, 10), cx0, cy0 + 0.26, cz0, 0, rotY, 0, 1.4, 1, 0.78));
    // Cama de musgo/grama alta usando vertex color para manter o lote em ate 6 desenhos
    lote.add(matFlores, transformarGeo(new THREE.CylinderGeometry(1.88, 1.95, 0.25, 10), cx0, cy0 + 0.54, cz0, 0, rotY, 0, 1.36, 1, 0.74), 0x3f782c);

    // Tufos de flores coloridas
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2 + rng() * 0.3;
      const rr = 0.45 + rng() * 1.1;
      const fx = cx0 + Math.cos(ang) * rr * 1.2;
      const fz = cz0 + Math.sin(ang) * rr * 0.65;
      const cor = coresFlor[i % coresFlor.length];
      // Folhagem pequena e flor
      lote.add(matFlores, transformarGeo(new THREE.DodecahedronGeometry(0.24 + rng() * 0.12, 0), fx, cy0 + 0.76, fz, rng(), rng(), 0), cor);
    }
  }

  function adicionarBandeiraPraca(lote, bx, by, bz, rotY, cor1) {
    // Base e mastro dourado/madeira
    lote.add(matPedra, transformarGeo(new THREE.CylinderGeometry(0.32, 0.44, 0.48, 8), bx, by + 0.24, bz));
    lote.add(matOuro, transformarGeo(new THREE.CylinderGeometry(0.085, 0.11, 6.2, 8), bx, by + 3.35, bz));
    lote.add(matOuro, transformarGeo(new THREE.SphereGeometry(0.24, 8, 6), bx, by + 6.55, bz));
    // Pano da bandeira ondulando no vento
    const gBand = criarGeoBandeira(2.15, 1.15);
    transformarGeo(gBand, bx, by + 5.75, bz, 0, rotY, 0);
    lote.add(matBandeiraPraca, gBand, cor1);
  }

  // Lote 1 da Chegada (s = 348): entrada da praca, canteiros, 2 fontes frontais, 4 bandeiras
  {
    const rng = criarRng(3480);
    const lote = criarLote();
    const coresB = [0xf2b729, 0xd63649, 0x26b5a8, 0xff8a2b];

    // Canteiros floridos ladeando a avenida da chegada (fora de w = 7)
    for (const sC of [342, 355]) {
      const yP = gy(sC);
      for (const lado of [-1, 1]) {
        const xC = cx(sC) + lado * 9.8;
        const yT = Math.min(yP, alturaTerreno(sC, xC)) - 0.05;
        adicionarCanteiroFlorido(lote, xC, yT, -sC, lado * 0.15, rng);
      }
    }

    // Duas fontes de chocolate frontais em s = 349
    for (const lado of [-1, 1]) {
      const fx = cx(349) + lado * 9.9;
      const fy = Math.min(gy(349), alturaTerreno(349, fx)) - 0.1;
      adicionarFonteChocolate(lote, fx, fy, -349);
    }

    // Quatro bandeiras festivas em s = 339 e s = 351 (fora da pista w = 7)
    let bi = 0;
    for (const sB of [339, 351]) {
      for (const lado of [-1, 1]) {
        const bx = cx(sB) + lado * 7.85;
        const by = gy(sB) - 0.05;
        adicionarBandeiraPraca(lote, bx, by, -sB, lado > 0 ? -0.45 : Math.PI + 0.45, coresB[bi % coresB.length]);
        bi++;
      }
    }

    itens.push({ s: 348, objeto: lote.construir(opSombra) });
  }

  // Lote 2 da Chegada (s = 372): chao circular da praca, muretas externas, canteiros, 2 fontes, 4 bandeiras
  {
    const rng = criarRng(3720);
    const lote = criarLote();
    const sCentro = 372;
    const xCentro = cx(sCentro);
    const yCentro = gy(sCentro);

    // Chao circular ornamentado (disco bem raso sobre a pista, raio 15.8 m)
    const discoPraca = new THREE.CylinderGeometry(15.8, 16.3, 0.04, 36);
    transformarGeo(discoPraca, xCentro, yCentro + 0.01, -sCentro);
    lote.add(matPisoPraca, discoPraca);

    // Meio-fio circular em segmentos (apenas fora da pista de chegada e atras do pedestal)
    const segMureta = 24;
    for (let i = 0; i < segMureta; i++) {
      const ang = (i / segMureta) * Math.PI * 2;
      const mx = xCentro + Math.cos(ang) * 15.6;
      const mz = -sCentro + Math.sin(ang) * 15.6;
      const ms = -mz;
      // Deixa a entrada frontal aberta (s < 363 e |x - cx| < 8.5)
      if (ms < 363 && Math.abs(mx - cx(ms)) < 8.5) continue;
      lote.add(
        matPedra,
        transformarGeo(new THREE.BoxGeometry(3.9, 0.72, 0.78), mx, yCentro + 0.34, mz, 0, -ang + Math.PI / 2, 0)
      );
      if (i % 3 === 0) {
        lote.add(matPedra, transformarGeo(new THREE.BoxGeometry(0.95, 1.25, 0.95), mx, yCentro + 0.62, mz));
        lote.add(matOuro, transformarGeo(new THREE.SphereGeometry(0.32, 8, 6), mx, yCentro + 1.42, mz));
      }
    }

    // Dois canteiros e duas fontes traseiras ladeando a praca
    for (const lado of [-1, 1]) {
      adicionarCanteiroFlorido(lote, xCentro + lado * 11.4, yCentro, -366, lado * 0.4, rng);
      adicionarFonteChocolate(lote, xCentro + lado * 10.6, yCentro, -376);
    }

    // Quatro bandeiras festivas ao redor da praca principal
    const coresB = [0xd63649, 0xf2b729, 0xff8a2b, 0x26b5a8];
    let bi = 0;
    for (const sB of [363, 378]) {
      for (const lado of [-1, 1]) {
        const bx = xCentro + lado * (sB === 363 ? 8.3 : 11.2);
        adicionarBandeiraPraca(lote, bx, yCentro, -sB, lado > 0 ? -0.6 : Math.PI + 0.6, coresB[bi % coresB.length]);
        bi++;
      }
    }

    itens.push({ s: sCentro, objeto: lote.construir(opSombra) });
  }

  // ============================================================================
  // 11. PEDESTAL DO GIGANTE EM s = 384, x = cx(384) (altura EXATA de 1.0 m)
  // ============================================================================
  {
    const s = 384;
    const xPed = cx(s);
    const yPed = gy(s);
    const lote = criarLote();

    // Tres degraus octogonais/circulares somando exatamente 1.0 m de altura (topo em y = 1.0)
    lote.add(matPedra, transformarGeo(new THREE.CylinderGeometry(4.35, 4.75, 0.34, 16), 0, 0.17, 0));
    lote.add(matPedra, transformarGeo(new THREE.CylinderGeometry(3.65, 3.95, 0.34, 16), 0, 0.51, 0));
    lote.add(matPedra, transformarGeo(new THREE.CylinderGeometry(3.15, 3.35, 0.32, 16), 0, 0.84, 0));

    // Aneis dourados ornamentais nos degraus
    lote.add(matOuro, transformarGeo(new THREE.TorusGeometry(3.22, 0.085, 7, 24), 0, 0.96, 0, Math.PI / 2, 0, 0));
    lote.add(matOuro, transformarGeo(new THREE.TorusGeometry(3.82, 0.075, 7, 24), 0, 0.66, 0, Math.PI / 2, 0, 0));

    // Calda de chocolate decorativa escorrendo pela borda do segundo degrau
    lote.add(matChocolate, transformarGeo(new THREE.TorusGeometry(3.45, 0.11, 7, 24), 0, 0.88, 0, Math.PI / 2, 0, 0));
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      const gx = Math.cos(ang) * 3.45;
      const gz = Math.sin(ang) * 3.45;
      const comp = 0.22 + (i % 3) * 0.12;
      lote.add(matChocolate, transformarGeo(new THREE.CylinderGeometry(0.11, 0.08, comp, 7), gx, 0.86 - comp * 0.5, gz));
      lote.add(matChocolate, transformarGeo(new THREE.SphereGeometry(0.095, 7, 5), gx, 0.86 - comp, gz));
    }

    // Quatro piras/tochas baixas iluminando a estatua nos quatro cantos da base
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const px = Math.cos(ang) * 4.25;
      const pz = Math.sin(ang) * 4.25;
      lote.add(matPedra, transformarGeo(new THREE.CylinderGeometry(0.32, 0.42, 0.9, 8), px, 0.45, pz));
      lote.add(matOuro, transformarGeo(new THREE.CylinderGeometry(0.46, 0.26, 0.24, 8), px, 1.0, pz));
      lote.add(matTocha, transformarGeo(new THREE.ConeGeometry(0.28, 0.68, 7), px, 1.38, pz));
    }

    const pedestal = lote.construir(opSombra);
    pedestal.position.set(xPed, yPed, -s);
    itens.push({ s, objeto: pedestal });
  }

  // ============================================================================
  // ATUALIZACAO POR QUADRO (sem nenhuma alocacao)
  // ============================================================================
  function atualizar(t) {
    uTempo.value = t;

    // Atualiza densidade da neblina nos shaders customizados (cores ja compartilham referencia com clima)
    matChocFonte.uniforms.uNebDen.value = clima.den;
    sistVagalumes.mat.uniforms.uNebDen.value = clima.den;
    sistVapor.mat.uniforms.uNebDen.value = clima.den;

    // Pulsos suaves nos materiais emissivos para dar vida as zonas
    matChapeuCogu.emissiveIntensity = 1.05 + 0.42 * Math.sin(t * 1.45);
    matPintasCogu.emissiveIntensity = 1.65 + 0.55 * Math.sin(t * 2.1 + 1.1);
    matBulboCipo.emissiveIntensity = 1.55 + 0.5 * Math.sin(t * 2.6 + 2.4);
    matLanterna.emissiveIntensity = 1.95 + 0.25 * Math.sin(t * 5.2) * Math.cos(t * 3.1);
    matTocha.emissiveIntensity = 2.1 + 0.35 * Math.sin(t * 6.4 + 0.7);
  }

  return { itens, atualizar };
}
