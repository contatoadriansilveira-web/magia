import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as clonarSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { SEGS, RIO, Y_CHOCOLATE, PERSEGUICAO, S_META, cx, gy, segEm } from './trajeto.js';
import { criarMundo } from './mundo.js';
import { hud, toque } from './hud.js';
import * as som from './som.js';

// ============================================================================
// Constantes de fisica, jogabilidade e camera
// ============================================================================
const DT_FIXO = 1 / 120;
const GRAVIDADE = 30;
const VEL_MAX = 8;
const ACEL_CHAO = 68;
const DESACEL_CHAO = 68;
const ACEL_AR = 46;
const DESACEL_AR = 28;
const VEL_PULO = 11.5;
const VEL_PULO_DUPLO = 10;
const QUEDA_MAX = 22;
const VEL_QUICA_CAIXA = 9;
const VEL_MOLA = 17;
const VEL_QUICA_DINO = 9.5;

const MEIA_LARG_JOG = 0.35;
const ALT_JOG = 1.55;
const TOL_DEGRAU = 0.35;
const TEMPO_BUFFER_PULO = 0.12;
const TEMPO_COYOTE = 0.12;
const DURACAO_GIRO = 0.45;
const RECARGA_GIRO = 0.2;

const S_GATILHO_PERSEGUICAO = 226;
const S_CHECKPOINT_PERSEGUICAO = 217;
const S_MIN_MUNDO = -10;
const S_MAX_MUNDO = 381;

const CHECKPOINTS_S = [82, 105.5, 128, 152, 217, 338];

// ============================================================================
// Objetos temporarios pre-alocados (evita alocacoes no laco de atualizacao)
// ============================================================================
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _m4 = new THREE.Matrix4();
const _dummy = new THREE.Object3D();
const _cor = new THREE.Color();
const _camPosNormal = new THREE.Vector3();
const _camAlvoNormal = new THREE.Vector3();
const _camPosPers = new THREE.Vector3();
const _camAlvoPers = new THREE.Vector3();
const _camPosFinal = new THREE.Vector3();
const _camAlvoFinal = new THREE.Vector3();

const _entrada = {
  frente: 0,
  direita: 0,
  puloSegurado: false,
  puloBorda: false,
  giroBorda: false,
};

// ============================================================================
// Utilitarios matematicos e de trajeto
// ============================================================================
function limitar(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerpar(a, b, t) {
  return a + (b - a) * t;
}

function suavizar(t) {
  const c = limitar(t, 0, 1);
  return c * c * (3 - 2 * c);
}

function deltaAngulo(atual, alvo) {
  let d = alvo - atual;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function normalizarNomeClipe(nome) {
  return (nome || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

// Retorna meia largura do muro ativo em s, ou 0 se nao houver muro lateral
function larguraMuroEm(s) {
  const seg = segEm(s);
  if (seg) return seg.muro ? seg.w : 0;
  for (let i = 0; i < SEGS.length - 1; i++) {
    const a = SEGS[i];
    const b = SEGS[i + 1];
    if (s > a.b && s < b.a) {
      if (a.muro && b.muro) {
        const t = (s - a.b) / (b.a - a.b);
        return lerpar(a.w, b.w, t);
      }
      return 0;
    }
  }
  return 0;
}

// ============================================================================
// Texturas procedurais leves em canvas
// ============================================================================
function criarTexturaSombra() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, 'rgba(18, 10, 6, 0.56)');
  g.addColorStop(0.65, 'rgba(18, 10, 6, 0.28)');
  g.addColorStop(1, 'rgba(18, 10, 6, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function criarTexturaCaixa(fundo, borda, simbolo, corSimbolo) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');

  ctx.fillStyle = fundo;
  ctx.fillRect(0, 0, 128, 128);

  // Tabuas sutis
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.16)';
  ctx.lineWidth = 3;
  for (let y = 32; y < 128; y += 32) {
    ctx.beginPath();
    ctx.moveTo(12, y);
    ctx.lineTo(116, y);
    ctx.stroke();
  }

  // Moldura reforcada
  ctx.strokeStyle = borda;
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, 114, 114);

  if (simbolo === 'seta') {
    ctx.fillStyle = corSimbolo;
    ctx.beginPath();
    ctx.moveTo(64, 24);
    ctx.lineTo(96, 62);
    ctx.lineTo(77, 62);
    ctx.lineTo(77, 102);
    ctx.lineTo(51, 102);
    ctx.lineTo(51, 62);
    ctx.lineTo(32, 62);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#153a7a';
    ctx.stroke();
  } else if (simbolo === 'C') {
    ctx.fillStyle = corSimbolo;
    ctx.font = 'bold 74px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#134e22';
    ctx.strokeText('C', 64, 68);
    ctx.fillText('C', 64, 68);
  } else if (simbolo === 'nomo') {
    // Estrela brilhante do escudo do gnomo
    ctx.fillStyle = corSimbolo;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const ang = (i * Math.PI) / 5 - Math.PI / 2;
      const r = i % 2 === 0 ? 34 : 15;
      const px = 64 + Math.cos(ang) * r;
      const py = 64 + Math.sin(ang) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#8b1e5a';
    ctx.stroke();
  } else {
    // Diagonal decorativa de caixote de madeira
    ctx.strokeStyle = borda;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(16, 16);
    ctx.lineTo(112, 112);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function criarTexturaSeloCaixa(simbolo, corFundo, corSimbolo, corContorno) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);

  ctx.fillStyle = corFundo;
  ctx.beginPath();
  ctx.arc(64, 64, 54, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = corContorno;
  ctx.stroke();

  if (simbolo === 'seta') {
    ctx.fillStyle = corSimbolo;
    ctx.beginPath();
    ctx.moveTo(64, 24);
    ctx.lineTo(94, 60);
    ctx.lineTo(76, 60);
    ctx.lineTo(76, 98);
    ctx.lineTo(52, 98);
    ctx.lineTo(52, 60);
    ctx.lineTo(34, 60);
    ctx.closePath();
    ctx.fill();
  } else if (simbolo === 'C') {
    ctx.fillStyle = corSimbolo;
    ctx.font = 'bold 74px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('C', 64, 68);
  } else if (simbolo === 'nomo') {
    ctx.fillStyle = corSimbolo;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const ang = (i * Math.PI) / 5 - Math.PI / 2;
      const r = i % 2 === 0 ? 34 : 15;
      const px = 64 + Math.cos(ang) * r;
      const py = 64 + Math.sin(ang) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function criarTexturaBrigadeiro() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#3b1e0e';
  ctx.fillRect(0, 0, 256, 128);

  // Granulado de chocolate e colorido alegre
  const cores = ['#200e06', '#2b1408', '#522812', '#6a381b', '#ffcf48', '#ff6e9c', '#54c8ff'];
  let semente = 1337;
  const rand = () => {
    semente = (semente * 16807) % 2147483647;
    return (semente - 1) / 2147483646;
  };
  for (let i = 0; i < 520; i++) {
    const x = rand() * 256;
    const y = rand() * 128;
    const ang = rand() * Math.PI;
    const cor = cores[Math.floor(rand() * (rand() < 0.78 ? 4 : cores.length))];
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.fillStyle = cor;
    ctx.fillRect(-5, -1.8, 10, 3.6);
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function criarTexturaBarraChocolate() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#5c2e16';
  ctx.fillRect(0, 0, 256, 256);

  const cols = 4;
  const rows = 4;
  const w = 256 / cols;
  const h = 256 / rows;
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const x = i * w;
      const y = j * h;
      ctx.fillStyle = '#733b1d';
      ctx.fillRect(x + 4, y + 4, w - 8, h - 8);
      ctx.fillStyle = '#8a4a25';
      ctx.fillRect(x + 9, y + 9, w - 18, h - 18);
      ctx.strokeStyle = '#3c1b0b';
      ctx.lineWidth = 4;
      ctx.strokeRect(x + 2, y + 2, w - 4, h - 4);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function criarTexturaCoracao() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 64, 64);
  ctx.fillStyle = '#ff4d7d';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(32, 54);
  ctx.bezierCurveTo(6, 36, 8, 12, 22, 12);
  ctx.bezierCurveTo(28, 12, 32, 18, 32, 22);
  ctx.bezierCurveTo(32, 18, 36, 12, 42, 12);
  ctx.bezierCurveTo(56, 12, 58, 36, 32, 54);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function criarTexturaGnomoFallback() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  // Aura suave
  const g = ctx.createRadialGradient(64, 64, 12, 64, 64, 60);
  g.addColorStop(0, 'rgba(255, 224, 120, 0.85)');
  g.addColorStop(1, 'rgba(255, 224, 120, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  // Chapeu pontudo rosa
  ctx.fillStyle = '#ec4899';
  ctx.beginPath();
  ctx.moveTo(64, 14);
  ctx.lineTo(94, 62);
  ctx.lineTo(34, 62);
  ctx.closePath();
  ctx.fill();
  // Rosto e barba
  ctx.fillStyle = '#ffd5b4';
  ctx.beginPath();
  ctx.arc(64, 72, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(64, 88, 22, 0, Math.PI);
  ctx.fill();
  // Olhos
  ctx.fillStyle = '#1f2937';
  ctx.beginPath();
  ctx.arc(56, 68, 3.5, 0, Math.PI * 2);
  ctx.arc(72, 68, 3.5, 0, Math.PI * 2);
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ============================================================================
// Conversao para Lambert e normalizacao de modelos GLTF
// ============================================================================
function converterParaLambert(objeto, opcoes = {}) {
  const { castShadow = true, receiveShadow = false, corTint = null } = opcoes;
  objeto.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = castShadow;
    obj.receiveShadow = receiveShadow;
    const converterMat = (matOrig) => {
      if (!matOrig) return new THREE.MeshLambertMaterial({ color: corTint || 0xffffff });
      const novo = new THREE.MeshLambertMaterial({
        color: corTint ? new THREE.Color(corTint) : (matOrig.color ? matOrig.color.clone() : new THREE.Color(0xffffff)),
        map: matOrig.map || null,
        transparent: Boolean(matOrig.transparent),
        opacity: typeof matOrig.opacity === 'number' ? matOrig.opacity : 1,
        alphaTest: matOrig.alphaTest || 0,
        vertexColors: Boolean(matOrig.vertexColors),
        side: matOrig.side !== undefined ? matOrig.side : THREE.FrontSide,
      });
      novo.name = matOrig.name;
      if (matOrig.emissive && matOrig.emissive.getHex() !== 0) {
        novo.emissive.copy(matOrig.emissive);
        novo.emissiveIntensity = matOrig.emissiveIntensity !== undefined ? matOrig.emissiveIntensity : 0.4;
      }
      return novo;
    };
    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map(converterMat);
    } else {
      obj.material = converterMat(obj.material);
    }
  });
}

function normalizarModelo(modelo, alturaAlvo, rotacaoYExtra = 0) {
  const pivo = new THREE.Group();
  const interno = new THREE.Group();
  interno.add(modelo);
  if (rotacaoYExtra) interno.rotation.y = rotacaoYExtra;
  pivo.add(interno);

  pivo.updateMatrixWorld(true);
  modelo.traverse((o) => {
    if (o.isSkinnedMesh) o.computeBoundingBox();
  });

  const caixa = new THREE.Box3().setFromObject(interno);
  const tam = caixa.getSize(new THREE.Vector3());
  const altura = tam.y > 0.001 && Number.isFinite(tam.y) ? tam.y : 1;
  const escala = alturaAlvo / altura;
  interno.scale.setScalar(escala);

  pivo.updateMatrixWorld(true);
  const caixa2 = new THREE.Box3().setFromObject(interno);
  const centro = caixa2.getCenter(new THREE.Vector3());
  interno.position.set(-centro.x, -caixa2.min.y, -centro.z);
  pivo.updateMatrixWorld(true);
  return pivo;
}

// ============================================================================
// Modelos de primitivas (fallbacks se algum .glb nao existir)
// ============================================================================
function criarBonecoValdirzinho() {
  const grupo = new THREE.Group();
  const matAzul = new THREE.MeshLambertMaterial({ color: 0x2474e5 });
  const matAzulEscuro = new THREE.MeshLambertMaterial({ color: 0x174896 });
  const matPele = new THREE.MeshLambertMaterial({ color: 0xffd2a6 });
  const matAmarelo = new THREE.MeshLambertMaterial({ color: 0xffc82e });
  const matBranco = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const matOlho = new THREE.MeshLambertMaterial({ color: 0x1a1a24 });
  const matSapato = new THREE.MeshLambertMaterial({ color: 0xe63946 });

  const corpo = new THREE.Group();
  grupo.add(corpo);

  // Tronco
  const tronco = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.56, 0.36), matAzul);
  tronco.position.y = 0.76;
  tronco.castShadow = true;
  corpo.add(tronco);

  // Detalhe amarelo no peito
  const emblema = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.04), matAmarelo);
  emblema.position.set(0, 0.78, 0.19);
  corpo.add(emblema);

  // Cabeca (frente = +z)
  const cabeca = new THREE.Mesh(new THREE.SphereGeometry(0.29, 14, 12), matPele);
  cabeca.position.y = 1.28;
  cabeca.castShadow = true;
  corpo.add(cabeca);

  // Bone azul
  const copaBone = new THREE.Mesh(
    new THREE.SphereGeometry(0.305, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
    matAzulEscuro
  );
  copaBone.position.y = 1.32;
  corpo.add(copaBone);

  const abaBone = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.06, 0.26), matAmarelo);
  abaBone.position.set(0, 1.38, 0.24);
  corpo.add(abaBone);

  // Olhos voltados para +z
  const olhoGeo = new THREE.SphereGeometry(0.055, 8, 8);
  const pupilaGeo = new THREE.SphereGeometry(0.032, 8, 8);
  for (const lado of [-1, 1]) {
    const olho = new THREE.Mesh(olhoGeo, matBranco);
    olho.position.set(lado * 0.1, 1.29, 0.25);
    corpo.add(olho);
    const pupila = new THREE.Mesh(pupilaGeo, matOlho);
    pupila.position.set(lado * 0.1, 1.29, 0.295);
    corpo.add(pupila);
  }

  // Bracos articulados
  const bracoGeo = new THREE.CapsuleGeometry(0.085, 0.3, 4, 8);
  const bracoE = new THREE.Group();
  bracoE.position.set(-0.37, 0.96, 0);
  const malhaBE = new THREE.Mesh(bracoGeo, matAzul);
  malhaBE.position.y = -0.18;
  malhaBE.castShadow = true;
  bracoE.add(malhaBE);
  corpo.add(bracoE);

  const bracoD = new THREE.Group();
  bracoD.position.set(0.37, 0.96, 0);
  const malhaBD = new THREE.Mesh(bracoGeo, matAzul);
  malhaBD.position.y = -0.18;
  malhaBD.castShadow = true;
  bracoD.add(malhaBD);
  corpo.add(bracoD);

  // Pernas articuladas
  const pernaGeo = new THREE.BoxGeometry(0.18, 0.38, 0.18);
  const sapatoGeo = new THREE.BoxGeometry(0.21, 0.13, 0.3);

  const pernaE = new THREE.Group();
  pernaE.position.set(-0.16, 0.48, 0);
  const malhaPE = new THREE.Mesh(pernaGeo, matAzulEscuro);
  malhaPE.position.y = -0.19;
  malhaPE.castShadow = true;
  const sapE = new THREE.Mesh(sapatoGeo, matSapato);
  sapE.position.set(0, -0.415, 0.05);
  pernaE.add(malhaPE, sapE);
  corpo.add(pernaE);

  const pernaD = new THREE.Group();
  pernaD.position.set(0.16, 0.48, 0);
  const malhaPD = new THREE.Mesh(pernaGeo, matAzulEscuro);
  malhaPD.position.y = -0.19;
  malhaPD.castShadow = true;
  const sapD = new THREE.Mesh(sapatoGeo, matSapato);
  sapD.position.set(0, -0.415, 0.05);
  pernaD.add(malhaPD, sapD);
  corpo.add(pernaD);

  grupo.userData.partes = { corpo, bracoE, bracoD, pernaE, pernaD };
  return grupo;
}

