import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { SEGS, RIO, Y_CHOCOLATE, cx, gy } from './trajeto.js';

const S_MIN = -28;
const S_MAX = 415;
const TAM_PEDACO = 45;
const DIST_VISIVEL = 85;
const COR_NEBLINA = 0xafe0ff;
const IDENTIDADE = new THREE.Matrix4();

// Gerador pseudoaleatório determinístico (Mulberry32)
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

function liso(x) {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
}

function faixa(s, a, b) {
  return liso((s - a) / (b - a));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Segmentos fora do rio, para interpolar a largura lateral nos buracos comuns
const SEGS_TERRA = SEGS.filter((g) => g.b <= RIO.a + 3 || g.a >= RIO.b - 3);

function larguraTrilhaBase(s) {
  if (s <= SEGS_TERRA[0].a) return SEGS_TERRA[0].w;
  const ultimo = SEGS_TERRA[SEGS_TERRA.length - 1];
  if (s >= ultimo.b) return ultimo.w;
  for (let i = 0; i < SEGS_TERRA.length; i++) {
    const g = SEGS_TERRA[i];
    if (s >= g.a && s <= g.b) return g.w;
    if (i + 1 < SEGS_TERRA.length) {
      const prox = SEGS_TERRA[i + 1];
      if (s > g.b && s < prox.a) {
        return lerp(g.w, prox.w, faixa(s, g.b, prox.a));
      }
    }
  }
  return 5;
}

// 0 fora do rio, 1 dentro da zona aberta do rio de chocolate
function fatorRio(s) {
  return faixa(s, RIO.a, RIO.a + 3) * (1 - faixa(s, RIO.b - 3, RIO.b));
}

// Distância do centro cx(s) até o início do terreno lateral
function bordaInterna(s) {
  return lerp(larguraTrilhaBase(s), 16.5, fatorRio(s));
}

// Altura determinística do terreno lateral (usada na malha e na colocação de objetos)
function alturaTerreno(s, x) {
  const c = cx(s);
  const fRio = fatorRio(s);
  const borda = bordaInterna(s);
  const d = Math.max(0, Math.abs(x - c) - borda);
  const yBase = lerp(gy(s), -0.45, fRio);

  // Subida suave até ~3 m a 25 m de distância, com ondulação natural
  const subida = 3.1 * Math.min(1, d / 25) + 0.13 * Math.max(0, d - 25);
  const fatorOnda = Math.min(1, d / 6);
  const onda = (
    Math.sin(s * 0.085 + x * 0.105) * 0.65 +
    Math.cos(s * 0.042 - x * 0.068) * 0.55 +
    Math.sin(s * 0.17 + x * 0.05) * 0.22
  ) * fatorOnda;

  // Pequena falésia atrás da cascata de chocolate em s~118, x~-23
  let morroCascata = 0;
  if (x < -12 && s > 92 && s < 144) {
    const ds = (s - 118) / 11;
    const dx = (x + 25) / 8.5;
    morroCascata = 8.8 * Math.exp(-(ds * ds + dx * dx));
  }

  // Elevação suave cercando o fundo da praça de chegada
  let morroFundo = 0;
  if (s > 384) {
    morroFundo = 5.5 * faixa(s, 384, 412);
  }

  return yBase + subida + onda + morroCascata + morroFundo;
}

// Céu azul em gradiente no canvas para cena.background
function criarTexturaCeu() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#2a85e2');
  grad.addColorStop(0.28, '#5bb2f6');
  grad.addColorStop(0.52, '#96d5fc');
  grad.addColorStop(0.68, '#afe0ff');
  grad.addColorStop(1.0, '#afe0ff');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Textura reserva procedural caso algum arquivo .jpg não carregue
function criarTexturaFallback(tipo) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const rng = criarRng(tipo === 'piso' ? 11 : tipo === 'arenito' ? 22 : 33);

  if (tipo === 'piso') {
    ctx.fillStyle = '#c8b28d';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 32) {
      for (let x = 0; x < 256; x += 64) {
        const off = ((y / 32) % 2) * 32;
        const lum = 185 + Math.floor(rng() * 28);
        ctx.fillStyle = `rgb(${lum},${lum - 16},${lum - 42})`;
        ctx.fillRect((x + off) % 256 + 2, y + 2, 60, 28);
      }
    }
  } else if (tipo === 'arenito') {
    ctx.fillStyle = '#a4774c';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 16) {
      const lum = 135 + Math.floor(rng() * 35);
      ctx.fillStyle = `rgb(${lum},${Math.floor(lum * 0.72)},${Math.floor(lum * 0.45)})`;
      ctx.fillRect(0, y, 256, 14);
    }
  } else {
    ctx.fillStyle = '#5ca342';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 600; i++) {
      const g = 135 + Math.floor(rng() * 55);
      ctx.fillStyle = `rgb(${Math.floor(g * 0.55)},${g},${Math.floor(g * 0.38)})`;
      ctx.fillRect(rng() * 256, rng() * 256, 5, 5);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

async function carregarTexturaRepetida(texLoader, url, tipoFallback) {
  try {
    const tex = await texLoader.loadAsync(url);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  } catch (erro) {
    console.warn('Falha ao carregar textura, usando reserva:', url, erro);
    return criarTexturaFallback(tipoFallback);
  }
}

// Texturas animadas do chocolate ao leite e da cascata
function criarTexturasChocolate() {
  // Base de chocolate ao leite com ondas suaves repetíveis
  const cBase = document.createElement('canvas');
  cBase.width = 512;
  cBase.height = 512;
  const ctxB = cBase.getContext('2d');
  ctxB.fillStyle = '#6e3a1a';
  ctxB.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 42; i++) {
    const y0 = (i / 42) * 512;
    ctxB.strokeStyle = i % 2 === 0 ? 'rgba(138, 79, 39, 0.36)' : 'rgba(74, 34, 13, 0.34)';
    ctxB.lineWidth = 10 + (i % 4) * 4;
    ctxB.beginPath();
    for (let x = 0; x <= 512; x += 16) {
      const ang = (x / 512) * Math.PI * 4 + i * 0.7;
      const y = y0 + Math.sin(ang) * 14;
      if (x === 0) ctxB.moveTo(x, y);
      else ctxB.lineTo(x, y);
    }
    ctxB.stroke();
  }

  for (let i = 0; i < 24; i++) {
    const rx = ((i * 97) % 512);
    const ry = ((i * 151) % 512);
    const grad = ctxB.createRadialGradient(rx, ry, 4, rx, ry, 44);
    grad.addColorStop(0, 'rgba(176, 112, 62, 0.32)');
    grad.addColorStop(1, 'rgba(110, 58, 26, 0)');
    ctxB.fillStyle = grad;
    ctxB.beginPath();
    ctxB.arc(rx, ry, 44, 0, Math.PI * 2);
    ctxB.fill();
  }

  const texBase = new THREE.CanvasTexture(cBase);
  texBase.wrapS = THREE.RepeatWrapping;
  texBase.wrapT = THREE.RepeatWrapping;
  texBase.repeat.set(16, 48);
  texBase.colorSpace = THREE.SRGBColorSpace;

  // Camada de brilho cremoso sutil sobre o chocolate
  const cBrilho = document.createElement('canvas');
  cBrilho.width = 512;
  cBrilho.height = 512;
  const ctxR = cBrilho.getContext('2d');
  ctxR.clearRect(0, 0, 512, 512);
  for (let i = 0; i < 28; i++) {
    const y0 = (i / 28) * 512;
    ctxR.strokeStyle = 'rgba(255, 224, 185, 0.42)';
    ctxR.lineWidth = 4 + (i % 3) * 3;
    ctxR.beginPath();
    for (let x = 0; x <= 512; x += 16) {
      const ang = (x / 512) * Math.PI * 6 + i * 1.1;
      const y = y0 + Math.cos(ang) * 11;
      if (x === 0) ctxR.moveTo(x, y);
      else ctxR.lineTo(x, y);
    }
    ctxR.stroke();
  }
  const texBrilho = new THREE.CanvasTexture(cBrilho);
  texBrilho.wrapS = THREE.RepeatWrapping;
  texBrilho.wrapT = THREE.RepeatWrapping;
  texBrilho.repeat.set(14, 42);
  texBrilho.colorSpace = THREE.SRGBColorSpace;

  // Cascata de chocolate (faixas verticais)
  const cCasc = document.createElement('canvas');
  cCasc.width = 256;
  cCasc.height = 512;
  const ctxC = cCasc.getContext('2d');
  ctxC.fillStyle = '#6f3a1a';
  ctxC.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 36; i++) {
    const x = (i / 36) * 256;
    const larg = 5 + (i % 4) * 3;
    ctxC.fillStyle = i % 3 === 0 ? 'rgba(165, 102, 52, 0.55)' : 'rgba(82, 39, 16, 0.45)';
    ctxC.fillRect(x, 0, larg, 512);
  }
  for (let i = 0; i < 55; i++) {
    const x = (i * 53) % 256;
    const y = (i * 89) % 512;
    ctxC.fillStyle = 'rgba(240, 200, 155, 0.35)';
    ctxC.fillRect(x, y, 6, 48 + (i % 4) * 18);
  }
  const texCascata = new THREE.CanvasTexture(cCasc);
  texCascata.wrapS = THREE.RepeatWrapping;
  texCascata.wrapT = THREE.RepeatWrapping;
  texCascata.repeat.set(2, 2);
  texCascata.colorSpace = THREE.SRGBColorSpace;

  // Espuma clara descendo na cascata
  const cEsp = document.createElement('canvas');
  cEsp.width = 256;
  cEsp.height = 512;
  const ctxE = cEsp.getContext('2d');
  ctxE.clearRect(0, 0, 256, 512);
  for (let i = 0; i < 40; i++) {
    const x = (i * 37) % 256;
    const y = (i * 71) % 512;
    ctxE.fillStyle = 'rgba(255, 240, 218, 0.55)';
    ctxE.fillRect(x, y, 5 + (i % 3) * 3, 35 + (i % 5) * 16);
  }
  const texEspumaCascata = new THREE.CanvasTexture(cEsp);
  texEspumaCascata.wrapS = THREE.RepeatWrapping;
  texEspumaCascata.wrapT = THREE.RepeatWrapping;
  texEspumaCascata.repeat.set(2, 2);
  texEspumaCascata.colorSpace = THREE.SRGBColorSpace;

  return { texBase, texBrilho, texCascata, texEspumaCascata };
}

// Sprite circular suave para partículas (espuma e vagalumes)
function criarTexturaParticula(corCentro, corMeio) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, corCentro);
  grad.addColorStop(0.45, corMeio);
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Textura canvas legível para placas do parque
function criarTexturaPlaca(texto, estilo) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = estilo === 'portico' ? 256 : estilo === 'estatua' ? 192 : 384;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;

  if (estilo === 'portico') {
    // Fundo madeira de chocolate quente com moldura dourada
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#5a2e14');
    grad.addColorStop(0.5, '#723c1b');
    grad.addColorStop(1, '#4a230e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Moldura dupla ouro e creme
    ctx.strokeStyle = '#f2c144';
    ctx.lineWidth = 14;
    ctx.strokeRect(12, 12, w - 24, h - 24);
    ctx.strokeStyle = '#fff0c2';
    ctx.lineWidth = 4;
    ctx.strokeRect(26, 26, w - 52, h - 52);

    // Detalhes simples nas laterais
    ctx.fillStyle = '#f2c144';
    ctx.beginPath();
    ctx.arc(62, h / 2, 14, 0, Math.PI * 2);
    ctx.arc(w - 62, h / 2, 14, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = '900 68px "Trebuchet MS", "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 14;
    ctx.strokeStyle = '#331507';
    ctx.strokeText(texto, w / 2, h / 2 + 4);
    ctx.fillStyle = '#ffd94a';
    ctx.fillText(texto, w / 2, h / 2 + 4);
  } else if (estilo === 'dino') {
    // Placa rústica de madeira para o território dos dinossauros
    ctx.fillStyle = '#6c4221';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(92,52,22,0.45)' : 'rgba(130,82,42,0.28)';
      ctx.fillRect(0, i * (h / 6), w, h / 6 - 3);
    }
    ctx.strokeStyle = '#3a1e0c';
    ctx.lineWidth = 16;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.strokeStyle = '#e5a93c';
    ctx.lineWidth = 5;
    ctx.strokeRect(24, 24, w - 48, h - 48);

    // Pegada estilizada de dinossauro no canto esquerdo
    ctx.fillStyle = '#e8b03c';
    ctx.beginPath();
    ctx.ellipse(115, h / 2 + 24, 34, 28, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(82, h / 2 - 22, 13, 24, -0.35, 0, Math.PI * 2);
    ctx.ellipse(115, h / 2 - 32, 14, 26, 0, 0, Math.PI * 2);
    ctx.ellipse(148, h / 2 - 22, 13, 24, 0.35, 0, Math.PI * 2);
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.font = '900 72px "Trebuchet MS", "Segoe UI", Arial, sans-serif';
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#2d1406';
    ctx.strokeText('TERRITÓRIO DOS', w / 2 + 42, h * 0.36);
    ctx.fillStyle = '#ffe055';
    ctx.fillText('TERRITÓRIO DOS', w / 2 + 42, h * 0.36);

    ctx.font = '900 80px "Trebuchet MS", "Segoe UI", Arial, sans-serif';
    ctx.strokeText('DINOSSAUROS', w / 2 + 42, h * 0.68);
    ctx.fillStyle = '#ffae38';
    ctx.fillText('DINOSSAUROS', w / 2 + 42, h * 0.68);
  } else {
    // Placa dourada do pedestal do Gigante Semeador
    ctx.fillStyle = '#5a3a18';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#f0c44d';
    ctx.lineWidth = 12;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.font = '900 66px "Trebuchet MS", "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#2b1606';
    ctx.strokeText(texto, w / 2, h / 2 + 2);
    ctx.fillStyle = '#ffe078';
    ctx.fillText(texto, w / 2, h / 2 + 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Conversão de materiais para MeshLambertMaterial (sem normalMap, alphaTest 0.4 e DoubleSide nas folhas)
function converterParaLambert(mat, ehKit = true) {
  if (!mat) {
    return new THREE.MeshLambertMaterial({ color: 0xffffff });
  }
  const nome = (mat.name || '').toLowerCase();
  const ehTroncoOuPedra = nome.includes('bark') || nome.includes('rock') || nome.includes('stone') || nome.includes('mushroom');
  const ehFolha = !ehTroncoOuPedra && (
    nome.includes('leaf') ||
    nome.includes('leaves') ||
    nome.includes('flower') ||
    nome.includes('grass') ||
    nome.includes('fern') ||
    nome.includes('plant') ||
    nome.includes('folha') ||
    mat.transparent ||
    mat.alphaTest > 0
  );

  const novo = new THREE.MeshLambertMaterial({
    color: mat.color ? mat.color.clone() : new THREE.Color(0xffffff),
    map: mat.map || null,
    side: ehFolha ? THREE.DoubleSide : THREE.FrontSide,
    alphaTest: ehFolha ? 0.4 : 0,
    transparent: false,
    vertexColors: !ehKit && !mat.map && Boolean(mat.vertexColors),
  });
  if (novo.map) {
    novo.map.colorSpace = THREE.SRGBColorSpace;
  }
  return novo;
}

async function carregarModeloSeguro(loader, url) {
  try {
    return await loader.loadAsync(url);
  } catch (erro) {
    console.warn('Falha ao carregar modelo:', url, erro);
    return null;
  }
}

// Extrai partes (geometria + material Lambert) de um GLTF para InstancedMesh
function extrairPartesModelo(gltf, ehKit = true) {
  if (!gltf || !gltf.scene) return null;
  gltf.scene.updateMatrixWorld(true);
  const partes = [];
  let tris = 0;

  gltf.scene.traverse((obj) => {
    if (obj.isMesh && obj.geometry) {
      const geo = obj.geometry.clone();
      if (!obj.matrixWorld.equals(IDENTIDADE)) {
        geo.applyMatrix4(obj.matrixWorld);
      }
      const mat = Array.isArray(obj.material)
        ? obj.material.map((m) => converterParaLambert(m, ehKit))
        : converterParaLambert(obj.material, ehKit);
      const triCount = geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3;
      tris += triCount;
      partes.push({ geometry: geo, material: mat });
    }
  });

  if (partes.length === 0) return null;
  return { partes, tris };
}

// Auxiliar para montar BufferGeometry com triângulos
function criarConstrutorMalha() {
  const pos = [];
  const uvs = [];
  const idx = [];
  return {
    addQuad(a, b, c, d, ua, ub, uc, ud) {
      const base = pos.length / 3;
      pos.push(
        a[0], a[1], a[2],
        b[0], b[1], b[2],
        c[0], c[1], c[2],
        d[0], d[1], d[2]
      );
      uvs.push(
        ua[0], ua[1],
        ub[0], ub[1],
        uc[0], uc[1],
        ud[0], ud[1]
      );
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    },
    construir() {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
      return geo;
    },
  };
}

// Constrói os segmentos da trilha (piso exato em gy(s) + borda e paredes de arenito até y=-4)
function criarTrilha(cena, matPiso, matArenito) {
  const segmentosVisiveis = [];
  const Y_FUNDO = -4.0;
  const BORDA_LARG = 0.32;
  const BORDA_QUEDA = 0.14;

  for (let si = 0; si < SEGS.length; si++) {
    const seg = SEGS[si];
    const grupo = new THREE.Group();
    const n = Math.max(1, Math.ceil(seg.b - seg.a));
    const ds = (seg.b - seg.a) / n;

    const pisoBuilder = criarConstrutorMalha();
    const arenitoBuilder = criarConstrutorMalha();

    const fatias = [];
    for (let i = 0; i <= n; i++) {
      const s = seg.a + i * ds;
      const c = cx(s);
      const y = gy(s);
      fatias.push({
        s,
        z: -s,
        c,
        y,
        xL: c - seg.w,
        xR: c + seg.w,
        xLB: c - seg.w - BORDA_LARG,
        xRB: c + seg.w + BORDA_LARG,
        yB: y - BORDA_QUEDA,
      });
    }

    for (let i = 0; i < n; i++) {
      const f0 = fatias[i];
      const f1 = fatias[i + 1];
      const v0 = f0.s * 0.25;
      const v1 = f1.s * 0.25;
      const uL = -seg.w * 0.25 + 0.5;
      const uR = seg.w * 0.25 + 0.5;

      // Topo da trilha (exatamente em gy(s))
      pisoBuilder.addQuad(
        [f0.xL, f0.y, f0.z],
        [f0.xR, f0.y, f0.z],
        [f1.xR, f1.y, f1.z],
        [f1.xL, f1.y, f1.z],
        [uL, v0],
        [uR, v0],
        [uR, v1],
        [uL, v1]
      );

      // Borda chanfrada esquerda (normal apontando para cima/esquerda)
      arenitoBuilder.addQuad(
        [f0.xLB, f0.yB, f0.z],
        [f0.xL, f0.y, f0.z],
        [f1.xL, f1.y, f1.z],
        [f1.xLB, f1.yB, f1.z],
        [0, v0],
        [0.12, v0],
        [0.12, v1],
        [0, v1]
      );

      // Borda chanfrada direita (normal apontando para cima/direita)
      arenitoBuilder.addQuad(
        [f0.xR, f0.y, f0.z],
        [f0.xRB, f0.yB, f0.z],
        [f1.xRB, f1.yB, f1.z],
        [f1.xR, f1.y, f1.z],
        [0, v0],
        [0.12, v0],
        [0.12, v1],
        [0, v1]
      );

      // Parede lateral esquerda descendo até y=-4 (normal -X)
      arenitoBuilder.addQuad(
        [f0.xLB, f0.yB, f0.z],
        [f1.xLB, f1.yB, f1.z],
        [f1.xLB, Y_FUNDO, f1.z],
        [f0.xLB, Y_FUNDO, f0.z],
        [v0, f0.yB * 0.25],
        [v1, f1.yB * 0.25],
        [v1, Y_FUNDO * 0.25],
        [v0, Y_FUNDO * 0.25]
      );

      // Parede lateral direita descendo até y=-4 (normal +X)
      arenitoBuilder.addQuad(
        [f0.xRB, f0.yB, f0.z],
        [f0.xRB, Y_FUNDO, f0.z],
        [f1.xRB, Y_FUNDO, f1.z],
        [f1.xRB, f1.yB, f1.z],
        [v0, f0.yB * 0.25],
        [v0, Y_FUNDO * 0.25],
        [v1, Y_FUNDO * 0.25],
        [v1, f1.yB * 0.25]
      );
    }

    // Parede frontal de início (s = seg.a, normal +Z voltada ao jogador)
    const ini = fatias[0];
    arenitoBuilder.addQuad(
      [ini.xLB, ini.y, ini.z],
      [ini.xLB, Y_FUNDO, ini.z],
      [ini.xRB, Y_FUNDO, ini.z],
      [ini.xRB, ini.y, ini.z],
      [ini.xLB * 0.25, ini.y * 0.25],
      [ini.xLB * 0.25, Y_FUNDO * 0.25],
      [ini.xRB * 0.25, Y_FUNDO * 0.25],
      [ini.xRB * 0.25, ini.y * 0.25]
    );

    // Parede frontal de fim (s = seg.b, normal -Z voltada ao buraco à frente)
    const fim = fatias[n];
    arenitoBuilder.addQuad(
      [fim.xLB, fim.y, fim.z],
      [fim.xRB, fim.y, fim.z],
      [fim.xRB, Y_FUNDO, fim.z],
      [fim.xLB, Y_FUNDO, fim.z],
      [fim.xLB * 0.25, fim.y * 0.25],
      [fim.xRB * 0.25, fim.y * 0.25],
      [fim.xRB * 0.25, Y_FUNDO * 0.25],
      [fim.xLB * 0.25, Y_FUNDO * 0.25]
    );

    const meshPiso = new THREE.Mesh(pisoBuilder.construir(), matPiso);
    meshPiso.receiveShadow = true;
    grupo.add(meshPiso);

    const meshArenito = new THREE.Mesh(arenitoBuilder.construir(), matArenito);
    meshArenito.receiveShadow = true;
    grupo.add(meshArenito);

    cena.add(grupo);
    segmentosVisiveis.push({ grupo, sMin: seg.a, sMax: seg.b });
  }

  return segmentosVisiveis;
}

// Constrói o terreno lateral de grama e as paredes de terra/margem de um pedaço (~45 m)
function criarTerrenoPedaco(s0, s1, matGrama, matArenito) {
  const grupo = new THREE.Group();
  const passoS = 1.0;
  const nS = Math.max(1, Math.round((s1 - s0) / passoS));
  const ds = (s1 - s0) / nS;
  const faixasD = [0, 1.4, 3.8, 7.5, 12.5, 19.0, 26.5, 34.0, 42.0];
  const nD = faixasD.length;
  const Y_FUNDO = -4.0;

  const gramaBuilder = criarConstrutorMalha();
  const paredeBuilder = criarConstrutorMalha();

  for (const lado of [-1, 1]) {
    // Grade de pontos (nS + 1) x nD
    const grade = [];
    for (let i = 0; i <= nS; i++) {
      const s = s0 + i * ds;
      const z = -s;
      const c = cx(s);
      const fRio = fatorRio(s);
      const borda = bordaInterna(s);
      const linha = [];

      // Irregularidade leve de grama na borda fora do rio (nunca invade o topo jogável)
      const irrg = (1 - fRio) * (0.12 + 0.10 * Math.sin(s * 1.45 + lado * 1.7) + 0.06 * Math.cos(s * 2.9));

      for (let j = 0; j < nD; j++) {
        const dist = faixasD[j];
        const deslocBorda = j === 0 ? irrg : 0;
        const x = c + lado * (borda + dist + deslocBorda);
        let y = alturaTerreno(s, x);
        // Ligeiro recuo vertical de 2 cm exatamente na emenda para evitar z-fighting com o piso
        if (j === 0 && fRio < 0.5) {
          y -= 0.02;
        }
        linha.push([x, y, z, s]);
      }
      grade.push(linha);
    }

    for (let i = 0; i < nS; i++) {
      const l0 = grade[i];
      const l1 = grade[i + 1];

      for (let j = 0; j < nD - 1; j++) {
        const p00 = l0[j];
        const p01 = l0[j + 1];
        const p11 = l1[j + 1];
        const p10 = l1[j];

        // Normal sempre para +Y em ambos os lados
        if (lado === 1) {
          gramaBuilder.addQuad(
            p00, p01, p11, p10,
            [p00[0] / 6, p00[3] / 6],
            [p01[0] / 6, p01[3] / 6],
            [p11[0] / 6, p11[3] / 6],
            [p10[0] / 6, p10[3] / 6]
          );
        } else {
          gramaBuilder.addQuad(
            p01, p00, p10, p11,
            [p01[0] / 6, p01[3] / 6],
            [p00[0] / 6, p00[3] / 6],
            [p10[0] / 6, p10[3] / 6],
            [p11[0] / 6, p11[3] / 6]
          );
        }
      }

      // Parede de terra/margem descendo até y=-4 na borda interna (fecha os buracos e as margens do rio)
      const b0 = l0[0];
      const b1 = l1[0];
      if (lado === 1) {
        // Borda direita: parede olha para -X (para o centro do buraco/rio)
        paredeBuilder.addQuad(
          [b0[0], b0[1], b0[2]],
          [b1[0], b1[1], b1[2]],
          [b1[0], Y_FUNDO, b1[2]],
          [b0[0], Y_FUNDO, b0[2]],
          [b0[3] * 0.25, b0[1] * 0.25],
          [b1[3] * 0.25, b1[1] * 0.25],
          [b1[3] * 0.25, Y_FUNDO * 0.25],
          [b0[3] * 0.25, Y_FUNDO * 0.25]
        );
      } else {
        // Borda esquerda: parede olha para +X (para o centro do buraco/rio)
        paredeBuilder.addQuad(
          [b0[0], b0[1], b0[2]],
          [b0[0], Y_FUNDO, b0[2]],
          [b1[0], Y_FUNDO, b1[2]],
          [b1[0], b1[1], b1[2]],
          [b0[3] * 0.25, b0[1] * 0.25],
          [b0[3] * 0.25, Y_FUNDO * 0.25],
          [b1[3] * 0.25, Y_FUNDO * 0.25],
          [b1[3] * 0.25, b1[1] * 0.25]
        );
      }
    }
  }

  const meshGrama = new THREE.Mesh(gramaBuilder.construir(), matGrama);
  meshGrama.receiveShadow = true;
  grupo.add(meshGrama);

  const meshParede = new THREE.Mesh(paredeBuilder.construir(), matArenito);
  meshParede.receiveShadow = true;
  grupo.add(meshParede);

  return grupo;
}

// Encosta verde atrás da praça de chegada (fecha o horizonte atrás da estátua)
function criarFundoChegada(matGrama) {
  const builder = criarConstrutorMalha();
  const sIni = 385;
  const sFim = 415;
  const nS = 12;
  const nX = 14;
  const xMin = -18;
  const xMax = 18;

  const grade = [];
  for (let i = 0; i <= nS; i++) {
    const s = lerp(sIni, sFim, i / nS);
    const z = -s;
    const t = i / nS;
    const linha = [];
    for (let j = 0; j <= nX; j++) {
      const x = lerp(xMin, xMax, j / nX);
      const y = -0.15 + 6.5 * liso(t) + Math.sin(x * 0.16) * 0.7 * t;
      linha.push([x, y, z, s]);
    }
    grade.push(linha);
  }

  for (let i = 0; i < nS; i++) {
    for (let j = 0; j < nX; j++) {
      const a = grade[i][j];
      const b = grade[i][j + 1];
      const c = grade[i + 1][j + 1];
      const d = grade[i + 1][j];
      builder.addQuad(
        a, b, c, d,
        [a[0] / 6, a[3] / 6],
        [b[0] / 6, b[3] / 6],
        [c[0] / 6, c[3] / 6],
        [d[0] / 6, d[3] / 6]
      );
    }
  }

  const mesh = new THREE.Mesh(builder.construir(), matGrama);
  mesh.receiveShadow = true;
  return mesh;
}

// Superfície global de chocolate ao leite com brilho animado
function criarChocolate(cena, texChoco) {
  const geo = new THREE.PlaneGeometry(180, 500, 1, 1);
  geo.rotateX(-Math.PI / 2);

  const matBase = new THREE.MeshLambertMaterial({
    map: texChoco.texBase,
    color: 0xffffff,
    emissive: 0x261004,
    emissiveIntensity: 0.35,
  });
  const planoBase = new THREE.Mesh(geo, matBase);
  planoBase.position.set(0, Y_CHOCOLATE, -195);
  planoBase.receiveShadow = true;
  cena.add(planoBase);

  const matBrilho = new THREE.MeshLambertMaterial({
    map: texChoco.texBrilho,
    color: 0xffe8c8,
    emissive: 0x5c3418,
    emissiveIntensity: 0.4,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
  });
  const planoBrilho = new THREE.Mesh(geo, matBrilho);
  planoBrilho.position.set(0, Y_CHOCOLATE + 0.03, -195);
  cena.add(planoBrilho);

  return { matBrilho };
}

// Grande cascata de chocolate na lateral esquerda do rio (s~118, x~-19) com espuma e partículas
function criarCascata(texChoco, texEspumaPart, matArenito) {
  const grupo = new THREE.Group();
  const sCentro = 118;
  const zCentro = -sCentro;
  const larg = 8.4;
  const segV = 12;

  // Malha curva caindo do penhasco (x=-22.8, y=9.4) até o rio (x=-16.4, y=Y_CHOCOLATE-0.6)
  function criarLamina(deslocX) {
    const builder = criarConstrutorMalha();
    const pontos = [];
    for (let i = 0; i <= segV; i++) {
      const t = i / segV;
      const x = lerp(-22.8, -16.4, Math.pow(t, 0.72)) + deslocX;
      const y = lerp(9.4, Y_CHOCOLATE - 0.6, t * t * 0.78 + t * 0.22);
      pontos.push({ x, y, v: t * 2.2 });
    }
    for (let i = 0; i < segV; i++) {
      const p0 = pontos[i];
      const p1 = pontos[i + 1];
      const z0 = zCentro - larg * 0.5;
      const z1 = zCentro + larg * 0.5;
      // Normal apontando para +X/+Y (voltada para o rio e iluminada pelo sol)
      builder.addQuad(
        [p0.x, p0.y, z0],
        [p0.x, p0.y, z1],
        [p1.x, p1.y, z1],
        [p1.x, p1.y, z0],
        [0, p0.v],
        [1, p0.v],
        [1, p1.v],
        [0, p1.v]
      );
    }
    return builder.construir();
  }

  const matCasc = new THREE.MeshLambertMaterial({
    map: texChoco.texCascata,
    color: 0xffffff,
    emissive: 0x2a1205,
    emissiveIntensity: 0.3,
    side: THREE.DoubleSide,
  });
  const meshCasc = new THREE.Mesh(criarLamina(0), matCasc);
  grupo.add(meshCasc);

  const matEspCasc = new THREE.MeshLambertMaterial({
    map: texChoco.texEspumaCascata,
    color: 0xfff0d8,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const meshEspCasc = new THREE.Mesh(criarLamina(0.24), matEspCasc);
  grupo.add(meshEspCasc);

  // Calha de chocolate no alto do penhasco alimentando a queda
  const calhaGeo = new THREE.BoxGeometry(6, 1.2, larg + 1.0);
  const calha = new THREE.Mesh(calhaGeo, matCasc);
  calha.position.set(-25.5, 9.0, zCentro);
  grupo.add(calha);

  // Pedras grandes emoldurando a cascata
  const geoPedra = new THREE.DodecahedronGeometry(3.2, 0);
  const posPedras = [
    [-22.5, 6.2, zCentro - 5.8, 1.2, 1.6, 1.1],
    [-22.5, 6.0, zCentro + 5.8, 1.3, 1.5, 1.2],
    [-20.0, 1.2, zCentro - 6.2, 1.4, 1.2, 1.1],
    [-20.2, 1.0, zCentro + 6.4, 1.3, 1.1, 1.3],
    [-25.2, 10.6, zCentro - 5.2, 1.1, 0.9, 1.0],
    [-25.0, 10.4, zCentro + 5.2, 1.0, 0.85, 1.1],
  ];
  for (let i = 0; i < posPedras.length; i++) {
    const p = posPedras[i];
    const rocha = new THREE.Mesh(geoPedra, matArenito);
    rocha.position.set(p[0], p[1], p[2]);
    rocha.scale.set(p[3], p[4], p[5]);
    rocha.rotation.set(i * 0.7, i * 1.1, i * 0.4);
    grupo.add(rocha);
  }

  // Discos de espuma clara pulsando na base da queda
  const matEspumaBase = new THREE.MeshLambertMaterial({
    color: 0xfbe7cc,
    emissive: 0x4d3a24,
    emissiveIntensity: 0.35,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
  });
  const discosEspuma = [];
  const geoDisco = new THREE.CircleGeometry(2.6, 14);
  geoDisco.rotateX(-Math.PI / 2);
  for (let i = 0; i < 4; i++) {
    const disco = new THREE.Mesh(geoDisco, matEspumaBase);
    const zOff = (i - 1.5) * 2.1;
    disco.position.set(-16.1 + (i % 2) * 0.7, Y_CHOCOLATE + 0.08 + i * 0.01, zCentro + zOff);
    grupo.add(disco);
    discosEspuma.push(disco);
  }

  // Partículas de espuma clara respingando
  const qtd = 90;
  const posicoes = new Float32Array(qtd * 3);
  const fases = new Float32Array(qtd);
  const desviosZ = new Float32Array(qtd);
  const velX = new Float32Array(qtd);
  const alturaMax = new Float32Array(qtd);
  const rng = criarRng(9118);

  for (let i = 0; i < qtd; i++) {
    fases[i] = rng();
    desviosZ[i] = (rng() - 0.5) * (larg + 1.4);
    velX[i] = 1.6 + rng() * 3.0;
    alturaMax[i] = 1.6 + rng() * 2.6;
    posicoes[i * 3] = -16.4;
    posicoes[i * 3 + 1] = Y_CHOCOLATE + 0.2;
    posicoes[i * 3 + 2] = zCentro + desviosZ[i];
  }

  const geoPart = new THREE.BufferGeometry();
  const attrPos = new THREE.BufferAttribute(posicoes, 3);
  geoPart.setAttribute('position', attrPos);
  const matPart = new THREE.PointsMaterial({
    map: texEspumaPart,
    color: 0xfff3df,
    size: 1.05,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  const pontos = new THREE.Points(geoPart, matPart);
  pontos.frustumCulled = false;
  grupo.add(pontos);

  return {
    grupo,
    atualizar(dt, t) {
      texChoco.texCascata.offset.y -= dt * 1.35;
      texChoco.texEspumaCascata.offset.y -= dt * 1.9;

      for (let i = 0; i < discosEspuma.length; i++) {
        const s = 0.88 + 0.22 * Math.sin(t * 3.4 + i * 1.5);
        discosEspuma[i].scale.set(s, 1, s * 1.15);
      }

      const arr = attrPos.array;
      for (let i = 0; i < qtd; i++) {
        let f = fases[i] + dt * (0.65 + (i % 5) * 0.08);
        if (f >= 1) f -= 1;
        fases[i] = f;
        arr[i * 3] = -16.6 + f * velX[i];
        arr[i * 3 + 1] = Y_CHOCOLATE + 0.15 + 4 * f * (1 - f) * alturaMax[i];
        arr[i * 3 + 2] = zCentro + desviosZ[i] + Math.sin(t * 2.2 + i) * 0.35;
      }
      attrPos.needsUpdate = true;
    },
  };
}

// Pórtico de entrada do parque em s=14 (vão livre > 10 m x 6 m)
function criarPortico(matArenito) {
  const grupo = new THREE.Group();
  const s = 14;
  const c = cx(s);
  const y = gy(s);
  const ang = -Math.atan2(cx(s + 1) - cx(s - 1), 2);

  grupo.position.set(c, y, -s);
  grupo.rotation.y = ang;

  const matPedraClara = new THREE.MeshLambertMaterial({ color: 0xcab08a });
  const matMadeira = new THREE.MeshLambertMaterial({ color: 0x6b3a1c });
  const matTelhado = new THREE.MeshLambertMaterial({ color: 0x2659b8 });
  const matOuro = new THREE.MeshLambertMaterial({ color: 0xeeb938 });

  // Duas colunas de pedra (vão livre entre faces internas: 10.8 m)
  const xCol = 6.35;
  const geoBaseCol = new THREE.BoxGeometry(2.3, 1.8, 2.3);
  const geoCorpoCol = new THREE.BoxGeometry(1.75, 7.2, 1.75);
  const geoCapitel = new THREE.BoxGeometry(2.25, 0.7, 2.25);
  const geoTelhadinho = new THREE.ConeGeometry(1.65, 2.0, 4);

  for (const lado of [-1, 1]) {
    const base = new THREE.Mesh(geoBaseCol, matArenito);
    base.position.set(lado * xCol, 0.2, 0);
    base.castShadow = true;
    base.receiveShadow = true;
    grupo.add(base);

    const corpo = new THREE.Mesh(geoCorpoCol, matPedraClara);
    corpo.position.set(lado * xCol, 4.3, 0);
    corpo.castShadow = true;
    corpo.receiveShadow = true;
    grupo.add(corpo);

    const cap = new THREE.Mesh(geoCapitel, matArenito);
    cap.position.set(lado * xCol, 8.15, 0);
    cap.castShadow = true;
    grupo.add(cap);

    const cone = new THREE.Mesh(geoTelhadinho, matTelhado);
    cone.position.set(lado * xCol, 9.5, 0);
    cone.rotation.y = Math.PI * 0.25;
    cone.castShadow = true;
    grupo.add(cone);

    const esfera = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), matOuro);
    esfera.position.set(lado * xCol, 10.55, 0);
    grupo.add(esfera);
  }

  // Arco estrutural superior (parte mais baixa a y=6.32 m > 6 m livres)
  const vigaPrincipal = new THREE.Mesh(new THREE.BoxGeometry(14.0, 0.66, 1.3), matMadeira);
  vigaPrincipal.position.set(0, 6.65, 0);
  vigaPrincipal.castShadow = true;
  grupo.add(vigaPrincipal);

  // Blocos em arco decorativo coroando o topo da placa
  const numArcos = 9;
  const geoBlocoArco = new THREE.BoxGeometry(1.55, 0.72, 1.05);
  for (let i = 0; i < numArcos; i++) {
    const u = (i / (numArcos - 1)) * 2 - 1;
    const xB = u * 5.6;
    const yB = 9.75 - u * u * 0.85;
    const bloco = new THREE.Mesh(geoBlocoArco, i % 2 === 0 ? matArenito : matPedraClara);
    bloco.position.set(xB, yB, 0);
    bloco.rotation.z = -u * 0.22;
    grupo.add(bloco);
  }

  // Placa "TERRA MÁGICA FLORYBAL" legível frente e verso, acima da viga
  const texPlaca = criarTexturaPlaca('TERRA MÁGICA FLORYBAL', 'portico');
  const matPlaca = new THREE.MeshLambertMaterial({ map: texPlaca });
  const quadroPlaca = new THREE.Mesh(new THREE.BoxGeometry(10.8, 2.2, 1.42), [
    matMadeira,
    matMadeira,
    matMadeira,
    matMadeira,
    matPlaca,
    matPlaca,
  ]);
  quadroPlaca.position.set(0, 8.02, 0);
  quadroPlaca.castShadow = true;
  grupo.add(quadroPlaca);

  return grupo;
}

// Cabana de duendes simples e colorida em s~45 fora da trilha
function criarCabanaDuendes() {
  const grupo = new THREE.Group();
  const s = 45;
  const x = cx(s) + 12.2;
  const y = alturaTerreno(s, x) - 0.35;
  grupo.position.set(x, y, -s);
  grupo.rotation.y = -0.65;

  const matPedra = new THREE.MeshLambertMaterial({ color: 0x9c8e7c });
  const matParede = new THREE.MeshLambertMaterial({ color: 0xfff1cc });
  const matTelhado = new THREE.MeshLambertMaterial({ color: 0xd94436 });
  const matPinta = new THREE.MeshLambertMaterial({ color: 0xffe066 });
  const matMadeira = new THREE.MeshLambertMaterial({ color: 0x6c3d1e });
  const matJanela = new THREE.MeshLambertMaterial({
    color: 0xffe577,
    emissive: 0x996b10,
    emissiveIntensity: 0.45,
  });
  const matAzul = new THREE.MeshLambertMaterial({ color: 0x2f74c9 });
  const matFumaca = new THREE.MeshLambertMaterial({ color: 0xf4f8ff });

  // Fundação de pedra (entra no terreno para não flutuar na encosta)
  const base = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.6, 1.5, 10), matPedra);
  base.position.y = 0.25;
  base.castShadow = true;
  base.receiveShadow = true;
  grupo.add(base);

  // Paredes levemente cônicas
  const parede = new THREE.Mesh(new THREE.CylinderGeometry(2.65, 3.05, 3.1, 10), matParede);
  parede.position.y = 2.45;
  parede.castShadow = true;
  parede.receiveShadow = true;
  grupo.add(parede);

  // Telhado encantado em formato de cogumelo/cone curvado
  const telhadoBase = new THREE.Mesh(new THREE.ConeGeometry(4.2, 2.8, 12), matTelhado);
  telhadoBase.position.y = 5.15;
  telhadoBase.castShadow = true;
  grupo.add(telhadoBase);

  const ponta = new THREE.Mesh(new THREE.ConeGeometry(1.5, 2.2, 10), matTelhado);
  ponta.position.set(0.35, 6.9, -0.15);
  ponta.rotation.z = -0.25;
  ponta.castShadow = true;
  grupo.add(ponta);

  // Bolinhas amarelas alegres no telhado
  const geoBola = new THREE.SphereGeometry(0.36, 8, 6);
  const pintas = [
    [2.1, 4.7, 1.1],
    [-1.9, 4.9, 1.4],
    [0.2, 5.2, 2.3],
    [1.6, 5.6, -1.2],
    [-1.4, 5.3, -1.6],
  ];
  for (let i = 0; i < pintas.length; i++) {
    const p = new THREE.Mesh(geoBola, matPinta);
    p.position.set(pintas[i][0], pintas[i][1], pintas[i][2]);
    p.scale.set(1, 0.55, 1);
    grupo.add(p);
  }

  // Porta arredondada de madeira
  const porta = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.85, 0.35), matMadeira);
  porta.position.set(0, 1.85, 2.85);
  grupo.add(porta);
  const arcoPorta = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.35, 10), matMadeira);
  arcoPorta.rotation.x = Math.PI * 0.5;
  arcoPorta.position.set(0, 2.75, 2.85);
  grupo.add(arcoPorta);
  const macaneta = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), matPinta);
  macaneta.position.set(0.35, 1.9, 3.06);
  grupo.add(macaneta);

  // Duas janelas redondas iluminadas com moldura azul
  for (const lado of [-1, 1]) {
    const moldura = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.25, 12), matAzul);
    moldura.rotation.z = Math.PI * 0.5;
    moldura.position.set(lado * 2.78, 2.55, 0.6);
    moldura.rotation.y = lado * -0.22;
    grupo.add(moldura);

    const vidro = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 12), matJanela);
    vidro.rotation.z = Math.PI * 0.5;
    vidro.position.set(lado * 2.8, 2.55, 0.6);
    vidro.rotation.y = lado * -0.22;
    grupo.add(vidro);
  }

  // Chaminé tortinha com nuvenzinhas de fumaça
  const chamine = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 2.2, 8), matPedra);
  chamine.position.set(-1.55, 5.8, -0.4);
  chamine.rotation.z = 0.16;
  grupo.add(chamine);

  const fumacas = [
    [-1.75, 7.25, -0.4, 0.42],
    [-1.95, 7.95, -0.3, 0.56],
    [-2.25, 8.75, -0.2, 0.7],
  ];
  for (let i = 0; i < fumacas.length; i++) {
    const f = new THREE.Mesh(new THREE.SphereGeometry(fumacas[i][3], 8, 6), matFumaca);
    f.position.set(fumacas[i][0], fumacas[i][1], fumacas[i][2]);
    grupo.add(f);
  }

  return grupo;
}