function criarDinoFallback(altura, corPrincipal, comChifres = false) {
  const g = new THREE.Group();
  const matCorpo = new THREE.MeshLambertMaterial({ color: corPrincipal });
  const matBarriga = new THREE.MeshLambertMaterial({ color: 0xfef08a });
  const matOlho = new THREE.MeshLambertMaterial({ color: 0x111111 });
  const matChifre = new THREE.MeshLambertMaterial({ color: 0xf8f5e4 });

  const tronco = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.58, 1.15), matCorpo);
  tronco.position.set(0, 0.65, 0);
  tronco.castShadow = true;
  g.add(tronco);

  const barriga = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.2, 0.9), matBarriga);
  barriga.position.set(0, 0.42, 0);
  g.add(barriga);

  const cabeca = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.44, 0.62), matCorpo);
  cabeca.position.set(0, 0.88, 0.72);
  cabeca.castShadow = true;
  g.add(cabeca);

  for (const lado of [-1, 1]) {
    const olho = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), matOlho);
    olho.position.set(lado * 0.28, 0.96, 0.85);
    g.add(olho);
  }

  if (comChifres) {
    const gola = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.42, 0.14, 10), matCorpo);
    gola.rotation.x = Math.PI * 0.45;
    gola.position.set(0, 1.05, 0.45);
    g.add(gola);

    const chifreGeo = new THREE.ConeGeometry(0.065, 0.45, 7);
    for (const [x, y, z] of [[-0.2, 1.08, 1.08], [0.2, 1.08, 1.08], [0, 0.96, 1.18]]) {
      const ch = new THREE.Mesh(chifreGeo, matChifre);
      ch.rotation.x = Math.PI * 0.45;
      ch.position.set(x, y, z);
      g.add(ch);
    }
  }

  const cauda = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.95, 7), matCorpo);
  cauda.rotation.x = -Math.PI * 0.48;
  cauda.position.set(0, 0.68, -0.95);
  g.add(cauda);

  const pernaGeo = new THREE.BoxGeometry(0.2, 0.44, 0.24);
  const pernas = [];
  const offsets = comChifres
    ? [[-0.28, -0.35], [0.28, -0.35], [-0.28, 0.35], [0.28, 0.35]]
    : [[-0.24, 0.05], [0.24, 0.05]];
  for (const [px, pz] of offsets) {
    const p = new THREE.Mesh(pernaGeo, matCorpo);
    p.position.set(px, 0.22, pz);
    p.castShadow = true;
    g.add(p);
    pernas.push(p);
  }
  const norm = normalizarModelo(g, altura);
  norm.userData.pernas = pernas;
  return norm;
}

// ============================================================================
// Sistema de particulas com pool (InstancedMesh unico, zero alocacoes)
// ============================================================================
class SistemaParticulas {
  constructor(cena, maxQtd = 180) {
    this.max = maxQtd;
    this.dados = [];
    const geo = new THREE.BoxGeometry(0.22, 0.22, 0.22);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.malha = new THREE.InstancedMesh(geo, mat, maxQtd);
    this.malha.frustumCulled = false;
    this.malha.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    for (let i = 0; i < maxQtd; i++) {
      this.dados.push({
        ativa: false,
        x: 0, y: -9999, z: 0,
        vx: 0, vy: 0, vz: 0,
        rx: 0, ry: 0, rz: 0,
        vrx: 0, vry: 0, vrz: 0,
        escala: 1,
        grav: 18,
        vida: 0,
        vidaMax: 1,
        achatada: false,
      });
      _dummy.position.set(0, -9999, 0);
      _dummy.scale.set(0, 0, 0);
      _dummy.updateMatrix();
      this.malha.setMatrixAt(i, _dummy.matrix);
      this.malha.setColorAt(i, _cor.setHex(0xffffff));
    }
    this.malha.instanceMatrix.needsUpdate = true;
    if (this.malha.instanceColor) this.malha.instanceColor.needsUpdate = true;
    cena.add(this.malha);
    this.cursor = 0;
  }

  emitir(x, y, z, vx, vy, vz, corHex, escala = 1, vida = 0.6, grav = 18, achatada = false) {
    const idx = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const p = this.dados[idx];
    p.ativa = true;
    p.x = x; p.y = y; p.z = z;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.rx = Math.random() * 6.28;
    p.ry = Math.random() * 6.28;
    p.rz = Math.random() * 6.28;
    p.vrx = (Math.random() - 0.5) * 12;
    p.vry = (Math.random() - 0.5) * 12;
    p.vrz = (Math.random() - 0.5) * 12;
    p.escala = escala;
    p.grav = grav;
    p.vida = vida;
    p.vidaMax = vida;
    p.achatada = achatada;
    this.malha.setColorAt(idx, _cor.setHex(corHex));
    if (this.malha.instanceColor) this.malha.instanceColor.needsUpdate = true;
  }

  explosao(x, y, z, qtd, cores, vel = 5.5, escala = 1, vida = 0.65, grav = 18) {
    for (let i = 0; i < qtd; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = vel * (0.4 + Math.random() * 0.8);
      const cor = cores[i % cores.length];
      this.emitir(
        x + (Math.random() - 0.5) * 0.35,
        y + (Math.random() - 0.5) * 0.35,
        z + (Math.random() - 0.5) * 0.35,
        Math.cos(ang) * spd,
        vel * (0.4 + Math.random() * 0.75),
        Math.sin(ang) * spd,
        cor,
        escala * (0.7 + Math.random() * 0.6),
        vida * (0.75 + Math.random() * 0.45),
        grav
      );
    }
  }

  poeira(x, y, z, qtd = 2) {
    for (let i = 0; i < qtd; i++) {
      this.emitir(
        x + (Math.random() - 0.5) * 0.3,
        y + 0.08,
        z + (Math.random() - 0.5) * 0.3,
        (Math.random() - 0.5) * 1.4,
        0.9 + Math.random() * 1.1,
        (Math.random() - 0.5) * 1.4,
        0xe9d8be,
        0.55 + Math.random() * 0.35,
        0.35,
        2.5
      );
    }
  }

  splashChocolate(x, y, z, qtd = 18, forca = 1) {
    const cores = [0x5c2c16, 0x7a3e20, 0x9b5732, 0xd8a884];
    for (let i = 0; i < qtd; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (2.2 + Math.random() * 3.8) * forca;
      this.emitir(
        x + (Math.random() - 0.5) * 0.7,
        y + 0.15,
        z + (Math.random() - 0.5) * 0.7,
        Math.cos(ang) * spd,
        (4.5 + Math.random() * 5.0) * forca,
        Math.sin(ang) * spd,
        cores[i % cores.length],
        (0.8 + Math.random() * 0.9) * Math.min(forca, 1.5),
        0.85,
        19
      );
    }
  }

  confete(x, y, z, qtd = 8) {
    const cores = [0xffd23f, 0xff4d7d, 0x3b82f6, 0x34d399, 0xff8c42, 0xffffff];
    for (let i = 0; i < qtd; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.6 + Math.random() * 4.2;
      this.emitir(
        x + (Math.random() - 0.5) * 2.4,
        y + 1.8 + Math.random() * 2.2,
        z + (Math.random() - 0.5) * 2.4,
        Math.cos(ang) * spd,
        2.5 + Math.random() * 4.5,
        Math.sin(ang) * spd,
        cores[i % cores.length],
        0.85,
        1.8,
        5.5,
        true
      );
    }
  }

  limpar() {
    for (let i = 0; i < this.max; i++) {
      this.dados[i].ativa = false;
      _dummy.position.set(0, -9999, 0);
      _dummy.scale.set(0, 0, 0);
      _dummy.updateMatrix();
      this.malha.setMatrixAt(i, _dummy.matrix);
    }
    this.malha.instanceMatrix.needsUpdate = true;
  }

  atualizar(dt) {
    let mudou = false;
    for (let i = 0; i < this.max; i++) {
      const p = this.dados[i];
      if (!p.ativa) continue;
      mudou = true;
      p.vida -= dt;
      if (p.vida <= 0) {
        p.ativa = false;
        _dummy.position.set(0, -9999, 0);
        _dummy.scale.set(0, 0, 0);
        _dummy.updateMatrix();
        this.malha.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      p.vy -= p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.rx += p.vrx * dt;
      p.ry += p.vry * dt;
      p.rz += p.vrz * dt;

      const f = limitar(p.vida / p.vidaMax, 0, 1);
      const s = p.escala * (0.25 + 0.75 * f);
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.rotation.set(p.rx, p.ry, p.rz);
      if (p.achatada) _dummy.scale.set(s * 1.3, s * 0.25, s * 0.9);
      else _dummy.scale.set(s, s, s);
      _dummy.updateMatrix();
      this.malha.setMatrixAt(i, _dummy.matrix);
    }
    if (mudou) this.malha.instanceMatrix.needsUpdate = true;
  }
}

// ============================================================================
// Classe Jogador (Valdirzinho)
// ============================================================================
class Jogador {
  constructor(cena, gltfValdir, texGnomo, texSombra) {
    this.pos = new THREE.Vector3(0, 0, 0);
    this.vel = new THREE.Vector3(0, 0, 0);
    this.rotY = Math.PI; // olhando para -z (frente do trajeto)

    this.noChao = true;
    this.coyote = TEMPO_COYOTE;
    this.bufferPulo = 0;
    this.pulosRestantes = 2;
    this.plataformaAtual = null;

    this.girando = false;
    this.tempoGiro = 0;
    this.recargaGiro = 0;
    this.angGiroVisual = 0;

    this.escudo = false;
    this.invulneravel = 0;
    this.vidas = 5;

    // Achata e estica no pulo/aterrissagem
    this.escalaY = 1;
    this.escalaXZ = 1;
    this.tempoPassoPoeira = 0;
    this.tempoAnimFallback = 0;

    // Raiz do jogador
    this.grupo = new THREE.Group();
    this.pivModelo = new THREE.Group();
    this.grupo.add(this.pivModelo);
    cena.add(this.grupo);

    this.mixer = null;
    this.acoes = {};
    this.acaoAtual = null;
    this.usarFallback = false;

    if (gltfValdir && gltfValdir.scene) {
      const modelo = gltfValdir.scene;
      converterParaLambert(modelo, { castShadow: true, receiveShadow: false });
      const norm = normalizarModelo(modelo, 1.6);
      this.pivModelo.add(norm);
      this.configurarAnimacoes(modelo, gltfValdir.animations || []);
    } else {
      this.usarFallback = true;
      this.boneco = criarBonecoValdirzinho();
      this.pivModelo.add(this.boneco);
    }

    // Rastro em anel para o giro
    const anelGeo = new THREE.TorusGeometry(0.88, 0.08, 8, 24);
    anelGeo.rotateX(Math.PI / 2);
    const anelMat = new THREE.MeshBasicMaterial({
      color: 0xffe46b,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    this.anelGiro = new THREE.Mesh(anelGeo, anelMat);
    this.anelGiro.position.y = 0.82;
    this.anelGiro.visible = false;
    this.grupo.add(this.anelGiro);

    const anelGeo2 = new THREE.TorusGeometry(1.12, 0.045, 6, 24);
    anelGeo2.rotateX(Math.PI / 2);
    const anelMat2 = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.7,
    });
    this.anelGiro2 = new THREE.Mesh(anelGeo2, anelMat2);
    this.anelGiro2.position.y = 0.65;
    this.anelGiro2.visible = false;
    this.grupo.add(this.anelGiro2);

    // Escudo do Gnomo flutuando ao lado do ombro
    const matGnomo = new THREE.SpriteMaterial({
      map: texGnomo,
      transparent: true,
      depthWrite: false,
    });
    this.spriteGnomo = new THREE.Sprite(matGnomo);
    this.spriteGnomo.scale.set(0.82, 0.82, 1);
    this.spriteGnomo.visible = false;
    cena.add(this.spriteGnomo);

    // Sombra redonda falsa sob o jogador para mirar o pulo
    const sombraGeo = new THREE.PlaneGeometry(1.15, 1.15);
    sombraGeo.rotateX(-Math.PI / 2);
    const sombraMat = new THREE.MeshBasicMaterial({
      map: texSombra,
      transparent: true,
      depthWrite: false,
    });
    this.sombraChao = new THREE.Mesh(sombraGeo, sombraMat);
    this.sombraChao.renderOrder = 2;
    cena.add(this.sombraChao);
  }

  get s() {
    return -this.pos.z;
  }

  set s(valor) {
    this.pos.z = -valor;
  }

  configurarAnimacoes(modelo, clipes) {
    if (!clipes.length) return;
    this.mixer = new THREE.AnimationMixer(modelo);
    const procurar = (alvo, extras = []) => {
      const alvos = [alvo, ...extras];
      for (const a of alvos) {
        const exato = clipes.find((c) => normalizarNomeClipe(c.name) === a);
        if (exato) return exato;
      }
      for (const a of alvos) {
        const parcial = clipes.find((c) => normalizarNomeClipe(c.name).includes(a));
        if (parcial) return parcial;
      }
      return null;
    };

    const mapa = {
      correr: procurar('correr', ['run', 'walk']),
      parado: procurar('parado', ['idle']),
      pular: procurar('pular', ['jump']),
      dancar: procurar('dancar', ['dance', 'victory', 'win']),
    };

    for (const [chave, clipe] of Object.entries(mapa)) {
      if (clipe) {
        // No pulo, so a parte no ar: o agachamento e a aterrissagem atrasariam a resposta
        const usado = chave === 'pular' && clipe.duration > 1.5
          ? THREE.AnimationUtils.subclip(clipe, 'pular', 16, 31, 30)
          : clipe;
        const acao = this.mixer.clipAction(usado);
        if (chave === 'pular') {
          acao.setLoop(THREE.LoopOnce, 1);
          acao.clampWhenFinished = true;
        }
        this.acoes[chave] = acao;
      }
    }

    if (this.acoes.parado) {
      this.acoes.parado.play();
      this.acaoAtual = 'parado';
    }
  }

  trocarAnimacao(nome, velocidade = 1) {
    if (!this.mixer) return;
    const prox = this.acoes[nome];
    if (!prox) return;
    if (this.acaoAtual === nome) {
      prox.timeScale = velocidade;
      return;
    }
    const ant = this.acaoAtual ? this.acoes[this.acaoAtual] : null;
    prox.reset();
    prox.timeScale = velocidade;
    prox.enabled = true;
    prox.play();
    if (ant && ant !== prox) {
      ant.crossFadeTo(prox, 0.12, false);
    }
    this.acaoAtual = nome;
  }

  aplicarAchataEstica(ey, exz) {
    this.escalaY = ey;
    this.escalaXZ = exz;
  }

  iniciarGiro() {
    if (this.girando || this.recargaGiro > 0) return false;
    this.girando = true;
    this.tempoGiro = DURACAO_GIRO;
    this.angGiroVisual = 0;
    som.giro();
    return true;
  }

  resetarEm(sAlvo, xAlvo, yAlvo) {
    this.pos.set(xAlvo, yAlvo, -sAlvo);
    this.vel.set(0, 0, 0);
    this.rotY = Math.PI;
    this.noChao = true;
    this.coyote = TEMPO_COYOTE;
    this.bufferPulo = 0;
    this.pulosRestantes = 2;
    this.plataformaAtual = null;
    this.girando = false;
    this.tempoGiro = 0;
    this.recargaGiro = 0;
    this.angGiroVisual = 0;
    this.escalaY = 1;
    this.escalaXZ = 1;
    this.invulneravel = 0;
    this.sincronizarVisual(0, 0, 'jogando', yAlvo);
  }