// Placa "TERRITÓRIO DOS DINOSSAUROS" em s=218
function criarPlacaDinossauros() {
  const grupo = new THREE.Group();
  const s = 218;
  const x = cx(s) + 7.6;
  const y = alturaTerreno(s, x) - 0.25;
  grupo.position.set(x, y, -s);
  grupo.rotation.y = -0.35;

  const matPoste = new THREE.MeshLambertMaterial({ color: 0x5d3518 });
  const matMoldura = new THREE.MeshLambertMaterial({ color: 0x47260f });
  const texPlaca = criarTexturaPlaca('TERRITÓRIO DOS DINOSSAUROS', 'dino');
  const matFrente = new THREE.MeshLambertMaterial({ map: texPlaca });

  const geoPoste = new THREE.CylinderGeometry(0.18, 0.22, 4.4, 8);
  for (const px of [-1.7, 1.7]) {
    const poste = new THREE.Mesh(geoPoste, matPoste);
    poste.position.set(px, 2.0, 0);
    poste.castShadow = true;
    grupo.add(poste);
  }

  const painel = new THREE.Mesh(new THREE.BoxGeometry(4.8, 1.9, 0.24), [
    matMoldura,
    matMoldura,
    matMoldura,
    matMoldura,
    matFrente,
    matFrente,
  ]);
  painel.position.set(0, 3.1, 0);
  painel.castShadow = true;
  grupo.add(painel);

  return grupo;
}

// Vagalumes brilhantes na floresta encantada (s=150 a 215)
function criarVagalumes(texBrilho) {
  const qtd = 140;
  const pos = new Float32Array(qtd * 3);
  const baseX = new Float32Array(qtd);
  const baseY = new Float32Array(qtd);
  const baseZ = new Float32Array(qtd);
  const fase = new Float32Array(qtd);
  const vel = new Float32Array(qtd);
  const rng = criarRng(150215);

  for (let i = 0; i < qtd; i++) {
    const s = 150 + rng() * 65;
    const x = cx(s) + (rng() - 0.5) * 34;
    const yChao = Math.abs(x - cx(s)) < 6 ? gy(s) : alturaTerreno(s, x);
    const y = yChao + 0.9 + rng() * 4.8;
    baseX[i] = x;
    baseY[i] = y;
    baseZ[i] = -s;
    fase[i] = rng() * Math.PI * 2;
    vel[i] = 0.8 + rng() * 1.4;
    pos[i * 3] = x;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = -s;
  }

  const geo = new THREE.BufferGeometry();
  const attrPos = new THREE.BufferAttribute(pos, 3);
  geo.setAttribute('position', attrPos);
  const mat = new THREE.PointsMaterial({
    map: texBrilho,
    color: 0xffe872,
    size: 0.58,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const pontos = new THREE.Points(geo, mat);
  pontos.frustumCulled = false;

  return {
    pontos,
    atualizar(t) {
      const arr = attrPos.array;
      for (let i = 0; i < qtd; i++) {
        const a = t * vel[i] + fase[i];
        arr[i * 3] = baseX[i] + Math.sin(a * 0.9) * 0.95;
        arr[i * 3 + 1] = baseY[i] + Math.sin(a * 1.45) * 0.55;
        arr[i * 3 + 2] = baseZ[i] + Math.cos(a * 0.75) * 0.95;
      }
      attrPos.needsUpdate = true;
      mat.opacity = 0.72 + 0.22 * Math.sin(t * 2.5);
    },
  };
}

// Estátua estilizada do Gigante Semeador (~12,5 m) em s~382 segurando no alto uma semente de cacau
function criarGiganteSemeador(matArenito) {
  const grupo = new THREE.Group();
  const s = 382;
  grupo.position.set(cx(s), gy(s), -s);

  const matPedraDourada = new THREE.MeshLambertMaterial({ color: 0xd9ad52 });
  const matOuroEscuro = new THREE.MeshLambertMaterial({ color: 0xb6812b });
  const matOuroBrilho = new THREE.MeshLambertMaterial({
    color: 0xf6c93b,
    emissive: 0x704808,
    emissiveIntensity: 0.42,
  });
  const matFolhaOuro = new THREE.MeshLambertMaterial({ color: 0x8ea338 });
  const matPedraBase = new THREE.MeshLambertMaterial({ color: 0xb39a76 });

  // Pedestal escalonado (y = 0 até 2.0)
  const degrau1 = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.7, 0.85, 8), matArenito);
  degrau1.position.y = 0.42;
  degrau1.receiveShadow = true;
  degrau1.castShadow = true;
  grupo.add(degrau1);

  const degrau2 = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.9, 1.15, 8), matPedraBase);
  degrau2.position.y = 1.42;
  degrau2.receiveShadow = true;
  degrau2.castShadow = true;
  grupo.add(degrau2);

  // Placa frontal do pedestal
  const texPlaca = criarTexturaPlaca('GIGANTE SEMEADOR', 'estatua');
  const placa = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 0.62),
    new THREE.MeshLambertMaterial({ map: texPlaca })
  );
  placa.position.set(0, 1.42, 2.62);
  grupo.add(placa);

  // Pés e túnica escultural (y = 2.0 até 5.6)
  for (const lado of [-1, 1]) {
    const pe = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.55, 1.35), matOuroEscuro);
    pe.position.set(lado * 0.72, 2.28, 0.25);
    grupo.add(pe);
  }

  const tunica = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.85, 3.55, 10), matPedraDourada);
  tunica.position.y = 3.95;
  tunica.castShadow = true;
  grupo.add(tunica);

  const cinto = new THREE.Mesh(new THREE.CylinderGeometry(1.36, 1.36, 0.45, 10), matOuroEscuro);
  cinto.position.y = 5.55;
  grupo.add(cinto);

  // Tronco largo e manto nos ombros (y = 5.6 até 8.5)
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(1.72, 1.28, 2.85, 10), matPedraDourada);
  torso.position.y = 7.05;
  torso.castShadow = true;
  grupo.add(torso);

  const manto = new THREE.Mesh(new THREE.CylinderGeometry(1.92, 1.65, 0.85, 10), matOuroEscuro);
  manto.position.y = 8.15;
  grupo.add(manto);

  // Cabeça nobre com barba esculpida e coroa de folhas (y = 8.5 até 10.2)
  const pescoco = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 0.55, 8), matPedraDourada);
  pescoco.position.y = 8.65;
  grupo.add(pescoco);

  const cabeca = new THREE.Mesh(new THREE.SphereGeometry(0.92, 12, 10), matPedraDourada);
  cabeca.position.set(0, 9.45, 0.05);
  cabeca.scale.set(0.95, 1.08, 0.96);
  cabeca.castShadow = true;
  grupo.add(cabeca);

  const nariz = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 6), matPedraDourada);
  nariz.rotation.x = Math.PI * 0.5;
  nariz.position.set(0, 9.48, 0.92);
  grupo.add(nariz);

  const barba = new THREE.Mesh(new THREE.ConeGeometry(0.92, 1.85, 9), matOuroEscuro);
  barba.rotation.x = Math.PI;
  barba.position.set(0, 8.55, 0.45);
  grupo.add(barba);

  const coroa = new THREE.Mesh(new THREE.TorusGeometry(0.86, 0.17, 7, 14), matFolhaOuro);
  coroa.rotation.x = Math.PI * 0.5;
  coroa.position.set(0, 10.02, 0.04);
  grupo.add(coroa);

  // Braços erguidos segurando a semente de cacau no alto (y = 7.9 até 11.1)
  const geoBraco = new THREE.CylinderGeometry(0.36, 0.42, 2.25, 8);
  const geoAntebraco = new THREE.CylinderGeometry(0.32, 0.36, 2.1, 8);
  const geoMao = new THREE.SphereGeometry(0.42, 8, 8);

  for (const lado of [-1, 1]) {
    const ombro = new THREE.Mesh(new THREE.SphereGeometry(0.56, 8, 8), matOuroEscuro);
    ombro.position.set(lado * 1.78, 8.15, 0.05);
    grupo.add(ombro);

    const braco = new THREE.Mesh(geoBraco, matPedraDourada);
    braco.position.set(lado * 2.15, 9.2, 0.22);
    braco.rotation.z = lado * -0.35;
    braco.rotation.x = 0.14;
    braco.castShadow = true;
    grupo.add(braco);

    const ante = new THREE.Mesh(geoAntebraco, matPedraDourada);
    ante.position.set(lado * 1.55, 10.65, 0.38);
    ante.rotation.z = lado * 0.58;
    ante.rotation.x = 0.08;
    ante.castShadow = true;
    grupo.add(ante);

    const mao = new THREE.Mesh(geoMao, matPedraDourada);
    mao.position.set(lado * 0.88, 11.35, 0.42);
    grupo.add(mao);
  }

  // Semente de cacau dourada no alto (y ~ 11.8 m, topo ~ 12.9 m)
  const sementeGrupo = new THREE.Group();
  sementeGrupo.position.set(0, 11.82, 0.42);

  const corpoCacau = new THREE.Mesh(new THREE.SphereGeometry(0.86, 14, 12), matOuroBrilho);
  corpoCacau.scale.set(0.84, 1.32, 0.84);
  corpoCacau.castShadow = true;
  sementeGrupo.add(corpoCacau);

  // Gomos verticais da semente de cacau
  const geoGomo = new THREE.SphereGeometry(0.24, 8, 8);
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2;
    const gomo = new THREE.Mesh(geoGomo, matOuroEscuro);
    gomo.position.set(Math.cos(ang) * 0.62, 0, Math.sin(ang) * 0.62);
    gomo.scale.set(0.55, 3.6, 0.55);
    sementeGrupo.add(gomo);
  }

  const talo = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.42, 6), matOuroEscuro);
  talo.position.y = 1.24;
  sementeGrupo.add(talo);

  // Halo dourado suave girando devagar em volta da semente
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(1.48, 0.07, 8, 24),
    new THREE.MeshLambertMaterial({
      color: 0xffe875,
      emissive: 0xd99e18,
      emissiveIntensity: 0.7,
      transparent: true,
      opacity: 0.75,
    })
  );
  sementeGrupo.add(halo);
  grupo.add(sementeGrupo);

  return {
    grupo,
    atualizar(t) {
      halo.rotation.z = t * 0.55;
      halo.rotation.y = Math.sin(t * 0.8) * 0.35;
      sementeGrupo.position.y = 11.82 + Math.sin(t * 1.8) * 0.09;
    },
  };
}