  sincronizarVisual(dt, tempoTotal, estadoJogo, alturaSombra) {
    // Suaviza achata e estica de volta a 1
    const kEscala = Math.min(1, dt * 14);
    this.escalaY = lerpar(this.escalaY, 1, kEscala);
    this.escalaXZ = lerpar(this.escalaXZ, 1, kEscala);

    this.grupo.position.copy(this.pos);
    this.pivModelo.scale.set(this.escalaXZ, this.escalaY, this.escalaXZ);

    if (this.girando) {
      this.angGiroVisual += dt * Math.PI * 2 * 6.5;
      this.pivModelo.rotation.y = this.rotY + this.angGiroVisual;
      const pGiro = 1 - this.tempoGiro / DURACAO_GIRO;
      const escAnel = 0.85 + Math.sin(pGiro * Math.PI) * 0.35;
      this.anelGiro.visible = true;
      this.anelGiro.scale.set(escAnel, 1, escAnel);
      this.anelGiro.rotation.y = this.angGiroVisual * 1.4;
      this.anelGiro2.visible = true;
      this.anelGiro2.scale.set(escAnel * 0.9, 1, escAnel * 0.9);
      this.anelGiro2.rotation.y = -this.angGiroVisual * 1.8;
    } else {
      this.pivModelo.rotation.y = this.rotY;
      this.anelGiro.visible = false;
      this.anelGiro2.visible = false;
    }

    // Piscada leve durante invulnerabilidade
    if (this.invulneravel > 0) {
      this.pivModelo.visible = Math.floor(this.invulneravel * 16) % 2 === 0;
    } else {
      this.pivModelo.visible = true;
    }

    // Animacoes
    const velHoriz = Math.hypot(this.vel.x, this.vel.z);
    if (this.mixer) {
      if (estadoJogo === 'vitoria') {
        this.trocarAnimacao(this.acoes.dancar ? 'dancar' : 'parado', 1);
      } else if (!this.noChao && this.acoes.pular) {
        this.trocarAnimacao('pular', 0.8);
      } else if (velHoriz > 0.45 && this.acoes.correr) {
        this.trocarAnimacao('correr', limitar(velHoriz / VEL_MAX, 0.45, 1.35));
      } else if (this.acoes.parado) {
        this.trocarAnimacao('parado', 1);
      }
      if (dt > 0) this.mixer.update(dt);
    } else if (this.usarFallback && this.boneco) {
      const p = this.boneco.userData.partes;
      this.tempoAnimFallback += dt * (estadoJogo === 'vitoria' ? 9 : 4 + velHoriz * 1.6);
      const t = this.tempoAnimFallback;
      if (estadoJogo === 'vitoria') {
        p.corpo.position.y = Math.abs(Math.sin(t)) * 0.16;
        p.bracoE.rotation.z = -2.2 + Math.sin(t * 2) * 0.4;
        p.bracoD.rotation.z = 2.2 - Math.sin(t * 2) * 0.4;
        p.bracoE.rotation.x = 0;
        p.bracoD.rotation.x = 0;
        p.pernaE.rotation.x = Math.sin(t) * 0.35;
        p.pernaD.rotation.x = -Math.sin(t) * 0.35;
      } else if (!this.noChao) {
        p.corpo.position.y = 0;
        p.bracoE.rotation.z = -1.6;
        p.bracoD.rotation.z = 1.6;
        p.bracoE.rotation.x = -0.4;
        p.bracoD.rotation.x = -0.4;
        p.pernaE.rotation.x = -0.45;
        p.pernaD.rotation.x = 0.35;
      } else if (velHoriz > 0.35) {
        const amp = limitar(velHoriz / VEL_MAX, 0.2, 1);
        p.corpo.position.y = Math.abs(Math.sin(t)) * 0.08 * amp;
        p.bracoE.rotation.z = -0.15;
        p.bracoD.rotation.z = 0.15;
        p.bracoE.rotation.x = Math.sin(t) * 0.9 * amp;
        p.bracoD.rotation.x = -Math.sin(t) * 0.9 * amp;
        p.pernaE.rotation.x = -Math.sin(t) * 0.95 * amp;
        p.pernaD.rotation.x = Math.sin(t) * 0.95 * amp;
      } else {
        p.corpo.position.y = Math.sin(tempoTotal * 3) * 0.025;
        p.bracoE.rotation.z = -0.15;
        p.bracoD.rotation.z = 0.15;
        p.bracoE.rotation.x = 0;
        p.bracoD.rotation.x = 0;
        p.pernaE.rotation.x = 0;
        p.pernaD.rotation.x = 0;
      }
    }

    // Escudo do gnomo acompanhando o ombro
    if (this.escudo) {
      this.spriteGnomo.visible = true;
      const alvoX = this.pos.x + Math.cos(this.rotY) * 0.82;
      const alvoY = this.pos.y + 1.48 + Math.sin(tempoTotal * 4.2) * 0.13;
      const alvoZ = this.pos.z - Math.sin(this.rotY) * 0.82;
      if (dt > 0) {
        const ks = Math.min(1, dt * 11);
        this.spriteGnomo.position.x = lerpar(this.spriteGnomo.position.x, alvoX, ks);
        this.spriteGnomo.position.y = lerpar(this.spriteGnomo.position.y, alvoY, ks);
        this.spriteGnomo.position.z = lerpar(this.spriteGnomo.position.z, alvoZ, ks);
      } else {
        this.spriteGnomo.position.set(alvoX, alvoY, alvoZ);
      }
    } else {
      this.spriteGnomo.visible = false;
    }

    // Sombra falsa no ponto de queda
    if (alturaSombra !== null && Number.isFinite(alturaSombra)) {
      this.sombraChao.visible = true;
      const dist = Math.max(0, this.pos.y - alturaSombra);
      const esc = limitar(1 - dist * 0.11, 0.35, 1.05);
      this.sombraChao.position.set(this.pos.x, alturaSombra + 0.04, this.pos.z);
      this.sombraChao.scale.set(esc, esc, 1);
      this.sombraChao.material.opacity = limitar(0.82 - dist * 0.09, 0.22, 0.82);
    } else {
      this.sombraChao.visible = false;
    }
  }
}

// ============================================================================
// Estado principal da fase e construcao dos elementos
// ============================================================================
const canvas = document.getElementById('tela') || (() => {
  const c = document.createElement('canvas');
  c.id = 'tela';
  document.body.appendChild(c);
  return c;
})();

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
});
let escalaTela = Math.min(window.devicePixelRatio || 1, 1.25);
renderer.setPixelRatio(escalaTela);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.setSize(window.innerWidth, window.innerHeight);

const cena = new THREE.Scene();

// Camera principal
const camera = new THREE.PerspectiveCamera(
  55,
  window.innerWidth / Math.max(1, window.innerHeight),
  0.2,
  180
);

// Iluminacao: HemisphereLight + uma unica DirectionalLight com sombra 1024
const luzHemi = new THREE.HemisphereLight(0xd9f2ff, 0x6f8e52, 1.18);
cena.add(luzHemi);

const luzSol = new THREE.DirectionalLight(0xfff6e0, 1.78);
luzSol.castShadow = true;
luzSol.shadow.mapSize.set(1024, 1024);
luzSol.shadow.camera.near = 2;
luzSol.shadow.camera.far = 85;
luzSol.shadow.camera.left = -26;
luzSol.shadow.camera.right = 26;
luzSol.shadow.camera.top = 26;
luzSol.shadow.camera.bottom = -26;
luzSol.shadow.bias = -0.0008;
luzSol.shadow.normalBias = 0.03;
cena.add(luzSol);
cena.add(luzSol.target);

// Estado global do jogo
let estado = 'carregando'; // 'carregando' | 'titulo' | 'jogando' | 'pausado' | 'vitoria'
let mundo = { atualizar() {} };
let jogador = null;
let particulas = null;

let tempoTotal = 0;
let tempoFase = 0;
let acumulador = 0;
let ultimoQuadro = 0;
let mudoAtivo = false;
let somDesbloqueado = false;

let bombonsColetados = 0;
let bombonsTotal = 0;
let bombonsParaVida = 0;
let sequenciaMoeda = 0;
let timerSequenciaMoeda = 0;
let caixasQuebradas = 0;
let caixasTotal = 0;
let quedas = 0;

let checkpointAtual = { s: 0, x: 0 };
let emTransicaoRespawn = false;
let timerVitoria = 0;
let fimMostrado = false;

// Estado da perseguicao do Triceratops
let perseguicaoAtiva = false;
let perseguicaoConcluida = false;
let triceratops = null;
let coracoesTri = [];

// Estado da camera
let camYSuave = 0;
let camPersT = 0; // 0 = atras, 1 = frente (perseguicao)
let tremorCam = 0;
let anguloCamVitoria = 0;

// Listas de entidades da fase
const bombons = [];
let malhasBombom = []; // um ou mais InstancedMesh para os bombons
const bombonsVoando = []; // bombons saindo das caixas ate o jogador
let malhaBombomVoando = null;

const caixas = [];
const plataformas = [];
const brigadeiros = [];
const toras = [];
const dinos = [];
let metaObj = null;

// Controle de entradas
const teclas = new Set();
let puloAntes = false;
let giroAntes = false;
let puloLatch = false;
let giroLatch = false;
let pausaGamepadAntes = false;

// ============================================================================
// Carregamento seguro de ativos
// ============================================================================
const loader = new GLTFLoader();
const texLoader = new THREE.TextureLoader();

async function carregarGLTFSeguro(url) {
  try {
    return await loader.loadAsync(url);
  } catch {
    return null;
  }
}

async function carregarTexturaSegura(url) {
  try {
    const tex = await texLoader.loadAsync(url);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  } catch {
    return null;
  }
}

// ============================================================================
// Geracao de bombons (~120 no trajeto em linhas e arcos)
// ============================================================================
function gerarPosicoesBombons() {
  const lista = [];
  const add = (s, dx = 0, dy = 0.65) => {
    const baseY = segEm(s) ? gy(s) : 0;
    lista.push({
      s,
      x: cx(s) + dx,
      y: baseY + dy,
      z: -s,
      coletado: false,
      fase: s * 0.45,
    });
  };
  const linha = (sIni, sFim, qtd, dx = 0, dy = 0.65) => {
    for (let i = 0; i < qtd; i++) {
      const t = qtd === 1 ? 0 : i / (qtd - 1);
      add(lerpar(sIni, sFim, t), dx, dy);
    }
  };
  const arco = (sIni, sFim, qtd, altPico, dx = 0, baseExtra = 0) => {
    for (let i = 0; i < qtd; i++) {
      const t = qtd === 1 ? 0.5 : i / (qtd - 1);
      const s = lerpar(sIni, sFim, t);
      const yA = segEm(sIni) ? gy(sIni) : 0;
      const yB = segEm(sFim) ? gy(sFim) : 0;
      const yBase = lerpar(yA, yB, t) + baseExtra;
      const y = yBase + 0.65 + 4 * altPico * t * (1 - t);
      lista.push({ s, x: cx(s) + dx, y, z: -s, coletado: false, fase: s * 0.45 });
    }
  };

  // Zona 1: entrada do parque (0..60)
  linha(6, 16, 5, 0);
  linha(19, 25, 3, 0);
  arco(38.5, 41.5, 3, 1.3, 0); // sobre dino 1
  linha(45, 49, 3, -1.5);
  arco(50.5, 53.5, 3, 1.3, 0); // sobre dino 2
  arco(59.2, 63.8, 5, 1.65, 0); // vao 60..63

  // Zona 2: transicao com mola (63..86)
  linha(65.5, 68.5, 3, -1.4);
  arco(70.5, 75.5, 5, 3.6, 0); // arco alto da mola em s=71
  arco(85.2, 90.8, 5, 1.8, 0); // vao 86..90

  // Zona 3: rio de chocolate (90..150)
  linha(92.5, 95.5, 3, 0);
  arco(97.2, 102.8, 5, 1.8, 0); // vao 98..102
  arco(109.5, 113, 3, 1.4, 0);
  arco(114.8, 119.2, 3, 1.6, 0);
  arco(121.5, 125, 3, 1.4, 0);
  linha(130, 132.5, 2, -1.0);
  arco(134.8, 138, 3, 1.3, 0);
  arco(139.8, 145.2, 4, 1.8, 0);
  arco(146.8, 150.2, 3, 1.3, 0);

  // Zona 4: floresta encantada (150..215)
  linha(154.5, 158.5, 3, 1.8);
  arco(163.5, 166.5, 3, 1.7, 0); // brigadeiro 165
  linha(168.5, 172.5, 3, -1.8);
  arco(174.5, 177.5, 3, 1.7, 0); // brigadeiro 176
  arco(180.5, 185.5, 5, 3.5, 0); // arco alto da mola em s=181
  arco(189.2, 193.8, 5, 1.65, 0); // vao 190..193
  linha(195.5, 199.5, 3, -1.8);
  arco(201.5, 204.5, 3, 1.7, 0); // brigadeiro 203
  linha(209, 213.5, 3, 1.6);

  // Zona 5: perseguicao (226..334.5)
  linha(228.5, 233.5, 3, -1.4);
  arco(236.5, 239.5, 3, 1.35, -1.2); // tora 238
  arco(247.2, 251.8, 3, 1.6, 0); // vao 248..251
  arco(260.5, 263.5, 3, 1.35, 1.2); // tora 262
  arco(274.2, 279, 3, 1.65, 0); // vao 275..278.2
  arco(288.5, 291.5, 3, 1.35, -1.0); // tora 290
  arco(302.2, 307, 3, 1.65, 0); // vao 303..306.2
  arco(314.5, 317.5, 3, 1.35, 1.2); // tora 316
  arco(329.2, 335.2, 5, 1.9, 0); // ultimo vao 330..334.5

  // Zona 6: chegada (334.5..366)
  linha(344, 360, 6, 0);

  return lista;
}

function construirInstanciasBombons(gltfCoin) {
  const posicoes = gerarPosicoesBombons();
  bombons.length = 0;
  for (const b of posicoes) bombons.push(b);

  const qtd = bombons.length;
  malhasBombom = [];

  // Bombom: bolinha de chocolate, faixa dourada e as duas pontas do papel torcido
  const pecas = [
    [new THREE.SphereGeometry(0.24, 9, 6), 0x7a3b1a, 0x2a1206],
    [new THREE.CylinderGeometry(0.25, 0.25, 0.2, 9, 1, true).rotateZ(Math.PI / 2), 0xffc21f, 0x7a4a00],
    [new THREE.ConeGeometry(0.17, 0.24, 5).rotateZ(Math.PI / 2).translate(0.32, 0, 0), 0xffc21f, 0x7a4a00],
    [new THREE.ConeGeometry(0.17, 0.24, 5).rotateZ(-Math.PI / 2).translate(-0.32, 0, 0), 0xffc21f, 0x7a4a00],
  ];
  for (const [geo, cor, brilho] of pecas) {
    const mat = new THREE.MeshLambertMaterial({ color: cor, emissive: brilho });
    const inst = new THREE.InstancedMesh(geo, mat, qtd);
    inst.frustumCulled = false;
    inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    cena.add(inst);
    malhasBombom.push(inst);
  }

  // Pool de bombons voando das caixas quebradas
  const geoVoo = new THREE.OctahedronGeometry(0.22, 0);
  const matVoo = new THREE.MeshLambertMaterial({
    color: 0xffd23f,
    emissive: 0x603800,
    emissiveIntensity: 0.4,
  });
  malhaBombomVoando = new THREE.InstancedMesh(geoVoo, matVoo, 36);
  malhaBombomVoando.frustumCulled = false;
  malhaBombomVoando.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < 36; i++) {
    bombonsVoando.push({
      ativo: false,
      x: 0, y: -9999, z: 0,
      vx: 0, vy: 0, vz: 0,
      t: 0,
    });
    _dummy.position.set(0, -9999, 0);
    _dummy.scale.set(0, 0, 0);
    _dummy.updateMatrix();
    malhaBombomVoando.setMatrixAt(i, _dummy.matrix);
  }
  malhaBombomVoando.instanceMatrix.needsUpdate = true;
  cena.add(malhaBombomVoando);
}

function lancarBombonsDaCaixa(x, y, z, qtd) {
  for (let k = 0; k < qtd; k++) {
    const slot = bombonsVoando.find((b) => !b.ativo);
    if (!slot) {
      coletarUmBombom(x, y, z, false);
      continue;
    }
    const ang = (k / qtd) * Math.PI * 2 + Math.random() * 0.5;
    slot.ativo = true;
    slot.x = x;
    slot.y = y + 0.5;
    slot.z = z;
    slot.vx = Math.cos(ang) * 2.6;
    slot.vy = 4.6 + Math.random() * 1.4;
    slot.vz = Math.sin(ang) * 2.6;
    slot.t = 0;
  }
}

// ============================================================================
// Construcao de caixotes (~34 no percurso, todos alcancaveis)
// ============================================================================
function criarDefinicoesCaixas() {
  // tipo: 'comum' | 'mola' | 'checkpoint' | 'nomo'
  // h = altura em caixas empilhadas (0 = chao, 1 = em cima da de baixo)
  return [
    // Zona 1: entrada (0..60)
    { s: 22, dx: -1.6, h: 0, tipo: 'comum', bombons: 4 },
    { s: 22, dx: 1.6, h: 0, tipo: 'comum', bombons: 4 },
    { s: 27, dx: 0, h: 0, tipo: 'comum', bombons: 3 },
    { s: 27, dx: 0, h: 1, tipo: 'comum', bombons: 5 },
    { s: 32, dx: -2.0, h: 0, tipo: 'nomo', bombons: 0 },
    { s: 46, dx: 2.0, h: 0, tipo: 'comum', bombons: 4 },
    { s: 56, dx: -1.5, h: 0, tipo: 'comum', bombons: 4 },

    // Zona 2: transicao com mola (63..86)
    { s: 67, dx: 1.8, h: 0, tipo: 'comum', bombons: 4 },
    { s: 71, dx: 0, h: 0, tipo: 'mola', bombons: 0 },
    { s: 75, dx: -1.8, h: 0, tipo: 'comum', bombons: 3 },
    { s: 75, dx: -1.8, h: 1, tipo: 'comum', bombons: 5 },
    { s: 82, dx: 0, h: 0, tipo: 'checkpoint', bombons: 0 },

    // Zona 3: rio (90..134)
    { s: 94, dx: 0, h: 0, tipo: 'comum', bombons: 4 },
    { s: 105.5, dx: 0, h: 0, tipo: 'checkpoint', bombons: 0 },
    { s: 128, dx: 0, h: 0, tipo: 'checkpoint', bombons: 0 },
    { s: 131.5, dx: 1.2, h: 0, tipo: 'comum', bombons: 4 },

    // Zona 4: floresta encantada (150..215)
    { s: 152, dx: 0, h: 0, tipo: 'checkpoint', bombons: 0 },
    { s: 157, dx: -2.4, h: 0, tipo: 'comum', bombons: 3 },
    { s: 157, dx: -2.4, h: 1, tipo: 'comum', bombons: 5 },
    { s: 171, dx: 2.4, h: 0, tipo: 'nomo', bombons: 0 },
    { s: 181, dx: 0, h: 0, tipo: 'mola', bombons: 0 },
    { s: 196, dx: 2.2, h: 0, tipo: 'comum', bombons: 4 },
    { s: 207, dx: -2.2, h: 0, tipo: 'comum', bombons: 3 },
    { s: 207, dx: -2.2, h: 1, tipo: 'comum', bombons: 5 },

    // Zona 5: territorio dos dinossauros e perseguicao (215..334.5)
    { s: 217, dx: 0, h: 0, tipo: 'checkpoint', bombons: 0 },
    { s: 221.5, dx: -2.0, h: 0, tipo: 'nomo', bombons: 0 },
    { s: 233, dx: 1.8, h: 0, tipo: 'comum', bombons: 4, perseguicao: true },
    { s: 244, dx: -1.6, h: 0, tipo: 'comum', bombons: 4, perseguicao: true },
    { s: 257, dx: 1.8, h: 0, tipo: 'comum', bombons: 4, perseguicao: true },
    { s: 284, dx: -1.8, h: 0, tipo: 'comum', bombons: 4, perseguicao: true },
    { s: 298, dx: 1.6, h: 0, tipo: 'comum', bombons: 4, perseguicao: true },
    { s: 322, dx: 0, h: 0, tipo: 'comum', bombons: 5, perseguicao: true },

    // Zona 6: chegada (334.5..385)
    { s: 338, dx: 0, h: 0, tipo: 'checkpoint', bombons: 0 },
    { s: 350, dx: 0, h: 0, tipo: 'comum', bombons: 5 },
  ];
}

function construirCaixas(gltfCrate) {
  caixas.length = 0;
  const defs = criarDefinicoesCaixas();

  const matCaixas = {
    comum: new THREE.MeshLambertMaterial({ map: criarTexturaCaixa('#c6833c', '#824b1c', '', '') }),
    mola: new THREE.MeshLambertMaterial({ map: criarTexturaCaixa('#2677eb', '#184ea8', 'seta', '#ffe45e') }),
    checkpoint: new THREE.MeshLambertMaterial({ map: criarTexturaCaixa('#2db84e', '#1a7530', 'C', '#ffffff') }),
    nomo: new THREE.MeshLambertMaterial({ map: criarTexturaCaixa('#ee5ca8', '#a6266b', 'nomo', '#ffe86e') }),
  };

  const selosMat = {
    mola: new THREE.MeshBasicMaterial({ map: criarTexturaSeloCaixa('seta', '#2677eb', '#ffe45e', '#ffffff'), transparent: true }),
    checkpoint: new THREE.MeshBasicMaterial({ map: criarTexturaSeloCaixa('C', '#2db84e', '#ffffff', '#e6ffea'), transparent: true }),
    nomo: new THREE.MeshBasicMaterial({ map: criarTexturaSeloCaixa('nomo', '#ee5ca8', '#ffe86e', '#ffffff'), transparent: true }),
  };

  let modeloBase = null;
  if (gltfCrate && gltfCrate.scene) {
    modeloBase = normalizarModelo(gltfCrate.scene, 1.0);
    converterParaLambert(modeloBase, { castShadow: true, receiveShadow: true });
  }

  const geoCaixaFallback = new THREE.BoxGeometry(1, 1, 1);
  const geoSelo = new THREE.PlaneGeometry(0.68, 0.68);
  const coresTint = {
    mola: 0x3b8bf7,
    checkpoint: 0x37c959,
    nomo: 0xf46bb4,
  };

  for (const d of defs) {
    const baseY = gy(d.s) + d.h;
    const x = cx(d.s) + d.dx;
    const z = -d.s;
    const grupo = new THREE.Group();
    grupo.position.set(x, baseY, z);

    if (modeloBase) {
      const clone = modeloBase.clone(true);
      if (d.tipo !== 'comum') {
        converterParaLambert(clone, { castShadow: true, receiveShadow: true, corTint: coresTint[d.tipo] });
      }
      grupo.add(clone);

      // Selos visiveis na frente, atras e topo para leitura imediata
      if (selosMat[d.tipo]) {
        const sMat = selosMat[d.tipo];
        const frente = new THREE.Mesh(geoSelo, sMat);
        frente.position.set(0, 0.5, 0.52);
        const tras = new THREE.Mesh(geoSelo, sMat);
        tras.rotation.y = Math.PI;
        tras.position.set(0, 0.5, -0.52);
        const topo = new THREE.Mesh(geoSelo, sMat);
        topo.rotation.x = -Math.PI / 2;
        topo.position.set(0, 1.02, 0);
        grupo.add(frente, tras, topo);
      }
    } else {
      const mesh = new THREE.Mesh(geoCaixaFallback, matCaixas[d.tipo]);
      mesh.position.y = 0.5;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      grupo.add(mesh);
    }

    cena.add(grupo);
    caixas.push({
      tipo: d.tipo,
      s: d.s,
      x,
      y: baseY,
      z,
      largura: 1,
      altura: 1,
      bombons: d.bombons,
      perseguicao: Boolean(d.perseguicao),
      quebrada: false,
      quebradaPeloJogador: false,
      ativada: false,
      timerMola: 0,
      grupo,
    });
  }
}

// ============================================================================
// Plataformas "barra de chocolate" no rio (s 109..125 e s 134..150)
// ============================================================================
function construirPlataformas() {
  plataformas.length = 0;
  const texBarra = criarTexturaBarraChocolate();
  const matBarra = new THREE.MeshLambertMaterial({ map: texBarra });
  const matBorda = new THREE.MeshLambertMaterial({ color: 0x3f1d0c });

  // Vao 109..125: 2 plataformas laterais (3.2 larg x 4.5 prof -> vaos <= 3 m entre bordas)
  // Vao 134..150: 3 plataformas 3.2x3.2 (a do meio sobe e desce 1 m)
  const defs = [
    { s: 113, larg: 3.2, prof: 4.5, modo: 'lateral', amp: 1.7, periodo: 4.0, fase: 0 },
    { s: 120.5, larg: 3.2, prof: 4.5, modo: 'lateral', amp: 1.7, periodo: 4.0, fase: Math.PI * 0.6 },
    { s: 138, larg: 3.4, prof: 3.6, modo: 'fixa', amp: 0, periodo: 1, fase: 0 },
    { s: 142.3, larg: 3.4, prof: 3.6, modo: 'vertical', amp: 0.5, periodo: 3.6, fase: 0 },
    { s: 146.6, larg: 3.4, prof: 3.6, modo: 'fixa', amp: 0, periodo: 1, fase: 0 },
  ];

  for (const d of defs) {
    const alt = 0.55;
    const grupo = new THREE.Group();
    const topo = new THREE.Mesh(new THREE.BoxGeometry(d.larg, alt, d.prof), matBarra);
    topo.position.y = -alt / 2;
    topo.receiveShadow = true;
    topo.castShadow = true;
    grupo.add(topo);

    const base = new THREE.Mesh(new THREE.BoxGeometry(d.larg + 0.14, 0.14, d.prof + 0.14), matBorda);
    base.position.y = -alt + 0.06;
    grupo.add(base);

    const xBase = cx(d.s);
    const yBase = d.modo === 'vertical' ? 0.35 : 0;
    const zBase = -d.s;
    grupo.position.set(xBase, yBase, zBase);
    cena.add(grupo);

    plataformas.push({
      s: d.s,
      xBase,
      yBase,
      zBase,
      x: xBase,
      y: yBase,
      z: zBase,
      dx: 0,
      dy: 0,
      dz: 0,
      largura: d.larg,
      profundidade: d.prof,
      espessura: alt,
      modo: d.modo,
      amp: d.amp,
      periodo: d.periodo,
      fase: d.fase,
      grupo,
    });
  }
}

// ============================================================================
// Brigadeiros gigantes rolando (s 165, 176, 186, 203; raio 0.9 m; periodo 3.2 s)
// ============================================================================
function construirBrigadeiros() {
  brigadeiros.length = 0;
  const geo = new THREE.SphereGeometry(0.9, 18, 14);
  const mat = new THREE.MeshLambertMaterial({ map: criarTexturaBrigadeiro() });
  const listaS = [165, 176, 203];

  listaS.forEach((s, idx) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    cena.add(mesh);

    const b = {
      s,
      raio: 0.9,
      amp: 3.7,
      periodo: 3.2,
      fase: idx * 1.45,
      xBase: cx(s),
      yBase: gy(s) + 0.9,
      x: cx(s),
      y: gy(s) + 0.9,
      z: -s,
      mesh,
    };
    mesh.position.set(b.x, b.y, b.z);
    brigadeiros.push(b);
  });
}

// ============================================================================
// Toras baixas da perseguicao (s 238, 262, 290, 316; altura 0.7 m)
// ============================================================================
function construirToras() {
  toras.length = 0;
  const matCasca = new THREE.MeshLambertMaterial({ color: 0x6b4426 });
  const matCorte = new THREE.MeshLambertMaterial({ color: 0xd9b382 });

  const defs = [
    { s: 238, dx: -1.1, larg: 4.8 },
    { s: 262, dx: 1.1, larg: 4.8 },
    { s: 290, dx: -0.9, larg: 5.0 },
    { s: 316, dx: 1.1, larg: 4.8 },
  ];

  for (const d of defs) {
    const raio = 0.35; // diametro = 0.7 m
    const grupo = new THREE.Group();
    const troncoGeo = new THREE.CylinderGeometry(raio, raio, d.larg, 12);
    troncoGeo.rotateZ(Math.PI / 2);
    const tronco = new THREE.Mesh(troncoGeo, [matCasca, matCorte, matCorte]);
    tronco.position.y = raio;
    tronco.castShadow = true;
    tronco.receiveShadow = true;
    grupo.add(tronco);

    const x = cx(d.s) + d.dx;
    const y = gy(d.s);
    const z = -d.s;
    grupo.position.set(x, y, z);
    cena.add(grupo);

    toras.push({
      s: d.s,
      x,
      y,
      z,
      largura: d.larg,
      altura: 0.7,
      profundidade: 0.7,
      quebrada: false,
      grupo,
    });
  }
}

// ============================================================================
// Velociraptors brincalhoes (modelos/Velociraptor.glb, altura 1.3 m)
// ============================================================================
// Os dinos do pacote sao escuros: pinta com cores alegres e mantem olhos pretos
function colorirDino(modelo, cor) {
  modelo.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach((m) => {
      if (/black/i.test(m.name || '')) return;
      const claro = (m.color.r + m.color.g + m.color.b) / 3;
      m.color.set(cor).multiplyScalar(0.6 + Math.min(0.6, claro * 4));
    });
  });
}

function construirVelociraptors(gltfRaptor) {
  dinos.length = 0;
  const defs = [
    { s: 40, cor: 0x4fc34a, faixa: 2.8, vel: 2.3, fase: 0 },
    { s: 52, cor: 0xff8a3c, faixa: 2.8, vel: 2.5, fase: 1.8 },
    { s: 160, cor: 0x35b8d6, faixa: 3.3, vel: 2.9, fase: 0.5 },
    { s: 198, cor: 0xf25c9a, faixa: 3.4, vel: 3.1, fase: 2.4 },
    { s: 210, cor: 0xffc52e, faixa: 3.3, vel: 3.1, fase: 1.1 },
  ];

  const clipesOrig = gltfRaptor ? (gltfRaptor.animations || []) : [];
  const clipeAndar =
    clipesOrig.find((c) => /walk|run/i.test(c.name)) || clipesOrig[0] || null;

  for (const d of defs) {
    const raiz = new THREE.Group();
    let mixer = null;
    let fallbackPernas = null;

    if (gltfRaptor && gltfRaptor.scene) {
      const clone = clonarSkinned(gltfRaptor.scene);
      converterParaLambert(clone, { castShadow: true, receiveShadow: false });
      colorirDino(clone, d.cor);
      const norm = normalizarModelo(clone, 1.3);
      raiz.add(norm);
      if (clipeAndar) {
        mixer = new THREE.AnimationMixer(clone);
        const acao = mixer.clipAction(clipeAndar);
        acao.play();
      }
    } else {
      const fb = criarDinoFallback(1.3, 0x3bb54a, false);
      raiz.add(fb);
      fallbackPernas = fb.userData.pernas || null;
    }

    const xBase = cx(d.s);
    const yBase = gy(d.s);
    const zBase = -d.s;
    raiz.position.set(xBase, yBase, zBase);
    cena.add(raiz);

    dinos.push({
      s: d.s,
      xBase,
      yBase,
      zBase,
      x: xBase,
      y: yBase,
      z: zBase,
      faixa: d.faixa,
      vel: d.vel,
      dir: Math.cos(d.fase) >= 0 ? 1 : -1,
      faseInicial: d.fase,
      ativo: true,
      voando: false,
      vx: 0, vy: 0, vz: 0,
      tempoVoo: 0,
      timerEstrela: 0,
      mixer,
      fallbackPernas,
      grupo: raiz,
    });
  }
}

// ============================================================================
// Triceratops da perseguicao (modelos/Triceratops.glb, altura 3.2 m)
// ============================================================================
function construirTriceratops(gltfTri, texCoracao) {
  const raiz = new THREE.Group();
  let mixer = null;
  let fallbackPernas = null;

  if (gltfTri && gltfTri.scene) {
    const clone = clonarSkinned(gltfTri.scene);
    converterParaLambert(clone, { castShadow: true, receiveShadow: false });
    colorirDino(clone, 0x8a6be0);
    const norm = normalizarModelo(clone, 3.2);
    raiz.add(norm);

    const clipes = gltfTri.animations || [];
    const clipeRun = clipes.find((c) => /run/i.test(c.name))
      || clipes.find((c) => /walk/i.test(c.name))
      || clipes[0];
    if (clipeRun) {
      mixer = new THREE.AnimationMixer(clone);
      const acao = mixer.clipAction(clipeRun);
      acao.timeScale = 1.25;
      acao.play();
    }
  } else {
    const fb = criarDinoFallback(3.2, 0x2ea87e, true);
    raiz.add(fb);
    fallbackPernas = fb.userData.pernas || null;
  }

  raiz.visible = false;
  cena.add(raiz);

  // Coracoes flutuantes quando ele cai feliz no lago de chocolate
  coracoesTri = [];
  const matCoracao = new THREE.SpriteMaterial({
    map: texCoracao,
    transparent: true,
    depthWrite: false,
  });
  for (let i = 0; i < 6; i++) {
    const sp = new THREE.Sprite(matCoracao);
    sp.scale.set(0.95, 0.95, 1);
    sp.visible = false;
    cena.add(sp);
    coracoesTri.push({
      sprite: sp,
      fase: i * 1.05,
      ox: (i - 2.5) * 0.75,
      oz: ((i % 3) - 1) * 0.7,
    });
  }

  triceratops = {
    ativo: false,
    caindoNoLago: false,
    boiando: false,
    s: 212,
    x: cx(212),
    y: gy(212),
    vy: 0,
    rotY: Math.PI,
    timerPasso: 0,
    mixer,
    fallbackPernas,
    grupo: raiz,
  };
}

// ============================================================================
// Chegada: pedestal e semente de cacau dourada em S_META
// ============================================================================
function construirMeta() {
  const grupo = new THREE.Group();
  const x = cx(S_META);
  const y = gy(S_META);
  const z = -S_META;
  grupo.position.set(x, y, z);

  // Pedestal ornamentado
  const matPedra = new THREE.MeshLambertMaterial({ color: 0xe6dec8 });
  const matOuroPedestal = new THREE.MeshLambertMaterial({ color: 0xe8b42c });

  const base1 = new THREE.Mesh(new THREE.CylinderGeometry(1.65, 1.9, 0.35, 14), matPedra);
  base1.position.y = 0.175;
  base1.receiveShadow = true;
  grupo.add(base1);

  const base2 = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.35, 0.55, 14), matPedra);
  base2.position.y = 0.62;
  base2.castShadow = true;
  base2.receiveShadow = true;
  grupo.add(base2);

  const anelTopo = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.08, 8, 20), matOuroPedestal);
  anelTopo.rotation.x = Math.PI / 2;
  anelTopo.position.y = 0.92;
  grupo.add(anelTopo);

  // Semente de cacau dourada flutuante com brilho
  const sementeGrupo = new THREE.Group();
  sementeGrupo.position.y = 1.95;

  const matCacau = new THREE.MeshLambertMaterial({
    color: 0xffd23f,
    emissive: 0xc27800,
    emissiveIntensity: 0.55,
  });
  const corpoCacau = new THREE.Mesh(new THREE.SphereGeometry(0.62, 16, 12), matCacau);
  corpoCacau.scale.set(0.74, 1.25, 0.74);
  corpoCacau.castShadow = true;
  sementeGrupo.add(corpoCacau);

  // Frisos sutis do cacau
  const matFriso = new THREE.MeshLambertMaterial({
    color: 0xffe985,
    emissive: 0xb87600,
    emissiveIntensity: 0.4,
  });
  for (let i = 0; i < 4; i++) {
    const anel = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.035, 6, 18), matFriso);
    anel.scale.set(1, 1.62, 1);
    anel.rotation.y = (i * Math.PI) / 4;
    sementeGrupo.add(anel);
  }

  // Halo luminoso
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xfff099,
    transparent: true,
    opacity: 0.45,
    side: THREE.DoubleSide,
  });
  const halo = new THREE.Mesh(new THREE.RingGeometry(0.82, 1.18, 24), haloMat);
  sementeGrupo.add(halo);

  grupo.add(sementeGrupo);
  cena.add(grupo);

  metaObj = {
    x,
    y,
    z,
    s: S_META,
    grupo,
    semente: sementeGrupo,
    halo,
    timerBrilho: 0,
  };
}