// Dinossauros animados ao fundo (20 m para fora) no território dos dinossauros
function criarDinossaurosFundo(cena, gltfApato, gltfPara) {
  const dinos = [];

  function instanciarDino(gltf, alturaAlvo, s, x, rotY, faseTempo, ehCopia) {
    if (!gltf || !gltf.scene) return;
    const modelo = ehCopia ? SkeletonUtils.clone(gltf.scene) : gltf.scene;

    modelo.traverse((obj) => {
      if (obj.isMesh) {
        obj.material = Array.isArray(obj.material)
          ? obj.material.map((m) => converterParaLambert(m, false))
          : converterParaLambert(obj.material, false);
        obj.castShadow = true;
        obj.receiveShadow = true;
        if (obj.isSkinnedMesh) {
          obj.frustumCulled = false;
        }
      }
    });

    const mixer = new THREE.AnimationMixer(modelo);
    const clips = gltf.animations || [];
    const clip =
      clips.find((c) => /idle/i.test(c.name)) ||
      clips.find((c) => /walk/i.test(c.name)) ||
      clips[0] ||
      null;

    if (clip) {
      const acao = mixer.clipAction(clip);
      acao.play();
      mixer.update(0.15 + faseTempo);
    }

    // Normalizar altura usando Box3 após skinning
    modelo.updateMatrixWorld(true);
    modelo.traverse((obj) => {
      if (obj.isSkinnedMesh) {
        obj.skeleton.update();
        obj.boundingBox = null;
        obj.computeBoundingBox();
      }
    });

    const caixa = new THREE.Box3().setFromObject(modelo);
    const tam = new THREE.Vector3();
    caixa.getSize(tam);
    if (tam.y > 0.001 && Number.isFinite(tam.y)) {
      const esc = alturaAlvo / tam.y;
      modelo.scale.multiplyScalar(esc);
      modelo.updateMatrixWorld(true);
      modelo.traverse((obj) => {
        if (obj.isSkinnedMesh) {
          obj.skeleton.update();
          obj.boundingBox = null;
          obj.computeBoundingBox();
        }
      });
      const caixa2 = new THREE.Box3().setFromObject(modelo);
      if (Number.isFinite(caixa2.min.y)) {
        modelo.position.y -= caixa2.min.y;
      }
    }

    const grupo = new THREE.Group();
    grupo.add(modelo);
    grupo.position.set(x, alturaTerreno(s, x) - 0.15, -s);
    grupo.rotation.y = rotY;
    cena.add(grupo);

    // cores alegres (o pacote vem quase preto)
    modelo.traverse((o) => {
      if (!o.isMesh) return;
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => {
        if (m.userData.pintado) return;
        m.userData.pintado = true;
        const claro = (m.color.r + m.color.g + m.color.b) / 3;
        m.color.set(gltf === gltfApato ? 0x4f9fd8 : 0x6cc24a).multiplyScalar(0.6 + Math.min(0.6, claro * 4));
      });
    });

    dinos.push({ grupo, mixer, s });
  }

  // Apatosaurus (9 m) e Parasaurolophus (5 m) a ~20 m do centro da trilha
  instanciarDino(gltfApato, 9.0, 238, cx(238) - 21.0, 1.15, 0.0, false);
  instanciarDino(gltfApato, 9.0, 298, cx(298) + 21.5, -1.25, 1.4, true);
  instanciarDino(gltfPara, 5.0, 260, cx(260) + 20.0, -1.05, 0.6, false);
  instanciarDino(gltfPara, 5.0, 316, cx(316) - 20.0, 1.05, 2.1, true);

  return dinos;
}