// ============================================================================
// Logica de coleta, caixas, dano, checkpoint e perseguicao
// ============================================================================
function coletarUmBombom(x, y, z, comParticulas = true) {
  bombonsColetados++;
  bombonsParaVida++;
  sequenciaMoeda = Math.min(sequenciaMoeda + 1, 12);
  timerSequenciaMoeda = 1.15;
  som.moeda(sequenciaMoeda);
  hud.bombons(bombonsColetados);

  if (comParticulas && particulas) {
    particulas.explosao(x, y, z, 5, [0xffd23f, 0xfff3a1, 0xff9f1c], 3.4, 0.55, 0.42, 8);
  }

  if (bombonsParaVida >= 50) {
    bombonsParaVida -= 50;
    jogador.vidas++;
    hud.vidas(jogador.vidas);
    som.vida();
    hud.aviso('Mais uma vida!', 2.2);
  }
}

function quebrarCaixa(caixa, peloJogador = true) {
  if (caixa.quebrada || caixa.tipo === 'mola') return;
  caixa.quebrada = true;
  caixa.grupo.visible = false;
  som.caixa();

  const cores =
    caixa.tipo === 'checkpoint'
      ? [0x2db84e, 0x86efac, 0xffffff]
      : caixa.tipo === 'nomo'
        ? [0xee5ca8, 0xfbcfe8, 0xffe86e]
        : [0xc6833c, 0x8f5320, 0xe8b578];

  particulas.explosao(caixa.x, caixa.y + 0.5, caixa.z, 10, cores, 5.8, 0.95, 0.65, 20);

  if (!peloJogador) return;

  if (!caixa.quebradaPeloJogador) {
    caixa.quebradaPeloJogador = true;
    caixasQuebradas++;
    hud.caixas(caixasQuebradas, caixasTotal);
  }

  if (caixa.tipo === 'comum' && caixa.bombons > 0) {
    lancarBombonsDaCaixa(caixa.x, caixa.y, caixa.z, caixa.bombons);
  } else if (caixa.tipo === 'checkpoint') {
    salvarCheckpoint(caixa.s, caixa.x);
  } else if (caixa.tipo === 'nomo') {
    jogador.escudo = true;
    hud.escudo(true);
    som.escudo();
    hud.aviso('Escudo do Gnomo!', 2.2);
    particulas.explosao(caixa.x, caixa.y + 0.8, caixa.z, 12, [0xee5ca8, 0xffe86e, 0xffffff], 4.8, 0.7, 0.7, 5);
  }
}

function salvarCheckpoint(sCp, xCp) {
  if (sCp > checkpointAtual.s) {
    checkpointAtual.s = sCp;
    checkpointAtual.x = xCp;
  }
  som.checkpoint();
  hud.aviso('Ponto salvo!', 2.0);
  particulas.explosao(xCp, gy(sCp) + 1.1, -sCp, 14, [0x34d399, 0xffe45e, 0xffffff], 5.2, 0.75, 0.75, 7);
}

function perderVidaOuRecarregar() {
  jogador.vidas--;
  if (jogador.vidas <= 0) {
    jogador.vidas = 5;
    hud.vidas(jogador.vidas);
    som.vida();
    hud.aviso('Mais 5 vidas mágicas!', 2.8);
  } else {
    hud.vidas(jogador.vidas);
  }
}

function resetarEstadoPerseguicao() {
  perseguicaoAtiva = false;
  triceratops.ativo = false;
  triceratops.caindoNoLago = false;
  triceratops.boiando = false;
  triceratops.grupo.visible = false;
  for (const c of coracoesTri) c.sprite.visible = false;

  // Restaura caixas da perseguicao para nova tentativa
  for (const cxObj of caixas) {
    if (cxObj.perseguicao) {
      if (cxObj.quebradaPeloJogador) {
        caixasQuebradas = Math.max(0, caixasQuebradas - 1);
        cxObj.quebradaPeloJogador = false;
      }
      cxObj.quebrada = false;
      cxObj.grupo.visible = true;
    }
  }
  hud.caixas(caixasQuebradas, caixasTotal);

  // Restaura toras da perseguicao
  for (const t of toras) {
    t.quebrada = false;
    t.grupo.visible = true;
  }
}

function voltarAoCheckpoint(motivo) {
  if (emTransicaoRespawn || estado !== 'jogando') return;
  emTransicaoRespawn = true;
  quedas++;

  if (motivo === 'queda') {
    som.splash();
    som.queda();
    particulas.splashChocolate(jogador.pos.x, Y_CHOCOLATE, jogador.pos.z, 20, 1.1);
  } else if (motivo === 'triceratops') {
    som.rugido();
    som.dano();
  } else {
    som.dano();
  }

  perderVidaOuRecarregar();

  const executarRespawn = () => {
    if (
      motivo === 'triceratops' ||
      perseguicaoAtiva ||
      (checkpointAtual.s === S_CHECKPOINT_PERSEGUICAO && jogador.s < PERSEGUICAO.b)
    ) {
      checkpointAtual.s = S_CHECKPOINT_PERSEGUICAO;
      checkpointAtual.x = cx(S_CHECKPOINT_PERSEGUICAO);
      perseguicaoConcluida = false;
      resetarEstadoPerseguicao();
      if (estado === 'jogando') som.musica('parque');
    }

    const sResp = checkpointAtual.s;
    const xResp = segEm(sResp) ? cx(sResp) : checkpointAtual.x;
    const yResp = segEm(sResp) ? gy(sResp) : 0;
    jogador.resetarEm(sResp, xResp, yResp);
    jogador.invulneravel = 1.2;

    camPersT = 0;
    camYSuave = yResp;
    atualizarCamera(0, true);
    emTransicaoRespawn = false;
  };

  if (hud && typeof hud.fade === 'function') {
    hud.fade(executarRespawn);
  } else {
    executarRespawn();
  }
}

function aplicarDanoAoJogador(origemX, origemZ) {
  if (jogador.invulneravel > 0 || emTransicaoRespawn) return;
  if (jogador.escudo) {
    jogador.escudo = false;
    hud.escudo(false);
    jogador.invulneravel = 1.6;
    som.dano();
    hud.aviso('O Gnomo te protegeu!', 2.0);
    particulas.explosao(jogador.pos.x, jogador.pos.y + 1.0, jogador.pos.z, 14, [0xee5ca8, 0xffe86e, 0xffffff], 5.5, 0.75, 0.65, 6);
    // Pequeno empurrao seguro para cima
    const dx = jogador.pos.x - origemX;
    const dz = jogador.pos.z - origemZ;
    const d = Math.hypot(dx, dz) || 1;
    jogador.vel.x = (dx / d) * 4.5;
    jogador.vel.z = (dz / d) * 4.5;
    jogador.vel.y = 5.5;
    jogador.noChao = false;
    return;
  }
  voltarAoCheckpoint('dano');
}

function iniciarPerseguicao() {
  if (perseguicaoAtiva || perseguicaoConcluida) return;
  perseguicaoAtiva = true;
  triceratops.ativo = true;
  triceratops.caindoNoLago = false;
  triceratops.boiando = false;
  triceratops.s = Math.max(206, jogador.s - 14);
  triceratops.x = cx(triceratops.s);
  triceratops.y = segEm(triceratops.s) ? gy(triceratops.s) : 0;
  triceratops.vy = 0;
  triceratops.rotY = Math.PI;
  triceratops.timerPasso = 0;
  triceratops.grupo.position.set(triceratops.x, triceratops.y, -triceratops.s);
  triceratops.grupo.rotation.set(0, Math.PI, 0);
  triceratops.grupo.visible = true;

  tremorCam = 0.35;
  som.rugido();
  som.musica('perseguicao');
  hud.aviso('CORRE! O TRICERATOPS QUER BRINCAR!', 3.2);
}

// ============================================================================
// Leitura de entradas (teclado, gamepad, toque, mouse)
// ============================================================================
function teclaAtiva(...codigos) {
  for (const c of codigos) {
    if (teclas.has(c)) return true;
  }
  return false;
}

function lerEntradas() {
  let frente = 0;
  let direita = 0;

  // Teclado (aceita codigos KeyboardEvent.code e nomes simples para testes)
  if (teclaAtiva('ArrowUp', 'KeyW', 'w', 'W')) frente += 1;
  if (teclaAtiva('ArrowDown', 'KeyS', 's', 'S')) frente -= 1;
  if (teclaAtiva('ArrowRight', 'KeyD', 'd', 'D')) direita += 1;
  if (teclaAtiva('ArrowLeft', 'KeyA', 'a', 'A')) direita -= 1;

  let puloAgora = teclaAtiva('Space', ' ', 'pulo');
  let giroAgora = teclaAtiva('KeyX', 'x', 'X', 'ShiftLeft', 'ShiftRight', 'giro');

  // Toque (joystick virtual + botoes)
  if (toque) {
    if (Math.abs(toque.y) > 0.12) frente += toque.y;
    if (Math.abs(toque.x) > 0.12) direita += toque.x;
    if (toque.pulo) puloAgora = true;
    if (toque.giro) giroAgora = true;
  }

  // Gamepad
  if (typeof navigator !== 'undefined' && navigator.getGamepads) {
    const pads = navigator.getGamepads();
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (!gp) continue;
      const ax = gp.axes[0] || 0;
      const ay = gp.axes[1] || 0;
      if (Math.abs(ax) > 0.2) direita += ax;
      if (Math.abs(ay) > 0.2) frente -= ay;
      if (gp.buttons[12]?.pressed) frente += 1;
      if (gp.buttons[13]?.pressed) frente -= 1;
      if (gp.buttons[14]?.pressed) direita -= 1;
      if (gp.buttons[15]?.pressed) direita += 1;
      if (gp.buttons[0]?.pressed) puloAgora = true;
      if (gp.buttons[1]?.pressed || gp.buttons[2]?.pressed) giroAgora = true;

      const pausaPad = Boolean(gp.buttons[9]?.pressed);
      if (pausaPad && !pausaGamepadAntes && (estado === 'jogando' || estado === 'pausado')) {
        alternarPausa();
      }
      pausaGamepadAntes = pausaPad;
      break;
    }
  }

  // Normaliza vetor de direcao
  const mag = Math.hypot(direita, frente);
  if (mag > 1) {
    direita /= mag;
    frente /= mag;
  }

  _entrada.frente = frente;
  _entrada.direita = direita;
  _entrada.puloSegurado = puloAgora;
  _entrada.puloBorda = (puloAgora && !puloAntes) || puloLatch;
  _entrada.giroBorda = (giroAgora && !giroAntes) || giroLatch;

  puloAntes = puloAgora;
  giroAntes = giroAgora;
  puloLatch = false;
  giroLatch = false;
}

// ============================================================================
// Altura segura abaixo de (x, y, z) para sombra de mira e teletransporte
// ============================================================================
function calcularAlturaAbaixo(x, yRef, z) {
  const s = -z;
  let melhor = null;

  const seg = segEm(s);
  if (seg && Math.abs(x - cx(s)) <= seg.w) {
    const yChao = gy(s);
    if (yChao <= yRef + 0.25) melhor = yChao;
  }

  for (let i = 0; i < plataformas.length; i++) {
    const p = plataformas[i];
    if (
      Math.abs(x - p.x) <= p.largura * 0.5 + 0.15 &&
      Math.abs(z - p.z) <= p.profundidade * 0.5 + 0.15 &&
      p.y <= yRef + 0.25
    ) {
      if (melhor === null || p.y > melhor) melhor = p.y;
    }
  }

  for (let i = 0; i < caixas.length; i++) {
    const c = caixas[i];
    if (c.quebrada) continue;
    const topo = c.y + c.altura;
    if (
      Math.abs(x - c.x) <= c.largura * 0.5 + 0.12 &&
      Math.abs(z - c.z) <= c.largura * 0.5 + 0.12 &&
      topo <= yRef + 0.25
    ) {
      if (melhor === null || topo > melhor) melhor = topo;
    }
  }

  for (let i = 0; i < toras.length; i++) {
    const t = toras[i];
    if (t.quebrada) continue;
    const topo = t.y + t.altura;
    if (
      Math.abs(x - t.x) <= t.largura * 0.5 + 0.1 &&
      Math.abs(z - t.z) <= t.profundidade * 0.5 + 0.1 &&
      topo <= yRef + 0.25
    ) {
      if (melhor === null || topo > melhor) melhor = topo;
    }
  }

  return melhor;
}

// ============================================================================
// Atualizacao de plataformas, brigadeiros, dinos, bombons e Triceratops
// ============================================================================
function atualizarPlataformas(dt) {
  for (let i = 0; i < plataformas.length; i++) {
    const p = plataformas[i];
    const xAnt = p.x;
    const yAnt = p.y;
    const zAnt = p.z;

    if (p.modo === 'lateral') {
      p.x = p.xBase + Math.sin((tempoTotal * Math.PI * 2) / p.periodo + p.fase) * p.amp;
    } else if (p.modo === 'vertical') {
      p.y = p.yBase + Math.sin((tempoTotal * Math.PI * 2) / p.periodo + p.fase) * p.amp;
    }

    p.dx = p.x - xAnt;
    p.dy = p.y - yAnt;
    p.dz = p.z - zAnt;
    p.grupo.position.set(p.x, p.y, p.z);
  }
}

function atualizarBrigadeiros() {
  for (let i = 0; i < brigadeiros.length; i++) {
    const b = brigadeiros[i];
    const desloc = Math.sin((tempoTotal * Math.PI * 2) / b.periodo + b.fase) * b.amp;
    b.x = b.xBase + desloc;
    b.mesh.position.set(b.x, b.y, b.z);
    // Rolagem realista acompanhando o deslocamento lateral
    b.mesh.rotation.z = -desloc / b.raio;

    if (estado === 'jogando' && !emTransicaoRespawn) {
      const dx = jogador.pos.x - b.x;
      const dy = jogador.pos.y + 0.72 - b.y;
      const dz = jogador.pos.z - b.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < b.raio + 0.34) {
        aplicarDanoAoJogador(b.x, b.z);
      }
    }
  }
}

function atualizarBombons(dt) {
  if (timerSequenciaMoeda > 0) {
    timerSequenciaMoeda -= dt;
    if (timerSequenciaMoeda <= 0) sequenciaMoeda = 0;
  }

  const jx = jogador.pos.x;
  const jy = jogador.pos.y + 0.8;
  const jz = jogador.pos.z;

  for (let i = 0; i < bombons.length; i++) {
    const b = bombons[i];
    if (b.coletado) continue;

    // Coleta com raio 1.0 m
    if (estado === 'jogando' && !emTransicaoRespawn) {
      const dx = jx - b.x;
      const dy = jy - b.y;
      const dz = jz - b.z;
      if (dx * dx + dy * dy + dz * dz <= 1.0) {
        b.coletado = true;
        coletarUmBombom(b.x, b.y, b.z, true);
        _dummy.position.set(0, -9999, 0);
        _dummy.scale.set(0, 0, 0);
        _dummy.updateMatrix();
        for (let m = 0; m < malhasBombom.length; m++) {
          malhasBombom[m].setMatrixAt(i, _dummy.matrix);
        }
        continue;
      }
    }

    // Gira suavemente
    const flutuacao = Math.sin(tempoTotal * 3.2 + b.fase) * 0.08;
    _dummy.position.set(b.x, b.y + flutuacao, b.z);
    _dummy.rotation.set(0, tempoTotal * 2.6 + b.fase, 0);
    _dummy.scale.setScalar(0.78);
    _dummy.updateMatrix();
    for (let m = 0; m < malhasBombom.length; m++) {
      malhasBombom[m].setMatrixAt(i, _dummy.matrix);
    }
  }

  for (let m = 0; m < malhasBombom.length; m++) {
    malhasBombom[m].instanceMatrix.needsUpdate = true;
  }

  // Atualiza bombons saindo das caixas
  let mudouVoo = false;
  for (let i = 0; i < bombonsVoando.length; i++) {
    const bv = bombonsVoando[i];
    if (!bv.ativo) continue;
    mudouVoo = true;
    bv.t += dt;
    if (bv.t < 0.18) {
      bv.vy -= 14 * dt;
      bv.x += bv.vx * dt;
      bv.y += bv.vy * dt;
      bv.z += bv.vz * dt;
    } else {
      const k = Math.min(1, dt * 15);
      bv.x = lerpar(bv.x, jx, k);
      bv.y = lerpar(bv.y, jy, k);
      bv.z = lerpar(bv.z, jz, k);
      const dist = Math.hypot(jx - bv.x, jy - bv.y, jz - bv.z);
      if (dist < 0.65 || bv.t > 0.65) {
        bv.ativo = false;
        coletarUmBombom(jx, jy, jz, true);
        _dummy.position.set(0, -9999, 0);
        _dummy.scale.set(0, 0, 0);
        _dummy.updateMatrix();
        malhaBombomVoando.setMatrixAt(i, _dummy.matrix);
        continue;
      }
    }
    _dummy.position.set(bv.x, bv.y, bv.z);
    _dummy.rotation.set(0, tempoTotal * 8 + i, 0);
    _dummy.scale.setScalar(0.78);
    _dummy.updateMatrix();
    malhaBombomVoando.setMatrixAt(i, _dummy.matrix);
  }
  if (mudouVoo) malhaBombomVoando.instanceMatrix.needsUpdate = true;
}