// Montanhas distantes simples em anel que acompanham o jogador
function criarMontanhasDistantes(cena) {
  const grupo = new THREE.Group();
  const pos = [];
  const cores = [];
  const idx = [];

  const camadas = [
    { raio: 108, segs: 36, yBase: -12, altMin: 16, altMax: 34, cBase: [0.64, 0.84, 0.96], cTopo: [0.43, 0.66, 0.80], sem: 501 },
    { raio: 95, segs: 32, yBase: -12, altMin: 10, altMax: 24, cBase: [0.58, 0.80, 0.91], cTopo: [0.35, 0.59, 0.64], sem: 702 },
  ];

  for (const cam of camadas) {
    const rng = criarRng(cam.sem);
    const n = cam.segs;
    const baseVert = pos.length / 3;

    for (let i = 0; i <= n; i++) {
      const ang = (i / n) * Math.PI * 2;
      const x = Math.cos(ang) * cam.raio;
      const z = Math.sin(ang) * cam.raio;
      // Mantém os picos um pouco mais baixos exatamente no corredor frontal/traseiro
      const fatorLado = 0.55 + 0.45 * Math.abs(Math.cos(ang));
      const alt = (cam.altMin + rng() * (cam.altMax - cam.altMin)) * fatorLado;

      // Vértice da base
      pos.push(x, cam.yBase, z);
      cores.push(cam.cBase[0], cam.cBase[1], cam.cBase[2]);

      // Vértice do pico
      pos.push(x, alt, z);
      cores.push(cam.cTopo[0], cam.cTopo[1], cam.cTopo[2]);
    }

    for (let i = 0; i < n; i++) {
      const i0 = baseVert + i * 2;
      const i1 = i0 + 2;
      // Face voltada para dentro do anel (para o jogador)
      idx.push(i0, i1, i1 + 1, i0, i1 + 1, i0 + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cores, 3));
  geo.setIndex(idx);

  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    fog: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  grupo.add(mesh);
  cena.add(grupo);
  return grupo;
}

// Nuvens (Cloud1/Cloud2 ou reserva simples) que acompanham o jogador
function criarNuvens(cena, gltfCloud1, gltfCloud2) {
  const modelosBase = [];

  function prepararNuvem(gltf) {
    if (!gltf || !gltf.scene) return null;
    const raiz = gltf.scene;
    raiz.updateMatrixWorld(true);
    const caixa = new THREE.Box3().setFromObject(raiz);
    const tam = new THREE.Vector3();
    caixa.getSize(tam);
    const maior = Math.max(tam.x, tam.y, tam.z, 0.001);
    const esc = 14.0 / maior;

    raiz.traverse((obj) => {
      if (obj.isMesh) {
        obj.material = new THREE.MeshLambertMaterial({
          color: 0xffffff,
          emissive: 0x6c88a8,
          emissiveIntensity: 0.45,
          fog: false,
        });
      }
    });
    return { cena: raiz, esc };
  }

  const m1 = prepararNuvem(gltfCloud1);
  const m2 = prepararNuvem(gltfCloud2);
  if (m1) modelosBase.push(m1);
  if (m2) modelosBase.push(m2);

  // Reserva caso nenhum GLB de nuvem carregue
  function criarNuvemReserva() {
    const g = new THREE.Group();
    const mat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      emissive: 0x6c88a8,
      emissiveIntensity: 0.45,
      fog: false,
    });
    const esferas = [
      [0, 0, 0, 3.2],
      [-2.8, -0.4, 0.3, 2.3],
      [2.9, -0.5, -0.2, 2.4],
      [0.8, 0.7, 0.8, 2.1],
    ];
    for (let i = 0; i < esferas.length; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(esferas[i][3], 8, 6), mat);
      m.position.set(esferas[i][0], esferas[i][1], esferas[i][2]);
      m.scale.set(1.2, 0.72, 0.9);
      g.add(m);
    }
    return g;
  }

  const rng = criarRng(8844);
  const nuvens = [];
  const total = 18;
  const faixaZ = 180;

  for (let i = 0; i < total; i++) {
    let mesh;
    if (modelosBase.length > 0) {
      const escolhido = modelosBase[i % modelosBase.length];
      mesh = escolhido.cena.clone();
      const s = escolhido.esc * (0.75 + rng() * 0.75);
      mesh.scale.setScalar(s);
    } else {
      mesh = criarNuvemReserva();
      mesh.scale.setScalar(0.85 + rng() * 0.8);
    }

    const baseX = (rng() - 0.5) * 150;
    const baseY = 26 + rng() * 20;
    const offZ = -110 + (i / total) * faixaZ + (rng() - 0.5) * 10;
    const velX = (rng() < 0.5 ? -1 : 1) * (0.35 + rng() * 0.55);

    mesh.rotation.y = rng() * Math.PI * 2;
    mesh.position.set(baseX, baseY, offZ);
    cena.add(mesh);
    nuvens.push({ mesh, baseX, baseY, offZ, velX });
  }

  return {
    atualizar(t, sJogador) {
      const zJog = -sJogador;
      for (let i = 0; i < nuvens.length; i++) {
        const n = nuvens[i];
        let x = n.baseX + t * n.velX;
        if (x > 90) x = ((x + 90) % 180) - 90;
        else if (x < -90) x = 90 - ((-x - 90) % 180);

        // Mantém as nuvens sempre distribuídas de zJog-110 até zJog+70
        let zRel = (n.offZ - zJog) % faixaZ;
        if (zRel > 70) zRel -= faixaZ;
        if (zRel < -110) zRel += faixaZ;

        n.mesh.position.set(x, n.baseY, zJog + zRel);
      }
    },
  };
}