function atualizarCaixasAnim(dt) {
  for (let i = 0; i < caixas.length; i++) {
    const c = caixas[i];
    if (c.quebrada) continue;
    if (c.timerMola > 0) {
      c.timerMola = Math.max(0, c.timerMola - dt);
      const p = c.timerMola / 0.28;
      const sy = 1 + Math.sin(p * Math.PI * 3) * 0.25 * p;
      const sxz = 1 / Math.sqrt(Math.max(0.5, sy));
      c.grupo.scale.set(sxz, sy, sxz);
    } else if (c.grupo.scale.y !== 1) {
      c.grupo.scale.set(1, 1, 1);
    }
  }
}

function lancarDinoLonge(dino) {
  dino.voando = true;
  dino.tempoVoo = 0;
  const dx = dino.x - jogador.pos.x;
  const dz = dino.z - jogador.pos.z;
  const d = Math.hypot(dx, dz) || 1;
  dino.vx = (dx / d) * 12 + (Math.random() - 0.5) * 3;
  dino.vy = 11.5;
  dino.vz = (dz / d) * 12 - 5;
  som.caixa();
  particulas.explosao(dino.x, dino.y + 0.8, dino.z, 12, [0xffe45e, 0xffffff, 0xff9f1c], 6.5, 0.8, 0.7, 8);
}

function atualizarDinos(dt) {
  for (let i = 0; i < dinos.length; i++) {
    const d = dinos[i];
    if (!d.ativo) continue;

    if (d.voando) {
      d.tempoVoo += dt;
      d.vy -= 22 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      d.grupo.position.set(d.x, d.y, d.z);
      d.grupo.rotation.y += dt * 16;
      d.grupo.rotation.z += dt * 11;

      d.timerEstrela -= dt;
      if (d.timerEstrela <= 0) {
        d.timerEstrela = 0.06;
        particulas.emitir(
          d.x + (Math.random() - 0.5) * 0.6,
          d.y + 0.7,
          d.z + (Math.random() - 0.5) * 0.6,
          (Math.random() - 0.5) * 2,
          1.5,
          (Math.random() - 0.5) * 2,
          0xffe45e,
          0.75,
          0.45,
          3
        );
      }

      if (d.tempoVoo > 1.55) {
        d.ativo = false;
        d.grupo.visible = false;
      }
      continue;
    }

    // Patrulha de lado a lado
    d.x += d.dir * d.vel * dt;
    if (d.x > d.xBase + d.faixa) {
      d.x = d.xBase + d.faixa;
      d.dir = -1;
    } else if (d.x < d.xBase - d.faixa) {
      d.x = d.xBase - d.faixa;
      d.dir = 1;
    }

    const rotAlvo = d.dir > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    d.grupo.rotation.y += deltaAngulo(d.grupo.rotation.y, rotAlvo) * Math.min(1, dt * 10);
    d.grupo.position.set(d.x, d.y, d.z);

    if (d.mixer) {
      d.mixer.update(dt);
    } else if (d.fallbackPernas) {
      const t = tempoTotal * 9 + d.faseInicial;
      d.fallbackPernas[0].rotation.x = Math.sin(t) * 0.65;
      d.fallbackPernas[1].rotation.x = -Math.sin(t) * 0.65;
    }

    // Interacao com o jogador
    if (estado === 'jogando' && !emTransicaoRespawn) {
      const dx = jogador.pos.x - d.x;
      const dz = jogador.pos.z - d.z;
      const distXZ = Math.hypot(dx, dz);
      const dy = jogador.pos.y - d.y;

      // Giro afasta o dino rodando com estrelinhas
      if (jogador.girando && distXZ < 1.65 && dy > -0.7 && dy < 1.5) {
        lancarDinoLonge(d);
        continue;
      }

      // Pular em cima tambem afasta o dino e quica o jogador
      if (distXZ < 1.08 && dy >= 0.48 && dy <= 1.5 && jogador.vel.y < -0.2) {
        jogador.vel.y = VEL_QUICA_DINO;
        jogador.noChao = false;
        jogador.pulosRestantes = 1;
        jogador.aplicarAchataEstica(1.2, 0.88);
        som.pulo();
        lancarDinoLonge(d);
        continue;
      }

      // Encostar sem girar causa dano
      if (distXZ < 0.92 && dy > -0.6 && dy < 1.15) {
        if (jogador.escudo) {
          aplicarDanoAoJogador(d.x, d.z);
          lancarDinoLonge(d);
        } else {
          aplicarDanoAoJogador(d.x, d.z);
        }
      }
    }
  }
}

function atualizarTriceratops(dt) {
  if (!triceratops) return;

  // Se ja caiu no lago de chocolate, fica boiando feliz com coracoes
  if (triceratops.boiando) {
    triceratops.grupo.visible = true;
    const flutuacao = Math.sin(tempoTotal * 2.6) * 0.16;
    triceratops.grupo.position.set(triceratops.x, Y_CHOCOLATE - 0.55 + flutuacao, -triceratops.s);
    triceratops.grupo.rotation.z = Math.sin(tempoTotal * 1.9) * 0.08;
    triceratops.grupo.rotation.x = -0.18 + Math.sin(tempoTotal * 2.1) * 0.06;
    if (triceratops.mixer) triceratops.mixer.update(dt * 0.45);

    for (let i = 0; i < coracoesTri.length; i++) {
      const c = coracoesTri[i];
      c.sprite.visible = true;
      const ciclo = (tempoTotal * 0.55 + c.fase) % 1;
      c.sprite.position.set(
        triceratops.x + c.ox + Math.sin(tempoTotal * 2.5 + c.fase) * 0.25,
        Y_CHOCOLATE + 1.4 + ciclo * 3.2,
        -triceratops.s + c.oz
      );
      const esc = 0.7 + Math.sin(ciclo * Math.PI) * 0.45;
      c.sprite.scale.set(esc, esc, 1);
    }
    return;
  }

  if (triceratops.caindoNoLago) {
    triceratops.s = Math.min(332.3, triceratops.s + 6.5 * dt);
    triceratops.vy -= 26 * dt;
    triceratops.y += triceratops.vy * dt;
    triceratops.grupo.position.set(triceratops.x, triceratops.y, -triceratops.s);
    triceratops.grupo.rotation.x = Math.min(0.45, triceratops.grupo.rotation.x + dt * 1.2);
    if (triceratops.mixer) triceratops.mixer.update(dt);

    if (triceratops.y <= Y_CHOCOLATE - 0.55) {
      triceratops.y = Y_CHOCOLATE - 0.55;
      triceratops.caindoNoLago = false;
      triceratops.boiando = true;
      som.splash();
      particulas.splashChocolate(triceratops.x, Y_CHOCOLATE, -triceratops.s, 30, 1.55);
      tremorCam = 0.28;
    }
    return;
  }

  if (!perseguicaoAtiva || !triceratops.ativo) return;

  // Velocidade adaptativa do Triceratops
  const dist = jogador.s - triceratops.s;
  let velTri = 6.9;
  if (dist > 13) velTri = 7.8;
  else if (dist < 4) velTri = 6.0;

  triceratops.s += velTri * dt;

  // Acompanha x do jogador suavemente dentro da trilha
  const alvoX = limitar(jogador.pos.x, cx(triceratops.s) - 3.2, cx(triceratops.s) + 3.2);
  const dxMove = (alvoX - triceratops.x) * Math.min(1, dt * 3.4);
  triceratops.x += dxMove;

  // Altura: pula sobre os buracos da perseguicao ([248..251], [275..278.2], [303..306.2])
  let emPulo = false;
  const segTri = segEm(triceratops.s);
  if (segTri) {
    triceratops.y = gy(triceratops.s);
  } else {
    // Verifica se esta num dos vaos pulaveis
    let achouVao = false;
    for (let i = 0; i < SEGS.length - 1; i++) {
      const a = SEGS[i];
      const b = SEGS[i + 1];
      if (triceratops.s > a.b && triceratops.s < b.a && a.b < 329) {
        const t = (triceratops.s - a.b) / (b.a - a.b);
        triceratops.y = lerpar(gy(a.b), gy(b.a), t) + 4 * 2.1 * t * (1 - t);
        emPulo = true;
        achouVao = true;
        break;
      }
    }
    if (!achouVao && triceratops.s >= 330) {
      // Cai no ultimo lago de chocolate
      triceratops.caindoNoLago = true;
      triceratops.vy = 4.2;
      perseguicaoAtiva = false;
      perseguicaoConcluida = true;
      som.musica('parque');
      hud.aviso('O Triceratops caiu no chocolate!', 3.0);
      return;
    }
  }

  triceratops.rotY = Math.atan2(dxMove / Math.max(dt, 0.001), -velTri);
  triceratops.grupo.position.set(triceratops.x, triceratops.y, -triceratops.s);
  triceratops.grupo.rotation.set(emPulo ? -0.18 : 0, triceratops.rotY, 0);

  if (triceratops.mixer) {
    triceratops.mixer.update(dt);
  } else if (triceratops.fallbackPernas) {
    const t = tempoTotal * 12;
    triceratops.fallbackPernas.forEach((p, idx) => {
      p.rotation.x = Math.sin(t + (idx % 2 === 0 ? 0 : Math.PI)) * 0.7;
    });
  }

  // Pisadas ritmadas e tremor leve
  if (!emPulo) {
    triceratops.timerPasso -= dt;
    if (triceratops.timerPasso <= 0) {
      triceratops.timerPasso = 0.34;
      const prox = limitar(1 - Math.max(0, dist) / 20, 0.15, 1);
      som.pisada(prox * 0.7);
      tremorCam = Math.max(tremorCam, prox * 0.16);
      particulas.poeira(triceratops.x, triceratops.y + 0.1, -triceratops.s + 1.2, 3);
    }
  }

  // Atravessa caixas e toras espalhando pedacos
  for (let i = 0; i < caixas.length; i++) {
    const c = caixas[i];
    if (c.quebrada || !c.perseguicao) continue;
    if (Math.abs(c.s - triceratops.s) < 2.2 && Math.abs(c.x - triceratops.x) < 2.4) {
      quebrarCaixa(c, false);
    }
  }

  for (let i = 0; i < toras.length; i++) {
    const t = toras[i];
    if (t.quebrada) continue;
    if (Math.abs(t.s - triceratops.s) < 2.1 && Math.abs(t.x - triceratops.x) < t.largura * 0.5 + 1.6) {
      t.quebrada = true;
      t.grupo.visible = false;
      som.caixa();
      particulas.explosao(t.x, t.y + 0.4, t.z, 14, [0x6b4426, 0x9c663a, 0xd9b382], 7.0, 1.1, 0.75, 20);
    }
  }

  // Checa se alcancou o jogador
  if (estado === 'jogando' && !emTransicaoRespawn) {
    if (
      Math.abs(jogador.s - triceratops.s) < 2.15 &&
      Math.abs(jogador.pos.x - triceratops.x) < 1.85 &&
      Math.abs(jogador.pos.y - triceratops.y) < 2.4
    ) {
      voltarAoCheckpoint('triceratops');
    }
  }

  // Jogador pulou o ultimo buraco e chegou em 334.5: encerra perseguicao e derruba dino no chocolate
  if (jogador.s >= PERSEGUICAO.b) {
    perseguicaoAtiva = false;
    perseguicaoConcluida = true;
    triceratops.caindoNoLago = true;
    triceratops.s = Math.max(triceratops.s, 330.2);
    triceratops.x = cx(332);
    triceratops.y = gy(330);
    triceratops.vy = 4.6;
    som.musica('parque');
    hud.aviso('O Triceratops caiu no chocolate!', 3.0);
  }
}

function atualizarMeta(dt) {
  if (!metaObj) return;
  metaObj.semente.rotation.y += dt * 1.8;
  metaObj.semente.position.y = 1.95 + Math.sin(tempoTotal * 2.8) * 0.18;
  metaObj.halo.lookAt(camera.position);

  metaObj.timerBrilho -= dt;
  if (metaObj.timerBrilho <= 0 && Math.abs(jogador.s - S_META) < 35) {
    metaObj.timerBrilho = 0.22;
    particulas.emitir(
      metaObj.x + (Math.random() - 0.5) * 1.2,
      metaObj.y + 1.5 + Math.random() * 1.1,
      metaObj.z + (Math.random() - 0.5) * 1.2,
      (Math.random() - 0.5) * 0.8,
      1.2,
      (Math.random() - 0.5) * 0.8,
      0xffe97d,
      0.55,
      0.7,
      1.5
    );
  }

  // Checa toque na chegada
  if (estado === 'jogando' && !emTransicaoRespawn) {
    const dist = Math.hypot(
      jogador.pos.x - metaObj.x,
      jogador.pos.y + 0.8 - (metaObj.y + 1.6),
      jogador.pos.z - metaObj.z
    );
    // Quem passa ao lado ou por cima da semente tambem termina a fase
    if (dist < 1.95 || jogador.s > S_META + 0.5) {
      ativarVitoria();
    }
  }
}

function ativarVitoria() {
  estado = 'vitoria';
  timerVitoria = 0;
  fimMostrado = false;
  anguloCamVitoria = 0;
  jogador.vel.set(0, 0, 0);
  jogador.girando = false;
  jogador.rotY = 0; // vira para frente da camera celebrando
  // Desce do pedestal para a danca aparecer inteira
  if (metaObj) jogador.pos.set(metaObj.x, gy(S_META - 3.2), metaObj.z + 3.2);
  som.musica('vitoria');
  particulas.confete(jogador.pos.x, jogador.pos.y, jogador.pos.z, 26);
  hud.aviso('SEMENTE DE CACAU ENCONTRADA!', 2.6);
}

// ============================================================================
// Passo de fisica fixo (1/120 s)
// ============================================================================
function passoFisico(dt) {
  tempoTotal += dt;

  // Na tela de titulo, mantem o mundo vivo e suave sem mover o jogador
  if (estado === 'titulo') {
    atualizarPlataformas(dt);
    atualizarBrigadeiros();
    atualizarBombons(dt);
    atualizarMeta(dt);
    particulas.atualizar(dt);
    const altS = calcularAlturaAbaixo(jogador.pos.x, jogador.pos.y, jogador.pos.z);
    jogador.sincronizarVisual(dt, tempoTotal, estado, altS);
    atualizarCamera(dt, false);
    mundo.atualizar(dt, tempoTotal, jogador.s);
    return;
  }

  if (estado === 'pausado' || estado === 'carregando') {
    return;
  }

  // Estado de vitoria: danca, confete e camera girando na frente
  if (estado === 'vitoria') {
    timerVitoria += dt;
    atualizarPlataformas(dt);
    atualizarTriceratops(dt);
    atualizarMeta(dt);
    particulas.atualizar(dt);

    if (Math.random() < dt * 8) {
      particulas.confete(jogador.pos.x, jogador.pos.y, jogador.pos.z, 3);
    }

    const altS = calcularAlturaAbaixo(jogador.pos.x, jogador.pos.y, jogador.pos.z);
    jogador.sincronizarVisual(dt, tempoTotal, estado, altS);
    atualizarCamera(dt, false);
    mundo.atualizar(dt, tempoTotal, jogador.s);

    if (!fimMostrado && timerVitoria >= 1.5) {
      fimMostrado = true;
      hud.fim(
        {
          bombons: bombonsColetados,
          totalBombons: bombonsTotal,
          caixas: caixasQuebradas,
          totalCaixas: caixasTotal,
          tempo: tempoFase,
          quedas,
        },
        () => reiniciarFase()
      );
    }
    return;
  }

  // Estado 'jogando'
  tempoFase += dt;
  lerEntradas();
  atualizarPlataformas(dt);

  if (!emTransicaoRespawn) {
    atualizarFisicaJogador(dt);
  }

  // Checkpoint automatico: quem passa pulando pelo caixote tambem salva
  if (jogador.noChao && !emTransicaoRespawn) {
    for (let i = 0; i < caixas.length; i++) {
      const c = caixas[i];
      if (c.tipo === 'checkpoint' && !c.quebrada && c.s > checkpointAtual.s && jogador.s > c.s) quebrarCaixa(c, true);
    }
  }

  // Dispara perseguicao ao cruzar s=226
  if (!perseguicaoAtiva && !perseguicaoConcluida && jogador.s >= S_GATILHO_PERSEGUICAO) {
    iniciarPerseguicao();
  }

  atualizarCaixasAnim(dt);
  atualizarBombons(dt);
  atualizarBrigadeiros();
  atualizarDinos(dt);
  atualizarTriceratops(dt);
  atualizarMeta(dt);
  particulas.atualizar(dt);

  const altSombra = calcularAlturaAbaixo(jogador.pos.x, jogador.pos.y, jogador.pos.z);
  jogador.sincronizarVisual(dt, tempoTotal, estado, altSombra);
  atualizarCamera(dt, false);
  mundo.atualizar(dt, tempoTotal, jogador.s);
}

function atualizarFisicaJogador(dt) {
  const j = jogador;
  const estavaNoChao = j.noChao;

  // Se estiver em cima de uma plataforma movel, acompanha o movimento dela
  if (j.noChao && j.plataformaAtual) {
    j.pos.x += j.plataformaAtual.dx;
    j.pos.y += j.plataformaAtual.dy;
    j.pos.z += j.plataformaAtual.dz;
  }

  // Timers do jogador
  if (j.invulneravel > 0) j.invulneravel = Math.max(0, j.invulneravel - dt);
  if (j.coyote > 0) j.coyote = Math.max(0, j.coyote - dt);
  if (j.bufferPulo > 0) j.bufferPulo = Math.max(0, j.bufferPulo - dt);
  if (j.recargaGiro > 0) j.recargaGiro = Math.max(0, j.recargaGiro - dt);

  if (j.girando) {
    j.tempoGiro -= dt;
    if (j.tempoGiro <= 0) {
      j.girando = false;
      j.tempoGiro = 0;
      j.recargaGiro = RECARGA_GIRO;
    }
  }

  if (_entrada.puloBorda) j.bufferPulo = TEMPO_BUFFER_PULO;
  if (_entrada.giroBorda) j.iniciarGiro();

  // Mapeamento de direcao de movimento
  let dirX = 0;
  let dirZ = 0;
  if (perseguicaoAtiva) {
    // Na perseguicao, tanto frente quanto tras avancam (-z); lateral e relativo a camera
    const avanco = Math.abs(_entrada.frente);
    dirZ = -avanco;
    dirX = -_entrada.direita; // camera na frente olhando para +z: direita da tela = -x
  } else {
    dirX = _entrada.direita;
    dirZ = -_entrada.frente;
  }

  const magDir = Math.hypot(dirX, dirZ);
  const alvoVx = magDir > 0.01 ? (dirX / Math.max(1, magDir)) * VEL_MAX : 0;
  const alvoVz = magDir > 0.01 ? (dirZ / Math.max(1, magDir)) * VEL_MAX : 0;

  const acel = j.noChao ? (magDir > 0.01 ? ACEL_CHAO : DESACEL_CHAO) : (magDir > 0.01 ? ACEL_AR : DESACEL_AR);
  const passoVel = acel * dt;

  const dvx = alvoVx - j.vel.x;
  const dvz = alvoVz - j.vel.z;
  const distV = Math.hypot(dvx, dvz);
  if (distV <= passoVel) {
    j.vel.x = alvoVx;
    j.vel.z = alvoVz;
  } else {
    j.vel.x += (dvx / distV) * passoVel;
    j.vel.z += (dvz / distV) * passoVel;
  }

  // Rotacao suave para a direcao do movimento
  const velH = Math.hypot(j.vel.x, j.vel.z);
  if (velH > 0.35) {
    const rotAlvo = Math.atan2(j.vel.x, j.vel.z);
    j.rotY += deltaAngulo(j.rotY, rotAlvo) * Math.min(1, dt * 14);
  }

  // Pulo com buffer, coyote e pulo duplo
  if (j.bufferPulo > 0) {
    if (j.coyote > 0) {
      j.vel.y = VEL_PULO;
      j.noChao = false;
      j.coyote = 0;
      j.bufferPulo = 0;
      j.pulosRestantes = 1;
      j.plataformaAtual = null;
      j.aplicarAchataEstica(1.22, 0.88);
      particulas.poeira(j.pos.x, j.pos.y, j.pos.z, 5);
      som.pulo();
    } else if (j.pulosRestantes > 0) {
      j.vel.y = VEL_PULO_DUPLO;
      j.noChao = false;
      j.bufferPulo = 0;
      j.pulosRestantes = 0;
      j.plataformaAtual = null;
      j.aplicarAchataEstica(1.18, 0.9);
      particulas.explosao(j.pos.x, j.pos.y + 0.15, j.pos.z, 6, [0xffffff, 0xffe45e], 2.8, 0.5, 0.35, 4);
      som.puloDuplo();
    }
  }

  // Gravidade com altura variavel ao soltar o botao de pulo
  let gravEfetiva = GRAVIDADE;
  if (j.vel.y > 2.5 && !_entrada.puloSegurado) {
    gravEfetiva = GRAVIDADE * 2.15;
  }
  j.vel.y = Math.max(-QUEDA_MAX, j.vel.y - gravEfetiva * dt);

  // Guarda posicao anterior antes de integrar
  const xAnt = j.pos.x;
  const yAnt = j.pos.y;
  const zAnt = j.pos.z;
  const sAnt = -zAnt;

  // Movimento horizontal
  j.pos.x += j.vel.x * dt;
  j.pos.z += j.vel.z * dt;

  // Limites iniciais e finais do corredor
  if (-j.pos.z < S_MIN_MUNDO) {
    j.pos.z = -S_MIN_MUNDO;
    if (j.vel.z > 0) j.vel.z = 0;
  }
  if (-j.pos.z > S_MAX_MUNDO) {
    j.pos.z = -S_MAX_MUNDO;
    if (j.vel.z < 0) j.vel.z = 0;
  }

  // Muro lateral nos segmentos com muro e nos vaos entre eles
  const sNovo = -j.pos.z;
  const wMuro = larguraMuroEm(sNovo);
  if (wMuro > 0) {
    const limite = wMuro - 0.4;
    const centro = cx(sNovo);
    if (j.pos.x > centro + limite) {
      j.pos.x = centro + limite;
      if (j.vel.x > 0) j.vel.x = 0;
    } else if (j.pos.x < centro - limite) {
      j.pos.x = centro - limite;
      if (j.vel.x < 0) j.vel.x = 0;
    }
  }

  // Protecao contra teleportar para cima ao encostar na borda frontal ou lateral de um segmento abaixo do topo
  const segAnt = segEm(sAnt);
  const segNovo = segEm(sNovo);
  if (segNovo) {
    const yTopoSeg = gy(sNovo);
    const dentroXNovo = Math.abs(j.pos.x - cx(sNovo)) <= segNovo.w + MEIA_LARG_JOG * 0.4;
    if (dentroXNovo && j.pos.y < yTopoSeg - TOL_DEGRAU) {
      if (segAnt !== segNovo) {
        // Encostou na frente ou atras do segmento vindo do buraco
        if (sAnt < segNovo.a) {
          j.pos.z = -(segNovo.a - MEIA_LARG_JOG);
          if (j.vel.z < 0) j.vel.z = 0;
        } else if (sAnt > segNovo.b) {
          j.pos.z = -(segNovo.b + MEIA_LARG_JOG);
          if (j.vel.z > 0) j.vel.z = 0;
        }
      } else if (!segNovo.muro) {
        // No rio sem muro: se entrou pela lateral abaixo do topo, empurra para fora
        const dentroXAnt = Math.abs(xAnt - cx(sAnt)) <= segNovo.w;
        if (!dentroXAnt) {
          const sinal = xAnt >= cx(sNovo) ? 1 : -1;
          j.pos.x = cx(sNovo) + sinal * (segNovo.w + MEIA_LARG_JOG);
          j.vel.x = 0;
        }
      }
    }
  }

  // Giro quebra caixas proximas
  if (j.girando) {
    for (let i = 0; i < caixas.length; i++) {
      const c = caixas[i];
      if (c.quebrada || c.tipo === 'mola') continue;
      const distXZ = Math.hypot(j.pos.x - c.x, j.pos.z - c.z);
      if (distXZ <= 1.48 && j.pos.y + ALT_JOG > c.y - 0.1 && j.pos.y < c.y + c.altura + 0.25) {
        quebrarCaixa(c, true);
      }
    }
  }

  // Colisao horizontal com solidos (caixas, plataformas, toras)
  resolverColisaoHorizontalSolidos(j);

  // Movimento vertical
  j.pos.y += j.vel.y * dt;
  j.noChao = false;
  j.plataformaAtual = null;

  // Colisao vertical com solidos (caixas, plataformas, toras)
  resolverColisaoVerticalSolidos(j, yAnt, estavaNoChao);

  // Colisao com o chao da trilha
  const sFinal = -j.pos.z;
  const segFinal = segEm(sFinal);
  if (segFinal && Math.abs(j.pos.x - cx(sFinal)) <= segFinal.w) {
    const yChao = gy(sFinal);
    const podePousar = yAnt >= yChao - TOL_DEGRAU;
    const grudaDescida = estavaNoChao && j.vel.y <= 0 && j.pos.y <= yChao + 0.24;
    if (podePousar && ((j.vel.y <= 0 && j.pos.y <= yChao + 0.06) || grudaDescida)) {
      if (!estavaNoChao && j.vel.y < -4) {
        j.aplicarAchataEstica(0.8, 1.14);
        particulas.poeira(j.pos.x, yChao, j.pos.z, 5);
      }
      j.pos.y = yChao;
      j.vel.y = 0;
      j.noChao = true;
      j.plataformaAtual = null;
    }
  }

  // Atualiza coyote, pulo duplo e poeira nos pes
  if (j.noChao) {
    j.coyote = TEMPO_COYOTE;
    j.pulosRestantes = 2;
    if (velH > 2.2) {
      j.tempoPassoPoeira -= dt;
      if (j.tempoPassoPoeira <= 0) {
        j.tempoPassoPoeira = 0.13;
        particulas.poeira(j.pos.x, j.pos.y, j.pos.z, 1);
      }
    }
  }

  // Queda no chocolate
  if (j.pos.y < Y_CHOCOLATE) {
    voltarAoCheckpoint('queda');
  }
}

function resolverColisaoHorizontalSolidos(j) {
  const r = MEIA_LARG_JOG;

  const empurrarCaixaAABB = (sx, sy, sz, mLarg, alt, mProf) => {
    if (j.pos.y + TOL_DEGRAU >= sy + alt || j.pos.y + ALT_JOG <= sy + 0.05) return false;
    const dx = j.pos.x - sx;
    const dz = j.pos.z - sz;
    const ox = mLarg + r - Math.abs(dx);
    const oz = mProf + r - Math.abs(dz);
    if (ox > 0 && oz > 0) {
      if (ox < oz) {
        j.pos.x += dx >= 0 ? ox : -ox;
        j.vel.x = 0;
      } else {
        j.pos.z += dz >= 0 ? oz : -oz;
        j.vel.z = 0;
      }
      return true;
    }
    return false;
  };

  for (let i = 0; i < caixas.length; i++) {
    const c = caixas[i];
    if (c.quebrada) continue;
    const tocou = empurrarCaixaAABB(c.x, c.y, c.z, c.largura * 0.5, c.altura, c.largura * 0.5);
    if (tocou && c.tipo === 'checkpoint' && !c.quebrada) {
      quebrarCaixa(c, true);
    }
  }

  for (let i = 0; i < plataformas.length; i++) {
    const p = plataformas[i];
    empurrarCaixaAABB(p.x, p.y - p.espessura, p.z, p.largura * 0.5, p.espessura, p.profundidade * 0.5);
  }

  for (let i = 0; i < toras.length; i++) {
    const t = toras[i];
    if (t.quebrada) continue;
    empurrarCaixaAABB(t.x, t.y, t.z, t.largura * 0.5, t.altura, t.profundidade * 0.5);
  }
}

function resolverColisaoVerticalSolidos(j, yAnt, estavaNoChao) {
  const r = MEIA_LARG_JOG;

  // Plataformas
  for (let i = 0; i < plataformas.length; i++) {
    const p = plataformas[i];
    if (
      Math.abs(j.pos.x - p.x) >= p.largura * 0.5 + r * 0.8 ||
      Math.abs(j.pos.z - p.z) >= p.profundidade * 0.5 + r * 0.8
    ) {
      continue;
    }
    const topo = p.y;
    const fundo = p.y - p.espessura;
    if (j.vel.y <= 0 && yAnt >= topo - TOL_DEGRAU && j.pos.y <= topo + 0.08) {
      if (!estavaNoChao && j.vel.y < -4) {
        j.aplicarAchataEstica(0.8, 1.14);
        particulas.poeira(j.pos.x, topo, j.pos.z, 5);
      }
      j.pos.y = topo;
      j.vel.y = 0;
      j.noChao = true;
      j.plataformaAtual = p;
    } else if (j.vel.y > 0 && yAnt + ALT_JOG <= fundo + 0.25 && j.pos.y + ALT_JOG > fundo) {
      j.pos.y = fundo - ALT_JOG;
      j.vel.y = 0;
    }
  }

  // Caixas
  for (let i = 0; i < caixas.length; i++) {
    const c = caixas[i];
    if (c.quebrada) continue;
    if (
      Math.abs(j.pos.x - c.x) >= c.largura * 0.5 + r * 0.78 ||
      Math.abs(j.pos.z - c.z) >= c.largura * 0.5 + r * 0.78
    ) {
      continue;
    }
    const topo = c.y + c.altura;
    const fundo = c.y;

    // Pousando ou pulando em cima da caixa
    if (j.vel.y <= 0 && yAnt >= topo - TOL_DEGRAU && j.pos.y <= topo + 0.06) {
      if (c.tipo === 'mola') {
        j.pos.y = topo;
        j.vel.y = VEL_MOLA;
        j.noChao = false;
        j.coyote = 0;
        j.pulosRestantes = 1;
        j.aplicarAchataEstica(1.28, 0.84);
        c.timerMola = 0.28;
        som.mola();
        particulas.explosao(c.x, topo + 0.1, c.z, 8, [0x60a5fa, 0xffe45e, 0xffffff], 4.2, 0.6, 0.45, 8);
      } else {
        // Quebra por pulo em cima e quica a 9 m/s
        j.pos.y = topo;
        j.vel.y = VEL_QUICA_CAIXA;
        j.noChao = false;
        j.coyote = 0;
        j.pulosRestantes = 1;
        j.aplicarAchataEstica(1.18, 0.9);
        quebrarCaixa(c, true);
      }
      continue;
    }

    // Cabecada por baixo quebra caixas empilhadas/altas
    if (j.vel.y > 0 && yAnt + ALT_JOG <= fundo + 0.28 && j.pos.y + ALT_JOG > fundo) {
      j.pos.y = fundo - ALT_JOG;
      j.vel.y = -1.5;
      if (c.tipo !== 'mola') {
        quebrarCaixa(c, true);
      }
    }
  }

  // Toras
  for (let i = 0; i < toras.length; i++) {
    const t = toras[i];
    if (t.quebrada) continue;
    if (
      Math.abs(j.pos.x - t.x) >= t.largura * 0.5 + r * 0.7 ||
      Math.abs(j.pos.z - t.z) >= t.profundidade * 0.5 + r * 0.7
    ) {
      continue;
    }
    const topo = t.y + t.altura;
    if (j.vel.y <= 0 && yAnt >= topo - TOL_DEGRAU && j.pos.y <= topo + 0.06) {
      j.pos.y = topo;
      j.vel.y = 0;
      j.noChao = true;
    }
  }
}