// Cercas na beira da entrada do parque (s = -6 a 58) usando Fence.glb em InstancedMesh
function criarCercasEntrada(gltfFence, pedacos) {
  let partesCerca = null;
  let compCerca = 3.0;
  let escalaCerca = 1.0;
  let rotAjuste = 0;
  let offsetY = 0;

  if (gltfFence && gltfFence.scene) {
    gltfFence.scene.updateMatrixWorld(true);
    const caixa = new THREE.Box3().setFromObject(gltfFence.scene);
    const tam = new THREE.Vector3();
    caixa.getSize(tam);
    if (tam.y > 0.001) {
      escalaCerca = 1.25 / tam.y;
      offsetY = -caixa.min.y * escalaCerca;
      const compX = tam.x * escalaCerca;
      const compZ = tam.z * escalaCerca;
      if (compX >= compZ) {
        // Cerca orientada ao longo do eixo X local: girar 90 graus para alinhar ao eixo Z da trilha
        rotAjuste = Math.PI * 0.5;
        compCerca = Math.max(1.8, Math.min(4.8, compX));
      } else {
        rotAjuste = 0;
        compCerca = Math.max(1.8, Math.min(4.8, compZ));
      }
    }
    partesCerca = extrairPartesModelo(gltfFence, false);
  }

  // Reserva simples caso Fence.glb não exista
  if (!partesCerca) {
    const matMad = new THREE.MeshLambertMaterial({ color: 0x8b5a2b });
    const geoPoste = new THREE.BoxGeometry(0.18, 1.15, 2.8);
    geoPoste.translate(0, 0.575, 0);
    partesCerca = { partes: [{ geometry: geoPoste, material: matMad }], tris: 12 };
    compCerca = 2.9;
    escalaCerca = 1.0;
    rotAjuste = 0;
    offsetY = 0;
  }

  const matrizesPorPedaco = pedacos.map(() => []);
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const esc = new THREE.Vector3(escalaCerca, escalaCerca, escalaCerca);
  const eixoY = new THREE.Vector3(0, 1, 0);

  for (let s = -5; s <= 57.5; s += compCerca * 0.96) {
    // Deixa vão livre ao lado das colunas do pórtico em s=14
    if (s > 11.2 && s < 16.8) continue;

    const pIdx = Math.max(0, Math.min(pedacos.length - 1, Math.floor((s - S_MIN) / TAM_PEDACO)));
    const c = cx(s);
    const tangAng = -Math.atan2(cx(s + 1) - cx(s - 1), 2);
    const dist = larguraTrilhaBase(s) + 1.35;

    for (const lado of [-1, 1]) {
      const x = c + lado * dist;
      const y = alturaTerreno(s, x) - 0.1 + offsetY;
      pos.set(x, y, -s);
      quat.setFromAxisAngle(eixoY, tangAng + rotAjuste);
      const m = new THREE.Matrix4().compose(pos, quat, esc);
      matrizesPorPedaco[pIdx].push(m);
    }
  }

  for (let p = 0; p < pedacos.length; p++) {
    const lista = matrizesPorPedaco[p];
    if (lista.length === 0) continue;
    for (const parte of partesCerca.partes) {
      const inst = new THREE.InstancedMesh(parte.geometry, parte.material, lista.length);
      for (let i = 0; i < lista.length; i++) {
        inst.setMatrixAt(i, lista[i]);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.castShadow = true;
      inst.receiveShadow = true;
      pedacos[p].grupo.add(inst);
    }
  }
}

// Verifica se um ponto interfere com marcos importantes da fase
function estaEmAreaReservada(s, x, distBorda) {
  // Pórtico de entrada em s=14
  if (s > 9 && s < 19 && distBorda < 5.5) return true;
  // Cabana de duendes em s~45 à direita
  if (s > 39 && s < 51 && x > cx(s) + 6 && x < cx(s) + 18.5) return true;
  // Cascata de chocolate em s~118 à esquerda
  if (s > 107 && s < 129 && x < -12) return true;
  // Placa dos dinossauros em s=218 à direita
  if (s > 214 && s < 222 && x > cx(s) + 4 && x < cx(s) + 12) return true;
  // Dinossauros ao fundo (~20 m)
  if (Math.hypot(s - 238, x - (cx(238) - 21)) < 7.5) return true;
  if (Math.hypot(s - 298, x - (cx(298) + 21.5)) < 7.5) return true;
  if (Math.hypot(s - 260, x - (cx(260) + 20)) < 6.0) return true;
  if (Math.hypot(s - 316, x - (cx(316) - 20)) < 6.0) return true;
  // Estátua do Gigante Semeador em s~382
  if (s > 373 && Math.abs(x) < 10) return true;
  return false;
}

// Popula decoração com InstancedMesh por tipo e por pedaço de ~45 m (orçamento < 250 mil triângulos visíveis)
function popularDecoracao(pedacos, modelosKit) {
  const rng = criarRng(20260417);
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const esc = new THREE.Vector3();
  const eixoY = new THREE.Vector3(0, 1, 0);

  // Registro das matrizes por pedaço e por tipo de modelo
  const mapas = pedacos.map(() => new Map());

  function adicionarInstancia(tipo, s, lado, distBorda, escala, rotY, afundar = 0.08) {
    if (!modelosKit[tipo]) return false;
    const pIdx = Math.floor((s - S_MIN) / TAM_PEDACO);
    if (pIdx < 0 || pIdx >= pedacos.length) return false;

    // Nunca colocar objetos a menos de 1 m da borda da trilha
    if (distBorda < 1.25) return false;

    const c = cx(s);
    const x = c + lado * (bordaInterna(s) + distBorda);
    if (estaEmAreaReservada(s, x, distBorda)) return false;

    const y = alturaTerreno(s, x) - afundar;
    pos.set(x, y, -s);
    quat.setFromAxisAngle(eixoY, rotY);
    esc.setScalar(escala);
    const m = new THREE.Matrix4().compose(pos, quat, esc);

    let lista = mapas[pIdx].get(tipo);
    if (!lista) {
      lista = [];
      mapas[pIdx].set(tipo, lista);
    }
    lista.push(m);
    return true;
  }

  function escolher(arr) {
    return arr[Math.floor(rng() * arr.length)];
  }

  for (let p = 0; p < pedacos.length; p++) {
    const s0 = pedacos[p].sMin;
    const s1 = pedacos[p].sMax;
    const sMed = (s0 + s1) * 0.5;

    const ehEntrada = sMed < 84;
    const ehRio = sMed >= 84 && sMed < 150;
    const ehFloresta = sMed >= 150 && sMed < 215;
    const ehDino = sMed >= 215 && sMed < 334;
    const ehChegada = sMed >= 334;

    // 1. Árvores (a partir de 5,5 m da borda; árvores grandes inclinadas mais afastadas e viradas para fora)
    const qtdArvores = ehRio ? 4 : 5;
    for (let i = 0; i < qtdArvores; i++) {
      const s = s0 + (i + 0.15 + rng() * 0.7) * ((s1 - s0) / qtdArvores);
      const lado = i % 2 === 0 ? -1 : 1;

      let tipo;
      if (s >= 150 && s < 215) {
        tipo = i % 2 === 0 ? 'CherryBlossom_1' : escolher(['CommonTree_1', 'CommonTree_3', 'CommonTree_5']);
      } else if (s >= 215 && s < 334) {
        tipo = i % 3 === 0 ? 'TallThick_1' : i % 3 === 1 ? 'TwistedTree_1' : escolher(['CommonTree_3', 'CommonTree_5']);
      } else if (s >= 334) {
        tipo = i % 2 === 0 ? 'CherryBlossom_1' : escolher(['CommonTree_1', 'CommonTree_5']);
      } else {
        tipo = i === 0 ? 'TallThick_1' : escolher(['CommonTree_1', 'CommonTree_3', 'CommonTree_5']);
      }

      let dist;
      let rotY = rng() * Math.PI * 2;
      let escala = 0.88 + rng() * 0.28;

      if (tipo === 'TwistedTree_1') {
        // Copa inclina para +X local: apontar para longe da trilha
        dist = 11.5 + rng() * 12.0;
        rotY = (lado === 1 ? 0 : Math.PI) + (rng() - 0.5) * 0.9;
        escala = 0.8 + rng() * 0.22;
      } else if (tipo === 'CherryBlossom_1') {
        // Copa inclina para -Z local: apontar para longe da trilha
        dist = 9.0 + rng() * 11.0;
        rotY = (lado === 1 ? -Math.PI * 0.5 : Math.PI * 0.5) + (rng() - 0.5) * 0.9;
        escala = 0.78 + rng() * 0.24;
      } else if (tipo === 'TallThick_1') {
        dist = 8.0 + rng() * 12.0;
        escala = 0.82 + rng() * 0.24;
      } else {
        dist = 5.6 + rng() * 13.0;
      }

      adicionarInstancia(tipo, s, lado, dist, escala, rotY, 0.25);
    }

    // 2. Moitas (maior densidade perto da trilha)
    const qtdMoitas = ehChegada ? 9 : ehRio ? 6 : 7;
    for (let i = 0; i < qtdMoitas; i++) {
      const s = s0 + rng() * (s1 - s0);
      const lado = rng() < 0.5 ? -1 : 1;
      const tipo = ehChegada || ehEntrada
        ? escolher(['Bush_Common_Flowers', 'Bush_Large_Flowers', 'Bush_Common'])
        : escolher(['Bush_Common', 'Bush_Common_Flowers', 'Bush_Large_Flowers']);
      const dist = tipo === 'Bush_Large_Flowers' ? 2.4 + rng() * 8.0 : 1.5 + rng() * 6.5;
      const escala = 0.75 + rng() * 0.42;
      adicionarInstancia(tipo, s, lado, dist, escala, rng() * Math.PI * 2, 0.12);
    }

    // 3. Flores perto da trilha (bem abundantes na chegada e entrada)
    const qtdFlores = ehChegada ? 20 : ehEntrada ? 14 : ehFloresta ? 13 : ehDino ? 6 : 8;
    for (let i = 0; i < qtdFlores; i++) {
      const s = s0 + rng() * (s1 - s0);
      const lado = i % 2 === 0 ? -1 : 1;
      const tipo = i % 2 === 0 ? 'Flower_3_Group' : 'Flower_4_Group';
      const dist = 1.35 + rng() * 4.8;
      const escala = 0.45 + rng() * 0.25;
      adicionarInstancia(tipo, s, lado, dist, escala, rng() * Math.PI * 2, 0.05);
    }

    // 4. Samambaias (Fern_1 tem ~9 m de largura: escalar ~0.3)
    const qtdSamambaias = ehDino ? 18 : ehFloresta ? 14 : 11;
    for (let i = 0; i < qtdSamambaias; i++) {
      const s = s0 + rng() * (s1 - s0);
      const lado = rng() < 0.5 ? -1 : 1;
      const dist = 1.6 + rng() * 7.5;
      const escala = 0.25 + rng() * 0.10;
      adicionarInstancia('Fern_1', s, lado, dist, escala, rng() * Math.PI * 2, 0.08);
    }

    // 5. Grama alta na beira da trilha
    const qtdGrama = ehRio ? 8 : 13;
    for (let i = 0; i < qtdGrama; i++) {
      const s = s0 + rng() * (s1 - s0);
      const lado = i % 2 === 0 ? -1 : 1;
      const dist = 1.3 + rng() * 4.5;
      const escala = 0.55 + rng() * 0.35;
      adicionarInstancia('Grass_Common_Tall', s, lado, dist, escala, rng() * Math.PI * 2, 0.06);
    }

    // 6. Pedras (mais densas no território dos dinossauros e nas margens do rio)
    const qtdPedras = ehDino ? 6 : ehRio ? 5 : 3;
    for (let i = 0; i < qtdPedras; i++) {
      const s = s0 + rng() * (s1 - s0);
      const lado = i % 2 === 0 ? -1 : 1;
      const tipo = ehDino
        ? escolher(['Rock_Big_1', 'Rock_Big_2', 'Rock_Medium_1'])
        : escolher(['Rock_Medium_1', 'Rock_Big_1', 'Rock_Big_2']);
      const dist = tipo === 'Rock_Medium_1' ? 2.4 + rng() * 9.0 : 4.8 + rng() * 13.0;
      const escala = 0.72 + rng() * 0.45;
      adicionarInstancia(tipo, s, lado, dist, escala, rng() * Math.PI * 2, 0.28);
    }

    // 7. Tema Floresta Encantada (150 a 215): cogumelos gigantes (escala 3 a 5)
    const fA = Math.max(150, s0);
    const fB = Math.min(215, s1);
    if (fB > fA) {
      const qtdCog = Math.max(3, Math.round(((fB - fA) / TAM_PEDACO) * 8));
      for (let i = 0; i < qtdCog; i++) {
        const s = fA + rng() * (fB - fA);
        const lado = i % 2 === 0 ? -1 : 1;
        const escala = 3.0 + rng() * 2.0;
        const dist = 3.2 + rng() * 10.5;
        adicionarInstancia('Mushroom_RedCap', s, lado, dist, escala, rng() * Math.PI * 2, 0.18);
      }
    } else if (!ehRio) {
      // Alguns cogumelos pequenos espalhados pelas outras áreas
      for (let i = 0; i < 3; i++) {
        const s = s0 + rng() * (s1 - s0);
        const lado = rng() < 0.5 ? -1 : 1;
        adicionarInstancia('Mushroom_RedCap', s, lado, 1.8 + rng() * 5.0, 0.7 + rng() * 0.5, rng() * Math.PI * 2, 0.05);
      }
    }

    // 8. Tema Território dos Dinossauros (215 a 334): plantas pré-históricas grandes
    const dA = Math.max(215, s0);
    const dB = Math.min(334, s1);
    if (dB > dA) {
      const qtdPlant = Math.max(5, Math.round(((dB - dA) / TAM_PEDACO) * 14));
      for (let i = 0; i < qtdPlant; i++) {
        const s = dA + rng() * (dB - dA);
        const lado = i % 2 === 0 ? -1 : 1;
        const tipo = i % 2 === 0 ? 'Plant_1_Big' : 'Plant_7_Big';
        const dist = tipo === 'Plant_1_Big' ? 2.6 + rng() * 9.5 : 1.5 + rng() * 6.5;
        const escala = tipo === 'Plant_1_Big' ? 0.85 + rng() * 0.45 : 1.2 + rng() * 0.8;
        adicionarInstancia(tipo, s, lado, dist, escala, rng() * Math.PI * 2, 0.08);
      }
    }
  }

  // Cria os InstancedMesh por tipo dentro de cada pedaço
  for (let p = 0; p < pedacos.length; p++) {
    const grupo = pedacos[p].grupo;
    for (const [tipo, lista] of mapas[p].entries()) {
      const modelo = modelosKit[tipo];
      if (!modelo || lista.length === 0) continue;
      for (const parte of modelo.partes) {
        const inst = new THREE.InstancedMesh(parte.geometry, parte.material, lista.length);
        for (let i = 0; i < lista.length; i++) {
          inst.setMatrixAt(i, lista[i]);
        }
        inst.instanceMatrix.needsUpdate = true;
        inst.computeBoundingSphere();
        inst.frustumCulled = true;
        grupo.add(inst);
      }
    }
  }
}

export async function criarMundo(cena, loader) {
  // Céu em gradiente e neblina azul clara (45 a 120 m)
  cena.background = criarTexturaCeu();
  cena.fog = new THREE.Fog(COR_NEBLINA, 40, 92);

  const texLoader = new THREE.TextureLoader();

  // Lista dos modelos do kit de natureza
  const nomesKit = [
    'CommonTree_1',
    'CommonTree_3',
    'CommonTree_5',
    'TwistedTree_1',
    'CherryBlossom_1',
    'TallThick_1',
    'Bush_Common',
    'Bush_Common_Flowers',
    'Bush_Large_Flowers',
    'Flower_3_Group',
    'Flower_4_Group',
    'Mushroom_RedCap',
    'Rock_Big_1',
    'Rock_Big_2',
    'Rock_Medium_1',
    'Fern_1',
    'Plant_1_Big',
    'Plant_7_Big',
    'Grass_Common_Tall',
  ];

  // Carregamento paralelo de texturas e modelos com proteção individual contra falhas
  const [
    texPiso,
    texArenito,
    texGrama,
    gltfFence,
    gltfApato,
    gltfPara,
    gltfCloud1,
    gltfCloud2,
    ...gltfsKit
  ] = await Promise.all([
    carregarTexturaRepetida(texLoader, 'img/piso.jpg', 'piso'),
    carregarTexturaRepetida(texLoader, 'img/arenito.jpg', 'arenito'),
    carregarTexturaRepetida(texLoader, 'img/grama.jpg', 'grama'),
    carregarModeloSeguro(loader, 'modelos/Fence.glb'),
    carregarModeloSeguro(loader, 'modelos/Apatosaurus.glb'),
    carregarModeloSeguro(loader, 'modelos/Parasaurolophus.glb'),
    carregarModeloSeguro(loader, 'modelos/Cloud1.glb'),
    carregarModeloSeguro(loader, 'modelos/Cloud2.glb'),
    ...nomesKit.map((nome) => carregarModeloSeguro(loader, `modelos/kit/${nome}.gltf`)),
  ]);

  const modelosKit = {};
  for (let i = 0; i < nomesKit.length; i++) {
    const extraido = extrairPartesModelo(gltfsKit[i], true);
    if (extraido) {
      modelosKit[nomesKit[i]] = extraido;
    }
  }

  // Materiais base do terreno e da trilha (MeshLambertMaterial para 60 fps)
  const matPiso = new THREE.MeshLambertMaterial({ map: texPiso, color: 0xffffff });
  const matArenito = new THREE.MeshLambertMaterial({ map: texArenito, color: 0xffffff });
  const matGrama = new THREE.MeshLambertMaterial({ map: texGrama, color: 0xffffff });

  // 1. Trilha principal
  const segmentosTrilha = criarTrilha(cena, matPiso, matArenito);

  // 2. Pedaços de ~45 m para frustum culling e corte além de 130 m
  const pedacos = [];
  for (let s0 = S_MIN; s0 < S_MAX; s0 += TAM_PEDACO) {
    const s1 = Math.min(S_MAX, s0 + TAM_PEDACO);
    const grupo = criarTerrenoPedaco(s0, s1, matGrama, matArenito);
    cena.add(grupo);
    pedacos.push({ grupo, sMin: s0, sMax: s1 });
  }

  function pedacoPara(s) {
    const idx = Math.max(0, Math.min(pedacos.length - 1, Math.floor((s - S_MIN) / TAM_PEDACO)));
    return pedacos[idx].grupo;
  }

  // Fecha o terreno verde atrás da praça de chegada
  pedacoPara(395).add(criarFundoChegada(matGrama));

  // 3. Chocolate e cascata com espuma
  const texChoco = criarTexturasChocolate();
  const chocolate = criarChocolate(cena, texChoco);
  const texEspumaPart = criarTexturaParticula('rgba(255,248,235,0.95)', 'rgba(248,225,195,0.5)');
  const cascata = criarCascata(texChoco, texEspumaPart, matArenito);
  pedacoPara(118).add(cascata.grupo);

  // 4. Decoração instanciada por pedaço + cercas na entrada
  popularDecoracao(pedacos, modelosKit);
  criarCercasEntrada(gltfFence, pedacos);

  // 5. Marcos das zonas
  pedacoPara(14).add(criarPortico(matArenito));
  pedacoPara(45).add(criarCabanaDuendes());

  const texVagalume = criarTexturaParticula('rgba(255,252,190,1)', 'rgba(220,255,110,0.45)');
  const vagalumes = criarVagalumes(texVagalume);
  cena.add(vagalumes.pontos);

  pedacoPara(218).add(criarPlacaDinossauros());
  const dinosFundo = criarDinossaurosFundo(cena, gltfApato, gltfPara);

  const gigante = criarGiganteSemeador(matArenito);
  pedacoPara(382).add(gigante.grupo);

  // 6. Nuvens e montanhas distantes que acompanham o jogador
  const montanhas = criarMontanhasDistantes(cena);
  const nuvens = criarNuvens(cena, gltfCloud1, gltfCloud2);

  // Laço de atualização sem alocações
  function atualizar(dt, t, sJogador) {
    const d = dt > 0 ? (dt < 0.1 ? dt : 0.1) : 0;
    const tempo = Number.isFinite(t) ? t : 0;
    const s = Number.isFinite(sJogador) ? sJogador : 0;

    // Esconder pedaços e segmentos da trilha além de 130 m
    for (let i = 0; i < pedacos.length; i++) {
      const p = pedacos[i];
      p.grupo.visible = s >= p.sMin - DIST_VISIVEL && s <= p.sMax + DIST_VISIVEL;
    }
    for (let i = 0; i < segmentosTrilha.length; i++) {
      const seg = segmentosTrilha[i];
      seg.grupo.visible = s >= seg.sMin - DIST_VISIVEL && s <= seg.sMax + DIST_VISIVEL;
    }

    // Ondulação e brilho suave do chocolate
    texChoco.texBase.offset.x = tempo * 0.018;
    texChoco.texBase.offset.y = tempo * 0.042;
    texChoco.texBrilho.offset.x = -tempo * 0.025;
    texChoco.texBrilho.offset.y = tempo * 0.032;
    chocolate.matBrilho.opacity = 0.25 + 0.08 * Math.sin(tempo * 1.4);

    // Cascata de chocolate (só anima quando dentro de 130 m)
    if (s >= 118 - DIST_VISIVEL && s <= 118 + DIST_VISIVEL) {
      cascata.atualizar(d, tempo);
    }

    // Vagalumes da floresta encantada
    const vagVis = s >= 150 - DIST_VISIVEL && s <= 215 + DIST_VISIVEL;
    vagalumes.pontos.visible = vagVis;
    if (vagVis) {
      vagalumes.atualizar(tempo);
    }

    // Dinossauros animados ao fundo
    for (let i = 0; i < dinosFundo.length; i++) {
      const dino = dinosFundo[i];
      const vis = Math.abs(s - dino.s) <= DIST_VISIVEL;
      dino.grupo.visible = vis;
      if (vis) {
        dino.mixer.update(d);
      }
    }

    // Aura dourada do Gigante Semeador
    if (s >= 382 - DIST_VISIVEL) {
      gigante.atualizar(tempo);
    }

    // Montanhas e nuvens acompanham o jogador
    montanhas.position.z = -s;
    nuvens.atualizar(tempo, s);
  }

  // Posiciona visibilidade e horizonte já no primeiro quadro
  atualizar(0, 0, 0);

  return { atualizar };
}