// ============================================================================
// Controle da camera (titulo, seguimento, perseguicao 0.8 s, vitoria)
// ============================================================================
function atualizarCamera(dt, instantaneo = false) {
  const j = jogador;
  const s = j.s;
  const centro = cx(s);

  // Suaviza altura da camera para evitar saltos bruscos
  const yRef = j.noChao ? j.pos.y : lerpar(camYSuave, j.pos.y, 0.35);
  if (instantaneo || dt <= 0) {
    camYSuave = j.pos.y;
  } else {
    camYSuave = lerpar(camYSuave, yRef, Math.min(1, dt * 6.5));
  }

  // Tela de titulo: enquadra Valdirzinho e o portico ao fundo
  if (estado === 'titulo') {
    const balanco = Math.sin(tempoTotal * 0.55) * 1.1;
    if (Math.abs(camera.fov - 54) > 0.05) {
      camera.fov = 54;
      camera.updateProjectionMatrix();
    }
    camera.position.set(centro + balanco, camYSuave + 3.6, j.pos.z + 6.8);
    camera.lookAt(centro, camYSuave + 1.5, j.pos.z - 8);
    atualizarLuzSol();
    return;
  }

  // Vitoria: gira devagar na frente do jogador dancando
  if (estado === 'vitoria') {
    // Balanca de um lado para o outro para nunca mostrar as costas do Valdirzinho
    const angV = Math.sin((anguloCamVitoria += dt * 0.45)) * 0.6;
    const raio = 4.6;
    // Em tela larga o painel fica na direita, entao o Valdirzinho danca na esquerda
    const ladoV = camera.aspect > 1.9 ? 1.9 : camera.aspect > 1.2 ? 1.25 : 0;
    const cxV = j.pos.x + Math.sin(angV) * raio;
    const czV = j.pos.z + Math.cos(angV) * raio;
    const novoFov = lerpar(camera.fov, 50, Math.min(1, dt * 4));
    if (Math.abs(camera.fov - novoFov) > 0.05) {
      camera.fov = novoFov;
      camera.updateProjectionMatrix();
    }
    camera.position.lerp(_v1.set(cxV, j.pos.y + 1.7, czV), instantaneo ? 1 : Math.min(1, dt * 4));
    camera.lookAt(j.pos.x + Math.cos(angV) * ladoV, j.pos.y + 0.95, j.pos.z - Math.sin(angV) * ladoV);
    atualizarLuzSol();
    return;
  }

  // Transicao suave de 0.8 s entre camera normal e camera de perseguicao
  const alvoPers = perseguicaoAtiva ? 1 : 0;
  if (instantaneo) {
    camPersT = alvoPers;
  } else {
    const passoT = dt / 0.8;
    if (camPersT < alvoPers) camPersT = Math.min(alvoPers, camPersT + passoT);
    else if (camPersT > alvoPers) camPersT = Math.max(alvoPers, camPersT - passoT);
  }
  const fPers = suavizar(camPersT);

  // Camera normal: atras 7.5 m, 4 m acima, olhando 4 m a frente, segue x em ~60%
  const xCamNorm = centro + (j.pos.x - centro) * 0.6;
  const xAlvoNorm = cx(s + 4) + (j.pos.x - centro) * 0.45;
  _camPosNormal.set(xCamNorm, camYSuave + 4.0, j.pos.z + 7.5);
  _camAlvoNormal.set(xAlvoNorm, camYSuave + 1.35, j.pos.z - 4.0);

  // Camera de perseguicao: 12 m a frente, 4.5 m acima, olhando para tras
  const xCamPers = cx(s + 10) + (j.pos.x - centro) * 0.45;
  const xAlvoPers = centro + (j.pos.x - centro) * 0.55;
  _camPosPers.set(xCamPers, camYSuave + 4.5, j.pos.z - 12.0);
  _camAlvoPers.set(xAlvoPers, camYSuave + 1.65, j.pos.z + 2.5);

  // Mistura com leve arco lateral durante a transicao para nao atravessar o personagem
  _camPosFinal.lerpVectors(_camPosNormal, _camPosPers, fPers);
  _camPosFinal.x += Math.sin(fPers * Math.PI) * 4.5;
  _camAlvoFinal.lerpVectors(_camAlvoNormal, _camAlvoPers, fPers);

  // Tremor leve na perseguicao
  if (tremorCam > 0) {
    tremorCam = Math.max(0, tremorCam - dt * 1.4);
    const amp = tremorCam * 0.35;
    _camPosFinal.x += (Math.random() - 0.5) * amp;
    _camPosFinal.y += (Math.random() - 0.5) * amp;
  }

  const fovAlvo = lerpar(55, 64, fPers);
  if (Math.abs(camera.fov - fovAlvo) > 0.05) {
    camera.fov = fovAlvo;
    camera.updateProjectionMatrix();
  }

  if (instantaneo || dt <= 0) {
    camera.position.copy(_camPosFinal);
  } else {
    const kCam = Math.min(1, dt * 12);
    camera.position.lerp(_camPosFinal, kCam);
  }
  camera.lookAt(_camAlvoFinal);

  atualizarLuzSol();
}

function atualizarLuzSol() {
  if (!jogador) return;
  const jx = jogador.pos.x;
  const jy = jogador.pos.y;
  const jz = jogador.pos.z;
  luzSol.position.set(jx + 18, jy + 28, jz + 14);
  luzSol.target.position.set(jx, jy, jz);
  luzSol.target.updateMatrixWorld();
}

// ============================================================================
// Reinicio de estado (sem recarregar a pagina) e teletransporte
// ============================================================================
function reiniciarFase(sDestino = 0) {
  tempoFase = 0;
  bombonsColetados = 0;
  bombonsParaVida = 0;
  sequenciaMoeda = 0;
  timerSequenciaMoeda = 0;
  caixasQuebradas = 0;
  quedas = 0;
  emTransicaoRespawn = false;
  timerVitoria = 0;
  fimMostrado = false;

  // Restaura bombons
  for (let i = 0; i < bombons.length; i++) {
    bombons[i].coletado = false;
  }
  for (let i = 0; i < bombonsVoando.length; i++) {
    bombonsVoando[i].ativo = false;
    _dummy.position.set(0, -9999, 0);
    _dummy.scale.set(0, 0, 0);
    _dummy.updateMatrix();
    if (malhaBombomVoando) malhaBombomVoando.setMatrixAt(i, _dummy.matrix);
  }
  if (malhaBombomVoando) malhaBombomVoando.instanceMatrix.needsUpdate = true;

  // Restaura caixas
  for (let i = 0; i < caixas.length; i++) {
    const c = caixas[i];
    c.quebrada = false;
    c.quebradaPeloJogador = false;
    c.ativada = false;
    c.timerMola = 0;
    c.grupo.visible = true;
    c.grupo.scale.set(1, 1, 1);
  }

  // Restaura toras
  for (let i = 0; i < toras.length; i++) {
    toras[i].quebrada = false;
    toras[i].grupo.visible = true;
  }

  // Restaura velociraptors
  for (let i = 0; i < dinos.length; i++) {
    const d = dinos[i];
    d.ativo = true;
    d.voando = false;
    d.tempoVoo = 0;
    d.x = d.xBase;
    d.y = d.yBase;
    d.z = d.zBase;
    d.dir = Math.cos(d.faseInicial) >= 0 ? 1 : -1;
    d.grupo.visible = true;
    d.grupo.position.set(d.x, d.y, d.z);
    d.grupo.rotation.set(0, d.dir > 0 ? Math.PI * 0.5 : -Math.PI * 0.5, 0);
  }

  // Restaura perseguicao
  perseguicaoAtiva = false;
  perseguicaoConcluida = false;
  if (triceratops) {
    triceratops.ativo = false;
    triceratops.caindoNoLago = false;
    triceratops.boiando = false;
    triceratops.grupo.visible = false;
  }
  for (const c of coracoesTri) c.sprite.visible = false;
  if (particulas) particulas.limpar();

  // Jogador e HUD
  jogador.vidas = 5;
  jogador.escudo = false;
  checkpointAtual = { s: 0, x: 0 };

  estado = 'jogando';
  hud.jogo();
  hud.bombons(0);
  hud.caixas(0, caixasTotal);
  hud.vidas(jogador.vidas);
  hud.escudo(false);
  hud.pausa(false, { continuar: retomarJogo, reiniciar: () => reiniciarFase(0) });

  teletransportarPara(sDestino);
  som.musica(perseguicaoAtiva ? 'perseguicao' : 'parque');
}

function teletransportarPara(sAlvo) {
  const s = limitar(Number(sAlvo) || 0, S_MIN_MUNDO, S_MAX_MUNDO);
  let x = cx(s);
  let y = 0;

  const seg = segEm(s);
  if (seg) {
    y = gy(s);
  } else {
    // Se caiu em cima de um vao com plataforma, coloca em cima da plataforma mais proxima
    let platMaisPerto = null;
    let distMin = Infinity;
    for (const p of plataformas) {
      const d = Math.abs(p.s - s);
      if (d < distMin) {
        distMin = d;
        platMaisPerto = p;
      }
    }
    if (platMaisPerto && distMin < 3.5) {
      x = platMaisPerto.x;
      y = platMaisPerto.y;
    }
  }

  // Ajusta checkpoint mais proximo anterior ou igual a s
  let cpS = 0;
  for (const cp of CHECKPOINTS_S) {
    if (cp <= s) cpS = cp;
  }
  checkpointAtual = { s: cpS, x: cx(cpS) };

  // Ajusta estado da perseguicao conforme s
  if (s < S_GATILHO_PERSEGUICAO) {
    perseguicaoAtiva = false;
    perseguicaoConcluida = false;
    if (triceratops) {
      triceratops.ativo = false;
      triceratops.caindoNoLago = false;
      triceratops.boiando = false;
      triceratops.grupo.visible = false;
    }
    for (const c of coracoesTri) c.sprite.visible = false;
  } else if (s < PERSEGUICAO.b) {
    perseguicaoConcluida = false;
    perseguicaoAtiva = false;
    jogador.resetarEm(s, x, y);
    iniciarPerseguicao();
    camPersT = 1;
    atualizarCamera(0, true);
    mundo.atualizar(0, tempoTotal, jogador.s);
    return;
  } else {
    perseguicaoAtiva = false;
    perseguicaoConcluida = true;
    if (triceratops) {
      triceratops.ativo = false;
      triceratops.caindoNoLago = false;
      triceratops.boiando = true;
      triceratops.s = 332.2;
      triceratops.x = cx(332.2);
      triceratops.y = Y_CHOCOLATE - 0.55;
      triceratops.grupo.visible = true;
    }
  }

  emTransicaoRespawn = false;
  jogador.resetarEm(s, x, y);
  camPersT = perseguicaoAtiva ? 1 : 0;
  camYSuave = y;
  atualizarCamera(0, true);
  mundo.atualizar(0, tempoTotal, jogador.s);
}

// ============================================================================
// Pausa, som e eventos de janela/entrada
// ============================================================================
function desbloquearSomSePreciso() {
  if (somDesbloqueado) return;
  somDesbloqueado = true;
  som.iniciar();
  som.mudo(mudoAtivo);
  if (estado === 'jogando') {
    som.musica(perseguicaoAtiva ? 'perseguicao' : 'parque');
  } else if (estado === 'vitoria') {
    som.musica('vitoria');
  }
}

function retomarJogo() {
  if (estado !== 'pausado') return;
  estado = 'jogando';
  hud.pausa(false, { continuar: retomarJogo, reiniciar: () => reiniciarFase(0) });
  ultimoQuadro = performance.now();
}

function pausarJogo() {
  if (estado !== 'jogando') return;
  estado = 'pausado';
  teclas.clear();
  hud.pausa(true, { continuar: retomarJogo, reiniciar: () => reiniciarFase(0) });
}

function alternarPausa() {
  if (estado === 'jogando') pausarJogo();
  else if (estado === 'pausado') retomarJogo();
}

function alternarMudo() {
  desbloquearSomSePreciso();
  mudoAtivo = !mudoAtivo;
  som.mudo(mudoAtivo);
  hud.aviso(mudoAtivo ? 'Som desligado' : 'Som ligado', 1.4);
}

window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    if (estado === 'jogando' || estado === 'pausado') e.preventDefault();
  }
  desbloquearSomSePreciso();

  if (!e.repeat) {
    if (e.code === 'KeyP' || e.code === 'Escape') {
      alternarPausa();
      return;
    }
    if (e.code === 'KeyM') {
      alternarMudo();
      return;
    }
    if (e.code === 'Space') puloLatch = true;
    if (e.code === 'KeyX' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') giroLatch = true;
  }
  teclas.add(e.code);
});

window.addEventListener('keyup', (e) => {
  teclas.delete(e.code);
});

// Botao esquerdo do mouse no canvas = giro
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch') return;
  desbloquearSomSePreciso();
  if (e.button === 0 && estado === 'jogando') {
    giroLatch = true;
  }
});

// Pausa automaticamente ao perder foco ou esconder a aba
window.addEventListener('blur', () => {
  teclas.clear();
  if (estado === 'jogando') pausarJogo();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    teclas.clear();
    if (estado === 'jogando') pausarJogo();
  }
});

// Redimensionamento responsivo
window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = Math.max(1, window.innerHeight);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(escalaTela);
  renderer.setSize(w, h);
});

// ============================================================================
// Laco principal de animacao (passo fixo 1/120 acumulado)
// ============================================================================
function animar(agora) {
  requestAnimationFrame(animar);
  if (!ultimoQuadro) ultimoQuadro = agora;
  const dtBruto = (agora - ultimoQuadro) / 1000;
  ultimoQuadro = agora;

  // Limita dt para evitar saltos de fisica apos travadas
  const dt = limitar(dtBruto, 0, 0.05);
  acumulador += dt;

  let passos = 0;
  while (acumulador >= DT_FIXO && passos < 8) {
    passoFisico(DT_FIXO);
    acumulador -= DT_FIXO;
    passos++;
  }

  // Sombra atualizada em quadros alternados: metade do custo, sem diferenca visivel
  contaQuadros++;
  renderer.shadowMap.autoUpdate = false;
  if (contaQuadros % 2 === 0) renderer.shadowMap.needsUpdate = true;
  renderer.render(cena, camera);
  ajustarQualidade(dtBruto);
}

// Se o computador nao acompanha, baixa a resolucao aos poucos (nunca abaixo de 0.7)
let contaQuadros = 0;
let mediaDt = 1 / 60;
let quadrosLentos = 0;
let mediaAntes = 0; // media antes da ultima reducao, para saber se ela ajudou
let qualidadeTravada = false;
function ajustarQualidade(dt) {
  if (qualidadeTravada || dt > 0.2 || estado === 'carregando') return;
  mediaDt += (dt - mediaDt) * 0.05;
  quadrosLentos = mediaDt > 1 / 48 ? quadrosLentos + 1 : 0;
  if (quadrosLentos < 70) return;
  quadrosLentos = 0;
  if (mediaAntes && mediaDt > mediaAntes * 0.93) {
    // Baixar nao ajudou (tela limitada a 30 Hz, por exemplo): devolve a nitidez e para
    escalaTela = Math.min(1.25, escalaTela + 0.2);
    qualidadeTravada = true;
  } else if (escalaTela > 0.7) {
    mediaAntes = mediaDt;
    escalaTela = Math.max(0.7, escalaTela - 0.2);
  } else return;
  renderer.setPixelRatio(escalaTela);
}

// ============================================================================
// Exposicao para testes automatizados (window.__jogo)
// ============================================================================
window.__jogo = {
  get r() { return { renderer, cena, camera }; },
  get j() {
    return jogador;
  },
  get estado() {
    return estado;
  },
  set estado(novo) {
    estado = novo;
  },
  ir(s) {
    if (!jogador) return;
    if (estado === 'titulo') {
      estado = 'jogando';
      hud.jogo();
    }
    teletransportarPara(s);
  },
  passo(n = 1) {
    const qtd = Math.max(0, Math.floor(n));
    for (let i = 0; i < qtd; i++) {
      passoFisico(DT_FIXO);
    }
  },
  teclas,
  caixas,
  dinos,
  plataformas,
  get triceratops() {
    return triceratops;
  },
  bombons,
  reiniciar: (s = 0) => reiniciarFase(s),
};

// ============================================================================
// Inicializacao completa da fase
// ============================================================================
async function iniciar() {
  hud.carregando(0.05);

  const totalTarefas = 7;
  let concluidas = 0;
  const marcarProgresso = () => {
    concluidas++;
    hud.carregando(limitar(concluidas / totalTarefas, 0.08, 0.96));
  };

  const carregarMundoSeguro = async () => {
    try {
      const m = await criarMundo(cena, loader);
      return m && typeof m.atualizar === 'function' ? m : { atualizar() {} };
    } catch {
      return { atualizar() {} };
    } finally {
      marcarProgresso();
    }
  };

  const rastrear = (promessa) => promessa.finally(marcarProgresso);

  const [
    mundoCarregado,
    gltfValdir,
    gltfCoin,
    gltfCrate,
    gltfRaptor,
    gltfTri,
    texGnomoArq,
  ] = await Promise.all([
    carregarMundoSeguro(),
    rastrear(carregarGLTFSeguro('./modelos/valdirzinho.glb')),
    rastrear(carregarGLTFSeguro('./modelos/Coin.glb')),
    rastrear(carregarGLTFSeguro('./modelos/Crate.glb')),
    rastrear(carregarGLTFSeguro('./modelos/Velociraptor.glb')),
    rastrear(carregarGLTFSeguro('./modelos/Triceratops.glb')),
    rastrear(carregarTexturaSegura('./img/gnomo.png')),
  ]);

  mundo = mundoCarregado;

  const texSombra = criarTexturaSombra();
  const texGnomo = texGnomoArq || criarTexturaGnomoFallback();
  const texCoracao = criarTexturaCoracao();

  particulas = new SistemaParticulas(cena, 180);
  jogador = new Jogador(cena, gltfValdir, texGnomo, texSombra);

  construirInstanciasBombons(gltfCoin);
  construirCaixas(gltfCrate);
  construirPlataformas();
  construirBrigadeiros();
  construirToras();
  construirVelociraptors(gltfRaptor);
  construirTriceratops(gltfTri, texCoracao);
  construirMeta();

  // Totais reais da fase para HUD e tela de fim
  caixasTotal = caixas.filter((c) => c.tipo !== 'mola').length;
  const bombonsDasCaixas = caixas.reduce((acc, c) => acc + (c.bombons || 0), 0);
  bombonsTotal = bombons.length + bombonsDasCaixas;

  hud.carregando(1);
  hud.bombons(0);
  hud.caixas(0, caixasTotal);
  hud.vidas(jogador.vidas);
  hud.escudo(false);

  // Parametro ?s=NN inicia direto em s=NN, sem tela de titulo
  const params = new URLSearchParams(window.location.search);
  const sParam = params.has('s') ? parseFloat(params.get('s')) : NaN;

  if (Number.isFinite(sParam)) {
    estado = 'jogando';
    hud.jogo();
    teletransportarPara(sParam);
  } else {
    estado = 'titulo';
    jogador.resetarEm(0, cx(0), gy(0));
    atualizarCamera(0, true);
    mundo.atualizar(0, 0, 0);
    hud.titulo(() => {
      desbloquearSomSePreciso();
      som.clique();
      reiniciarFase(0);
    });
  }

  ultimoQuadro = performance.now();
  requestAnimationFrame(animar);
}

iniciar();
