// Sistema de líquidos e névoa baixa da Selva de Chocolate:
// rio de chocolate ao leite derretido, cascatas multicamadas e névoa entre paredões.
// Todos os ShaderMaterial escrevem cor LINEAR com neblina exp2 (sem tonemapping nem sRGB).

import * as THREE from 'three';
import { SEGS, RIO, Y_CHOCOLATE, cx } from './trajeto.js';
import { SOL_DIR, clima } from './zonas.js';

const MAT_IDENTIDADE = new THREE.Matrix4();

// Paletas de sabor criadas via THREE.Color (convertidas de sRGB para espaço linear automaticamente)
const SABORES = {
  leite: {
    escura: new THREE.Color('#3a2213'),
    media: new THREE.Color('#704627'),
    clara: new THREE.Color('#b98454'),
    trans: new THREE.Color('#c98a4e'),
    espuma: new THREE.Color('#f6e1c4'),
    nevoa: new THREE.Color('#d89c68'),
  },
  branco: {
    escura: new THREE.Color('#ad8d62'),
    media: new THREE.Color('#e2cba4'),
    clara: new THREE.Color('#f7ead2'),
    trans: new THREE.Color('#fff6e2'),
    espuma: new THREE.Color('#fffbf2'),
    nevoa: new THREE.Color('#f5e5c8'),
  },
  caramelo: {
    escura: new THREE.Color('#5f3413'),
    media: new THREE.Color('#a8642a'),
    clara: new THREE.Color('#dba052'),
    trans: new THREE.Color('#ffba42'),
    espuma: new THREE.Color('#ffebc2'),
    nevoa: new THREE.Color('#f0a850'),
  },
};

// Dados empacotados de SEGS para envio como uniform vec4(a, b, w, muro) ao shader do rio
const SEGS_VEC4 = SEGS.map((g) => new THREE.Vector4(g.a, g.b, g.w, g.muro ? 1.0 : 0.0));

// Geometrias unitárias compartilhadas entre todas as cascatas e névoas
let _geoGota = null;
let _geoQuad = null;

function obterGeoGota() {
  if (!_geoGota) {
    // Esfera leve (32 triângulos) esticada no eixo Y para formar gota fluida
    _geoGota = new THREE.SphereGeometry(0.11, 6, 5);
    _geoGota.scale(0.85, 1.35, 0.85);
  }
  return _geoGota;
}

function obterGeoQuad() {
  if (!_geoQuad) {
    _geoQuad = new THREE.PlaneGeometry(1, 1, 1, 1);
  }
  return _geoQuad;
}

// Gerador determinístico Mulberry32 (garante mesma composição a cada execução)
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
  const c = x < 0 ? 0 : x > 1 ? 1 : x;
  return c * c * (3 - 2 * c);
}

function faixaJS(s, a, b) {
  return liso((s - a) / (b - a));
}

function misturar(a, b, t) {
  return a + (b - a) * t;
}

// Meia largura da margem lateral do rio/cânion na posição s
function bordaMargemJS(s) {
  let wBase = misturar(5.0, 5.5, faixaJS(s, 148, 152));
  wBase = misturar(wBase, 5.0, faixaJS(s, 248, 251));
  wBase = misturar(wBase, 7.0, faixaJS(s, 330, 335));
  const fRio = faixaJS(s, RIO.a, RIO.a + 3.5) * (1 - faixaJS(s, RIO.b - 3.5, RIO.b));
  return misturar(wBase + 0.35, 16.2, fRio);
}

// Distância horizontal (em metros) do ponto (x, s) até a borda mais próxima
// de um segmento da trilha (ilhas e cabeceiras) ou das margens laterais do rio.
export function distanciaBorda(x, s) {
  let dMin = 1e6;
  for (let i = 0; i < SEGS.length; i++) {
    const g = SEGS[i];
    const ds = s < g.a ? g.a - s : s > g.b ? s - g.b : 0;
    if (ds >= dMin) continue;
    const sClamp = s < g.a ? g.a : s > g.b ? g.b : s;
    const dx = Math.max(0, Math.abs(x - cx(sClamp)) - (g.w + 0.32));
    const d = Math.hypot(dx, ds);
    if (d < dMin) dMin = d;
  }
  const dMargem = Math.max(0, bordaMargemJS(s) - Math.abs(x - cx(s)));
  return dMargem < dMin ? dMargem : dMin;
}

// ============================================================================
// Blocos GLSL reutilizáveis (ruído rápido, neblina exp2 linear, borda do rio)
// ============================================================================
const GLSL_RUIDO = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float ruido2D(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm2(vec2 p) {
  float v = 0.0;
  v += 0.62 * ruido2D(p);
  p = mat2(0.8, 0.6, -0.6, 0.8) * p * 2.07 + vec2(11.3, 5.7);
  v += 0.38 * ruido2D(p);
  return v;
}

float fbm3(vec2 p) {
  float v = 0.0;
  v += 0.54 * ruido2D(p);
  p = mat2(0.8, 0.6, -0.6, 0.8) * p * 2.05 + vec2(13.1, 7.3);
  v += 0.30 * ruido2D(p);
  p = mat2(0.8, 0.6, -0.6, 0.8) * p * 2.03 + vec2(4.7, 19.2);
  v += 0.16 * ruido2D(p);
  return v;
}
`;

const GLSL_NEBLINA = /* glsl */ `
float fatorNeblina(vec3 posMundo, float den) {
  float d = length(posMundo - cameraPosition);
  return clamp(1.0 - exp(-den * den * d * d), 0.0, 1.0);
}
`;

const GLSL_BORDA = /* glsl */ `
#define NUM_SEGS ${SEGS.length}
uniform vec4 uSegs[NUM_SEGS];

float faixaLiso(float s, float a, float b) {
  float x = clamp((s - a) / (b - a), 0.0, 1.0);
  return x * x * (3.0 - 2.0 * x);
}

float cxTrilha(float s) {
  float dentro = faixaLiso(s, 8.0, 40.0) * (1.0 - faixaLiso(s, 76.0, 90.0))
               + faixaLiso(s, 152.0, 175.0) * (1.0 - faixaLiso(s, 340.0, 360.0));
  return 3.2 * sin(s * 0.055) * dentro;
}

float bordaMargem(float s) {
  float wBase = mix(5.0, 5.5, faixaLiso(s, 148.0, 152.0));
  wBase = mix(wBase, 5.0, faixaLiso(s, 248.0, 251.0));
  wBase = mix(wBase, 7.0, faixaLiso(s, 330.0, 335.0));
  float fRio = faixaLiso(s, ${RIO.a.toFixed(1)}, ${(RIO.a + 3.5).toFixed(1)})
             * (1.0 - faixaLiso(s, ${(RIO.b - 3.5).toFixed(1)}, ${RIO.b.toFixed(1)}));
  return mix(wBase + 0.35, 16.2, fRio);
}

float distanciaBordaGLSL(float x, float s) {
  float dMin = 6.0;
  for (int i = 0; i < NUM_SEGS; i++) {
    vec4 g = uSegs[i];
    float ds = max(0.0, max(g.x - s, s - g.y));
    if (ds >= dMin) continue;
    float sClamp = clamp(s, g.x, g.y);
    float dx = max(0.0, abs(x - cxTrilha(sClamp)) - (g.z + 0.32));
    dMin = min(dMin, length(vec2(dx, ds)));
  }
  float dMargem = max(0.0, bordaMargem(s) - abs(x - cxTrilha(s)));
  return min(dMin, dMargem);
}
`;

// ============================================================================
// 1. RIO DE CHOCOLATE DERRETIDO
// ============================================================================
function criarGeometriaRio() {
  // Divisões não-uniformes em X (-60..60): alta densidade perto da trilha e do rio
  const colsX = [];
  const nx = 44;
  for (let i = 0; i <= nx; i++) {
    const u = (i / nx) * 2 - 1; // -1..1
    const sgn = u < 0 ? -1 : 1;
    const a = Math.abs(u);
    // Concentra ~65% dos vértices dentro de |x| <= 22 m
    const x = 60.0 * sgn * (0.28 * a + 0.72 * a * a);
    colsX.push(x);
  }

  // Divisões adaptativas em s (-30..410): mais densas no rio (80..156) e nos buracos
  const linhasS = [];
  let s = -30.0;
  while (s < 410.0 - 0.01) {
    linhasS.push(s);
    let passo = 2.6;
    if (s >= 80 && s <= 156) {
      passo = 0.9; // zona aberta do rio de chocolate
    } else if (
      (s >= 57 && s <= 66) ||
      (s >= 187 && s <= 196) ||
      (s >= 245 && s <= 254) ||
      (s >= 272 && s <= 281) ||
      (s >= 300 && s <= 309) ||
      (s >= 327 && s <= 338)
    ) {
      passo = 1.1; // buracos com chocolate visível
    } else if (s > 342) {
      passo = 3.4;
    }
    s = Math.min(410.0, s + passo);
  }
  linhasS.push(410.0);

  const nCols = colsX.length;
  const nLins = linhasS.length;
  const totalVerts = nCols * nLins;
  const pos = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  let pIdx = 0;
  let uIdx = 0;
  for (let iz = 0; iz < nLins; iz++) {
    const sv = linhasS[iz];
    const z = -sv;
    const v = (sv + 30.0) / 440.0;
    for (let ix = 0; ix < nCols; ix++) {
      const xv = colsX[ix];
      pos[pIdx++] = xv;
      pos[pIdx++] = 0.0;
      pos[pIdx++] = z;
      uvs[uIdx++] = (xv + 60.0) / 120.0;
      uvs[uIdx++] = v;
    }
  }

  const numQuads = (nCols - 1) * (nLins - 1);
  const idx = new Uint32Array(numQuads * 6);
  let k = 0;
  for (let iz = 0; iz < nLins - 1; iz++) {
    for (let ix = 0; ix < nCols - 1; ix++) {
      const a = iz * nCols + ix;
      const b = a + 1;
      const c = a + nCols;
      const d = c + 1;
      // Normal voltada para +Y (s cresce indo para -z)
      idx[k++] = a;
      idx[k++] = b;
      idx[k++] = d;
      idx[k++] = a;
      idx[k++] = d;
      idx[k++] = c;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

const VERT_RIO = /* glsl */ `
uniform float uTempo;
varying vec3 vWorldPos;
varying float vOnda;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  float x = wp.x;
  float z = wp.z;

  // Ondas lentas e viscosas de ganache derretido (baixa frequência, movimento pesado)
  float w1 = sin(x * 0.28 + z * 0.19 + uTempo * 0.72) * 0.075;
  float w2 = cos(x * 0.17 - z * 0.34 - uTempo * 0.58) * 0.060;
  float w3 = sin((x * 0.48 - z * 0.41) + uTempo * 0.95) * 0.032;
  float w4 = cos((x * 0.11 + z * 0.52) - uTempo * 0.44) * 0.040;
  float h = w1 + w2 + w3 + w4;

  wp.y += h;
  vWorldPos = wp.xyz;
  vOnda = h;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG_RIO = /* glsl */ `
uniform float uTempo;
uniform float uSJogador;
uniform vec3 uSolDir;
uniform vec3 uSolCor;
uniform float uSolForca;
uniform vec3 uAltoCor;
uniform vec3 uBaixoCor;
uniform vec3 uCimaCor;
uniform vec3 uChaoCor;
uniform float uAmbForca;
uniform vec3 uNebCor;
uniform float uNebDen;
uniform vec3 uCorEscura;
uniform vec3 uCorMedia;
uniform vec3 uCorCaramelo;
uniform vec3 uCorCreme;
uniform vec3 uCorSub;

varying vec3 vWorldPos;
varying float vOnda;

${GLSL_RUIDO}
${GLSL_NEBLINA}
${GLSL_BORDA}

// Campo de altura viscoso para normais suaves e redemoinhos cremosos
float alturaCreme(vec2 p, float t, out float redemoinho, out float fio) {
  // Correnteza suave acompanhando o vale (+z com leve deriva lateral)
  vec2 fluxo = p * 0.14 + vec2(-t * 0.045, t * 0.095);

  // Domain warping em duas camadas cria dobras e redemoinhos de chocolate espesso
  vec2 q = vec2(
    fbm2(fluxo + vec2(0.0, 0.0)),
    fbm2(fluxo + vec2(5.2, 1.3))
  );
  vec2 r = vec2(
    fbm2(fluxo + 2.35 * q + vec2(1.7, 9.2) + vec2(t * 0.035, -t * 0.028)),
    fbm2(fluxo + 2.35 * q + vec2(8.3, 2.8) + vec2(-t * 0.025, t * 0.042))
  );

  float d = fbm2(fluxo + 1.9 * r);
  redemoinho = d;

  // Fios claros de caramelo alongados pelas curvas do redemoinho
  float curva = sin((p.x * 0.42 + p.y * 0.24) + r.x * 6.4 - q.y * 3.8 + t * 0.22);
  float faixa1 = 1.0 - smoothstep(0.0, 0.24, abs(curva));
  float curva2 = cos((p.x * 0.27 - p.y * 0.46) + r.y * 5.8 + t * 0.16);
  float faixa2 = 1.0 - smoothstep(0.0, 0.18, abs(curva2));
  fio = clamp(faixa1 * 0.72 + faixa2 * 0.48, 0.0, 1.0) * smoothstep(0.32, 0.78, d);

  // Ondas grandes combinadas com dobras cremosas
  float macro = sin(p.x * 0.28 + p.y * 0.19 + t * 0.72) * 0.085
              + cos(p.x * 0.17 - p.y * 0.34 - t * 0.58) * 0.068
              + sin(p.x * 0.48 - p.y * 0.41 + t * 0.95) * 0.035;
  return macro + (d - 0.5) * 0.14 + (r.x - 0.5) * 0.045;
}

void main() {
  vec2 xz = vWorldPos.xz;
  float s = -xz.y;

  // Distância às bordas dos segmentos da trilha e das margens
  float dBorda = distanciaBordaGLSL(xz.x, s);

  // Altura, redemoinho e fios de caramelo + derivadas para normal bem lisa
  float rede = 0.0;
  float fio = 0.0;
  float dummyA = 0.0;
  float dummyB = 0.0;
  float h0 = alturaCreme(xz, uTempo, rede, fio);

  // Perturbação de ondinhas concêntricas junto das bordas
  float ondaBorda = sin(dBorda * 5.6 - uTempo * 2.6) * exp(-dBorda * 1.15) * 0.035;
  float eps = 0.12;
  float hx = alturaCreme(xz + vec2(eps, 0.0), uTempo, dummyA, dummyB);
  float hz = alturaCreme(xz + vec2(0.0, eps), uTempo, dummyA, dummyB);

  // Normal suave (escala moderada para manter aspecto espesso e brilhante de ganache)
  vec3 N = normalize(vec3((h0 - hx) / eps * 0.72, 1.0, (h0 - hz) / eps * 0.72));
  // Ondulação leve de menisco perto das bordas
  N = normalize(N + vec3(ondaBorda * 1.8, 0.0, ondaBorda * 1.8));

  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSolDir);
  vec3 H = normalize(L + V);

  float NdotV = max(dot(N, V), 0.001);
  float NdotL = dot(N, L);
  float diff = clamp(NdotL, 0.0, 1.0);
  // Wrap difuso aquecido para o chocolate nunca parecer escuro demais na sombra
  float wrap = clamp((NdotL + 0.45) / 1.45, 0.0, 1.0);

  // Albedo rico: chocolate ao leite profundo com redemoinhos e fios de caramelo
  vec3 albedo = mix(uCorEscura, uCorMedia, smoothstep(0.24, 0.76, rede));
  albedo = mix(albedo, uCorCaramelo, fio * 0.38);
  // Cristas mais altas levemente mais quentes
  albedo += uCorSub * (clamp(vOnda * 2.5 + 0.25, 0.0, 1.0) * 0.12);

  // Iluminação ambiente hemisférica + sol
  vec3 luzAmb = mix(uChaoCor, uCimaCor, N.y * 0.5 + 0.5) * uAmbForca * 0.42;
  vec3 luzSol = uSolCor * uSolForca;
  vec3 cor = albedo * (luzAmb + luzSol * wrap * 0.48);

  // Subsurface quente no contraluz (dá aparência apetitosa de calda densa)
  float contra = pow(clamp(dot(-V, L) * 0.5 + 0.5, 0.0, 1.0), 3.0);
  float crista = smoothstep(-0.04, 0.14, vOnda + (rede - 0.5) * 0.12);
  cor += uCorSub * luzSol * (0.008 + 0.06 * contra * crista);

  // Reflexo Fresnel do céu (cores clima.alto e clima.baixo)
  vec3 R = reflect(-V, N);
  float fresnel = 0.045 + 0.955 * pow(1.0 - NdotV, 4.4);
  float altRef = clamp(R.y * 1.6 + 0.08, 0.0, 1.0);
  vec3 corCeu = mix(uBaixoCor, uAltoCor, smoothstep(0.0, 0.85, altRef));
  cor = mix(cor, corCeu * 0.85, fresnel * 0.42);

  // Brilho especular quente de dupla camada (ganache acetinado + estrada de luz do sol)
  float NdotH = max(dot(N, H), 0.0);
  float specLargo = pow(NdotH, 34.0) * 0.24;
  float specFino = pow(NdotH, 210.0) * 1.15;
  // Realce da estrada de luz no contraluz sobre a superfície
  float estradaSol = pow(max(dot(R, L), 0.0), 36.0) * (0.28 + 0.72 * fresnel);
  vec3 tintSpec = mix(uSolCor, vec3(1.0, 0.88, 0.68), 0.35);
  cor += tintSpec * (specLargo * uSolForca * 0.2 + (specFino + estradaSol * 0.22) * uSolForca * 0.3);

  // Espuma cremosa e bolhas suaves junto às bordas dos segmentos e margens
  float rEsp = fbm2(xz * 1.15 + vec2(uTempo * 0.22, -uTempo * 0.32));
  float mascaraBorda = 1.0 - smoothstep(0.06, 1.15 + rEsp * 0.75, dBorda);
  // Linha de espuma mais firme colada na pedra
  float colar = 1.0 - smoothstep(0.0, 0.34 + rEsp * 0.22, dBorda);
  // Ondinhas de espuma que se soltam da borda
  float anelBorda = smoothstep(0.62, 0.95, sin(dBorda * 5.8 - uTempo * 2.5 + rEsp * 3.2))
                  * (1.0 - smoothstep(0.25, 2.35, dBorda)) * 0.52;

  // Bolhas suaves perto das bordas + ocasionais bolhas lentas no rio
  vec2 cel = floor(xz * 1.85);
  vec2 loc = fract(xz * 1.85) - 0.5;
  float seedB = hash21(cel);
  float cicloB = fract(uTempo * (0.28 + seedB * 0.24) + seedB * 6.2831);
  vec2 offB = vec2(hash21(cel + 7.1) - 0.5, hash21(cel + 19.4) - 0.5) * 0.42;
  float raioB = 0.06 + 0.16 * sin(cicloB * 3.14159);
  float distB = length(loc - offB);
  float anelBolha = smoothstep(raioB + 0.04, raioB, distB) * smoothstep(raioB * 0.35, raioB * 0.85, distB);
  float mioloBolha = (1.0 - smoothstep(0.0, raioB, distB)) * 0.35;
  float bolhaBorda = (anelBolha + mioloBolha) * step(0.55, seedB) * (1.0 - smoothstep(0.2, 2.5, dBorda));
  float bolhaRio = anelBolha * step(0.955, seedB) * smoothstep(2.0, 5.0, dBorda) * 0.3;

  // Evita custo perceptível de detalhe longe do jogador
  float pesoDetalhe = 1.0 - smoothstep(75.0, 125.0, abs(s - uSJogador));
  float espumaTotal = clamp(
    colar * 0.92 + mascaraBorda * rEsp * 0.72 + (anelBorda + bolhaBorda + bolhaRio) * pesoDetalhe,
    0.0,
    1.0
  );

  // Cor da espuma iluminada pelo sol e ambiente (em espaço linear)
  vec3 corEspuma = uCorCreme * (luzAmb * 1.15 + luzSol * (0.25 + 0.38 * diff));
  cor = mix(cor, corEspuma, espumaTotal * 0.86);

  // Neblina exp2 em espaço linear
  float fNeb = fatorNeblina(vWorldPos, uNebDen);
  cor = mix(cor, uNebCor, fNeb);

  gl_FragColor = vec4(cor, 1.0);
}
`;

export function criarRio() {
  const geo = criarGeometriaRio();
  const sLeite = SABORES.leite;

  const uniforms = {
    uTempo: { value: 0 },
    uSJogador: { value: 0 },
    uSegs: { value: SEGS_VEC4 },
    uSolDir: { value: SOL_DIR },
    uSolCor: { value: clima.sol },
    uSolForca: { value: clima.fs },
    uAltoCor: { value: clima.alto },
    uBaixoCor: { value: clima.baixo },
    uCimaCor: { value: clima.cima },
    uChaoCor: { value: clima.chao },
    uAmbForca: { value: clima.fa },
    uNebCor: { value: clima.neb },
    uNebDen: { value: clima.den },
    uCorEscura: { value: sLeite.escura },
    uCorMedia: { value: sLeite.media },
    uCorCaramelo: { value: sLeite.clara },
    uCorCreme: { value: sLeite.espuma },
    uCorSub: { value: sLeite.trans },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT_RIO,
    fragmentShader: FRAG_RIO,
    side: THREE.FrontSide,
    depthWrite: true,
    transparent: false,
    toneMapped: false,
  });

  const malha = new THREE.Mesh(geo, mat);
  malha.position.set(0, Y_CHOCOLATE, 0);
  malha.frustumCulled = false;

  function atualizar(t, sJogador) {
    uniforms.uTempo.value = Number.isFinite(t) ? t : 0;
    uniforms.uSJogador.value = Number.isFinite(sJogador) ? sJogador : 0;
    uniforms.uNebDen.value = clima.den;
    uniforms.uSolForca.value = clima.fs;
    uniforms.uAmbForca.value = clima.fa;
  }

  return { malha, atualizar };
}

// ============================================================================
// 2. CASCATA DE CHOCOLATE (ESTRELA VISUAL)
// ============================================================================

// Calcula trajetória curva (y, z) e tangente de uma lâmina que sai do lábio e cai para +z
function perfilQueda(v, altura, alcanceZ) {
  // v = 0..1 ao longo da queda (0 = topo no lábio, 1 = mergulhando abaixo da base)
  const yTopo = altura + 0.16;
  const yFim = -0.78;
  // Avança quase reto no topo sobre a pedra (0..0.15) e acelera em curva parabólica
  const curvaY = Math.pow(v, 1.72) * 0.86 + v * 0.14;
  const y = misturar(yTopo, yFim, curvaY);
  // Projeção horizontal desacelera naturalmente enquanto cai na vertical
  const z = -1.65 + (1.65 + alcanceZ) * Math.pow(v, 0.56);
  return { y, z };
}

// Constrói o lábio de pedra esculpido no topo de onde nasce a cascata
function criarLabioPedra(largura, altura, rng) {
  const nU = 18;
  const nV = 9;
  const pos = [];
  const cores = [];
  const idx = [];

  const corPedra = new THREE.Color('#5a4638');
  const corMolhada = new THREE.Color('#322218');
  const corMusgo = new THREE.Color('#4b6e32');
  const corTmp = new THREE.Color();

  const meiaLarg = largura * 0.5 + 1.25;
  const profTras = -2.6;
  const profFrente = 0.52;
  const fasePedra = rng() * 6.2831;

  // Superfície superior e lábio frontal arredondado da pedra (em forma de calha)
  for (let iv = 0; iv <= nV; iv++) {
    const v = iv / nV; // 0 = fundo no paredão, 0.65 = beira do lábio, 1.0 = parte de baixo
    let z;
    let yBase;
    if (v <= 0.65) {
      const f = v / 0.65;
      z = misturar(profTras, profFrente, f);
      yBase = altura - 0.18 - f * 0.16;
    } else {
      const f = (v - 0.65) / 0.35;
      const ang = f * Math.PI * 0.72;
      z = profFrente - Math.sin(ang) * 0.55 + Math.cos(ang) * 0.12;
      yBase = altura - 0.34 - Math.sin(ang) * 0.95 - f * 0.85;
    }

    for (let iu = 0; iu <= nU; iu++) {
      const u = iu / nU;
      const uS = u * 2 - 1; // -1..1
      const absU = Math.abs(uS);

      // Calha central afundada onde passa o chocolate, ombros altos de rocha nas laterais
      const bordaOmbro = liso((absU - 0.66) / 0.34);
      const alturaOmbro = bordaOmbro * (1.05 + 0.35 * Math.sin(u * 11.0 + v * 5.0 + fasePedra));

      // Ruído determinístico suave para aspecto de rocha natural
      const ruido =
        Math.sin(u * 17.3 + v * 9.7 + fasePedra) * 0.16 +
        Math.cos(u * 29.1 - v * 14.2 - fasePedra * 0.7) * 0.09;

      const x = uS * meiaLarg * (1.0 + 0.05 * Math.sin(v * 6.0 + uS * 4.0));
      const y = yBase + alturaOmbro + ruido * (0.4 + 0.6 * bordaOmbro);
      const zFinal = z + Math.cos(uS * Math.PI * 0.5) * 0.32 + ruido * 0.22;

      pos.push(x, y, zFinal);

      // Pedra escura molhada no canal do chocolate, musgo nos ombros de cima
      const fMusgo = bordaOmbro * (1.0 - liso((v - 0.55) / 0.3));
      const fMolhado = (1.0 - bordaOmbro) * 0.85;
      corTmp.copy(corPedra).lerp(corMolhada, fMolhado).lerp(corMusgo, fMusgo * 0.65);
      cores.push(corTmp.r, corTmp.g, corTmp.b);
    }
  }

  const cols = nU + 1;
  for (let iv = 0; iv < nV; iv++) {
    for (let iu = 0; iu < nU; iu++) {
      const a = iv * cols + iu;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      idx.push(a, c, d, a, d, b);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cores, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });

  const malha = new THREE.Mesh(geo, mat);
  malha.receiveShadow = true;
  return malha;
}

// Constrói uma lâmina curva com espessura (seção em U/arco) e bordas irregulares
function adicionarLamina(dest, {
  largura,
  altura,
  alcanceZ,
  deslocZ,
  espessura,
  laminaId,
  nU,
  nV,
  comVolumeLateral,
  semente,
}) {
  const baseVert = dest.pos.length / 3;
  const cols = nU + 1;

  for (let iv = 0; iv <= nV; iv++) {
    const v = iv / nV;
    const p = perfilQueda(v, altura, alcanceZ);

    // A largura se abre levemente ao cair e tem ondulações orgânicas assimétricas
    const expansao = 1.0 + 0.09 * Math.pow(v, 1.3);
    const irregEsq = 0.05 * Math.sin(v * 9.5 + semente * 1.7) + 0.03 * Math.cos(v * 17.0 + semente);
    const irregDir = 0.05 * Math.cos(v * 8.8 + semente * 2.3) + 0.03 * Math.sin(v * 15.5 - semente);

    for (let iu = 0; iu <= nU; iu++) {
      const u = iu / nU; // 0..1
      const uS = u * 2 - 1; // -1..1
      const absU = Math.abs(uS);

      // Perfil de espessura: frente abaulada em cordões e laterais dobradas para trás (volume real)
      let xNorm = uS;
      let zVolume = 0;

      if (comVolumeLateral) {
        // Nas extremidades (|uS| > 0.84) a malha dobra para trás dando espessura real à lâmina
        if (absU > 0.84) {
          const fDobra = (absU - 0.84) / 0.16; // 0..1
          const ang = fDobra * Math.PI * 0.55;
          xNorm = Math.sign(uS) * (0.84 + 0.16 * Math.sin(Math.PI * 0.5 - ang * 0.65));
          zVolume = -espessura * (1.0 - Math.cos(ang));
        } else {
          // Abaulado suave no centro
          zVolume = espessura * 0.25 * Math.cos((absU / 0.84) * Math.PI * 0.5);
        }
      } else {
        // Véu frontal curvado suavemente
        zVolume = espessura * 0.22 * (1.0 - absU * absU);
      }

      // Cordões estáticos de relevo no mesh (além dos animados no shader)
      const cordao =
        Math.sin(u * Math.PI * 7.0 + semente * 3.1) * 0.12 +
        Math.cos(u * Math.PI * 13.0 - semente * 1.9) * 0.06;
      const pesoCordao = Math.sin(v * Math.PI) * (1.0 - absU * 0.7);

      const meiaL = largura * 0.5 * expansao;
      const deslocBorda = uS < 0 ? irregEsq * largura : irregDir * largura;
      const x = xNorm * meiaL + deslocBorda * Math.pow(absU, 1.5);
      const y = p.y;
      const z = p.z + deslocZ + zVolume + cordao * pesoCordao * (0.55 + largura * 0.04);

      dest.pos.push(x, y, z);
      dest.uv.push(u, v);
      dest.lamina.push(laminaId);
    }
  }

  for (let iv = 0; iv < nV; iv++) {
    for (let iu = 0; iu < nU; iu++) {
      const a = baseVert + iv * cols + iu;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      // Normal apontando para +z/+y (frente da cascata)
      dest.idx.push(a, c, d, a, d, b);
    }
  }
}

function finalizarGeoCascata(dados) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(dados.pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(dados.uv, 2));
  geo.setAttribute('aLamina', new THREE.Float32BufferAttribute(dados.lamina, 1));
  geo.setIndex(dados.idx);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

const VERT_CASCATA = /* glsl */ `
attribute float aLamina;

uniform float uTempo;
uniform float uAltura;
uniform float uLargura;

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vNormalMundo;
varying vec3 vTangU;
varying float vLamina;
varying float vRelevo;

void main() {
  vUv = uv;
  vLamina = aLamina;

  // Velocidade cresce ao longo da queda (aceleração gravitacional visual)
  float velBase = 1.6 + aLamina * 0.42;
  float faseQueda = pow(uv.y, 0.78) * (uAltura * 0.48) - uTempo * velBase;

  // Ondas de vazão e cordões grossos pulsando pela cascata
  float cordao = sin(uv.x * 22.0 + sin(faseQueda * 0.8) * 1.4 + aLamina * 2.1) * 0.085
               + cos(uv.x * 38.0 - faseQueda * 1.15) * 0.045;
  float pulso = sin(faseQueda * 2.3 + uv.x * 5.0) * 0.095
              + cos(faseQueda * 3.7 - uv.x * 9.0) * 0.05;

  float mascaraQueda = smoothstep(0.02, 0.22, uv.y) * (1.0 - 0.35 * smoothstep(0.85, 1.0, uv.y));
  float desloc = (cordao + pulso) * mascaraQueda * (0.65 + min(1.0, uLargura * 0.08));

  vec3 posLocal = position + normal * desloc;
  vRelevo = cordao + pulso;

  vec4 wp = modelMatrix * vec4(posLocal, 1.0);
  vWorldPos = wp.xyz;
  mat3 rotM = mat3(modelMatrix);
  vNormalMundo = normalize(rotM * normal);
  vTangU = normalize(rotM * vec3(1.0, 0.0, 0.0));

  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG_CASCATA = /* glsl */ `
uniform float uTempo;
uniform float uAltura;
uniform float uLargura;
uniform float uEhVeu;
uniform vec3 uSolDir;
uniform vec3 uSolCor;
uniform float uSolForca;
uniform vec3 uAltoCor;
uniform vec3 uBaixoCor;
uniform vec3 uCimaCor;
uniform vec3 uChaoCor;
uniform float uAmbForca;
uniform vec3 uNebCor;
uniform float uNebDen;
uniform vec3 uCorEscura;
uniform vec3 uCorMedia;
uniform vec3 uCorClara;
uniform vec3 uCorTrans;
uniform vec3 uCorEspuma;

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vNormalMundo;
varying vec3 vTangU;
varying float vLamina;
varying float vRelevo;

${GLSL_RUIDO}
${GLSL_NEBLINA}

void main() {
  float u = vUv.x;
  float v = vUv.y;
  float bordaDist = min(u, 1.0 - u);

  // Coordenada vertical esticada com aceleração: topo mais denso, queda alonga os cordões
  float vel = (1.85 + vLamina * 0.45) * (0.78 + 0.025 * uAltura);
  float vAcel = pow(max(v, 0.0001), 0.72) * (uAltura * 0.34);
  float escU = max(4.0, uLargura * 1.35);

  // Cordões grossos de chocolate esticados na vertical
  vec2 pCordao = vec2(u * escU, vAcel * 0.42 - uTempo * vel * 0.8);
  float warp = (fbm2(vec2(u * escU * 0.55, vAcel * 0.35 - uTempo * vel * 0.65)) - 0.5) * 0.85;
  float nCordao = fbm3(pCordao + vec2(warp, 0.0));

  // Camada secundária mais rápida para filetes brilhantes e sulcos profundos
  vec2 pFio = vec2(u * escU * 1.9 + warp * 1.4, vAcel * 0.95 - uTempo * vel * 1.38);
  float nFio = fbm2(pFio);

  // Recorte orgânico nas bordas irregulares (e frestas naturais no véu frontal)
  float recorteBorda = smoothstep(0.0, 0.11 + nCordao * 0.08, bordaDist);
  if (uEhVeu < 0.5) {
    // Lâminas estruturais opacas: borda irregular com discard limpo (escreve no depth buffer)
    float limiar = vLamina > 1.5 ? 0.38 : 0.24;
    if (recorteBorda < limiar) discard;
  }

  // Normal perturbada pelos cordões verticais (sulcos laterais pegam sombra e especular)
  vec3 N = normalize(vNormalMundo);
  if (!gl_FrontFacing) N = -N;

  float dU = (fbm2(pCordao + vec2(0.09, 0.0)) - fbm2(pCordao - vec2(0.09, 0.0)));
  float dV = (fbm2(pCordao + vec2(0.0, 0.14)) - fbm2(pCordao - vec2(0.0, 0.14)));
  vec3 tangH = normalize(vTangU - N * dot(vTangU, N));
  vec3 tangV = normalize(cross(N, tangH));
  N = normalize(N + tangH * (dU * 4.2) + tangV * (dV * 1.1));

  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSolDir);
  vec3 H = normalize(L + V);

  float NdotV = max(dot(N, V), 0.001);
  float NdotL = dot(N, L);
  float diff = clamp(NdotL, 0.0, 1.0);
  float wrap = clamp((NdotL + 0.42) / 1.42, 0.0, 1.0);

  // Sulcos com sombra entre os cordões grossos
  float sulco = smoothstep(0.24, 0.78, nCordao * 0.72 + nFio * 0.28 + vRelevo * 1.4);
  // Lâmina traseira (vLamina == 2) um pouco mais escura para criar profundidade real
  float escureceFundo = vLamina > 1.5 ? 0.72 : 1.0;

  vec3 albedo = mix(uCorEscura * 0.55, uCorMedia, sulco) * escureceFundo;
  // Filetes claros de calda/caramelo correndo pelos topos dos cordões
  float filete = smoothstep(0.62, 0.88, nFio * 0.65 + nCordao * 0.35);
  albedo = mix(albedo, uCorClara, filete * 0.58);

  // Iluminação difusa + ambiente hemisférico
  vec3 luzAmb = mix(uChaoCor, uCimaCor, N.y * 0.5 + 0.5) * uAmbForca * 0.46;
  // sol neutralizado: no entardecer forte a calda virava lava
  vec3 luzSol = mix(uSolCor, vec3(dot(uSolCor, vec3(0.33))), 0.62) * uSolForca;
  vec3 cor = albedo * (luzAmb + luzSol * wrap * 0.52);

  // Translucidez clara nas bordas finas e nas cristas do véu frontal (contraluz quente)
  float bordaFina = (1.0 - smoothstep(0.04, 0.26, bordaDist)) + uEhVeu * 0.32;
  float fresnel = 0.05 + 0.95 * pow(1.0 - NdotV, 3.6);
  float contra = pow(clamp(dot(-V, L) * 0.5 + 0.5, 0.0, 1.0), 2.2);
  float trans = clamp(bordaFina * (0.45 + 0.55 * contra) + fresnel * 0.28 * sulco, 0.0, 1.2);
  cor += uCorTrans * luzSol * trans * 0.07;

  // Reflexo Fresnel do céu sobre o chocolate brilhante
  vec3 R = reflect(-V, N);
  vec3 corCeu = mix(uBaixoCor, uAltoCor, smoothstep(-0.1, 0.8, R.y));
  cor = mix(cor, corCeu * 0.9, fresnel * 0.24);

  // Brilho especular duplo (acetinado + brilho molhado nos cordões)
  float NdotH = max(dot(N, H), 0.0);
  float specLargo = pow(NdotH, 28.0) * 0.22;
  float specFino = pow(NdotH, 140.0) * 0.92 * (0.55 + 0.45 * sulco);
  cor += mix(uSolCor, vec3(1.0, 0.9, 0.75), 0.3) * luzSol * (specLargo + specFino) * 0.36;

  // Espuma cremosa no topo (dobra na pedra) e turbulenta no pé (impacto no rio)
  float rEsp = fbm2(vec2(u * escU * 1.7, vAcel * 1.15 - uTempo * vel * 1.55));
  float espumaTopo = (1.0 - smoothstep(0.04, 0.20 + rEsp * 0.08, v)) * smoothstep(0.30, 0.72, rEsp + 0.18);
  float espumaPe = smoothstep(0.86 - rEsp * 0.16, 1.0, v) * smoothstep(0.18, 0.72, rEsp + 0.25);
  float espumaCrista = smoothstep(0.76, 0.96, nFio * nCordao + 0.22) * smoothstep(0.15, 0.7, v) * 0.45;
  float espuma = clamp(espumaTopo * 0.78 + espumaPe * 0.95 + espumaCrista, 0.0, 1.0);

  vec3 corEspuma = uCorEspuma * (luzAmb * 1.1 + luzSol * (0.26 + 0.40 * diff));
  cor = mix(cor, corEspuma, espuma * 0.9);

  // Neblina exp2 em espaço linear
  float fNeb = fatorNeblina(vWorldPos, uNebDen);
  cor = mix(cor, uNebCor, fNeb);

  if (uEhVeu > 0.5) {
    // Véu frontal: fios semitransparentes com bordas suaves e reforço na espuma
    float alphaVeu = recorteBorda * clamp(smoothstep(0.34, 0.78, nFio * 0.65 + nCordao * 0.45) * 0.72 + espuma * 0.55, 0.0, 0.88);
    if (alphaVeu < 0.02) discard;
    gl_FragColor = vec4(cor, alphaVeu);
  } else {
    gl_FragColor = vec4(cor, 1.0);
  }
}
`;

// Anéis de onda e espuma fervilhante no pé da cascata
const VERT_ANEIS = /* glsl */ `
uniform float uTempo;
uniform float uPesoOnda;

varying vec2 vUv;
varying vec3 vWorldPos;

void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  // Acompanha exatamente a onda do rio para nunca afundar abaixo da superfície
  float x = wp.x;
  float z = wp.z;
  float hRio = sin(x * 0.28 + z * 0.19 + uTempo * 0.72) * 0.075
             + cos(x * 0.17 - z * 0.34 - uTempo * 0.58) * 0.060
             + sin((x * 0.48 - z * 0.41) + uTempo * 0.95) * 0.032
             + cos((x * 0.11 + z * 0.52) - uTempo * 0.44) * 0.040;
  wp.y += hRio * uPesoOnda;
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG_ANEIS = /* glsl */ `
uniform float uTempo;
uniform vec3 uSolDir;
uniform vec3 uSolCor;
uniform float uSolForca;
uniform vec3 uCimaCor;
uniform vec3 uChaoCor;
uniform float uAmbForca;
uniform vec3 uNebCor;
uniform float uNebDen;
uniform vec3 uCorEspuma;
uniform vec3 uCorClara;

varying vec2 vUv;
varying vec3 vWorldPos;

${GLSL_RUIDO}
${GLSL_NEBLINA}

void main() {
  // Coordenadas centradas (-1..1), elipse alongada na largura da cascata
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;

  // Distorção orgânica dos anéis por ruído animado
  float ang = atan(p.y, p.x);
  float n1 = fbm2(vec2(cos(ang) * 2.2 + 3.0, sin(ang) * 2.2 + r * 3.5 - uTempo * 0.95));
  float rDist = r + (n1 - 0.5) * 0.16;

  // Ondas concêntricas se expandindo a partir do impacto
  float onda1 = fract(rDist * 2.6 - uTempo * 0.62);
  float anel1 = smoothstep(0.0, 0.14, onda1) * (1.0 - smoothstep(0.14, 0.42, onda1));

  float onda2 = fract(rDist * 4.2 - uTempo * 0.92 + 0.4);
  float anel2 = smoothstep(0.0, 0.12, onda2) * (1.0 - smoothstep(0.12, 0.34, onda2)) * 0.65;

  // Núcleo espumoso contínuo bem no ponto de queda
  float nucleo = (1.0 - smoothstep(0.12, 0.52 + (n1 - 0.5) * 0.18, r)) * (0.72 + 0.28 * n1);

  float mascaraExt = 1.0 - smoothstep(0.55, 0.98, r);
  float alpha = clamp((nucleo + (anel1 + anel2) * (0.55 + 0.45 * n1)) * mascaraExt, 0.0, 0.92);
  if (alpha < 0.015) discard;

  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSolDir);
  vec3 H = normalize(L + V);
  float brilhoAnel = pow(max(H.y, 0.0), 24.0) * (anel1 * 0.45 + nucleo * 0.2);

  vec3 luzAmb = mix(uChaoCor, uCimaCor, 0.65) * uAmbForca * 0.52;
  vec3 luzSol = uSolCor * uSolForca * (0.34 + brilhoAnel * 0.35);
  vec3 baseCor = mix(uCorClara, uCorEspuma, clamp(nucleo * 0.7 + anel1 * 0.6, 0.0, 1.0));
  vec3 cor = baseCor * (luzAmb + luzSol);

  float fNeb = fatorNeblina(vWorldPos, uNebDen);
  cor = mix(cor, uNebCor, fNeb);

  gl_FragColor = vec4(cor, alpha * (1.0 - fNeb * 0.6));
}
`;

// Respingos em gotas (InstancedMesh animado 100% no vertex shader)
const VERT_GOTAS = /* glsl */ `
attribute vec3 aOrigem;
attribute vec3 aVel;
attribute vec4 aParams; // x: fase, y: duracao, z: escala, w: tipoCor (0=choco, 1=espuma)

uniform float uTempo;

varying vec3 vWorldPos;
varying vec3 vNormalMundo;
varying float vTipoCor;
varying float vVida;

void main() {
  float dur = aParams.y;
  float ciclo = fract(uTempo / dur + aParams.x);
  float t = ciclo * dur;
  float grav = 14.5;

  // Posição e velocidade balísticas no espaço local da cascata
  vec3 centro = aOrigem + aVel * t - vec3(0.0, 0.5 * grav * t * t, 0.0);
  vec3 velInst = aVel - vec3(0.0, grav * t, 0.0);

  // Cresce rápido ao nascer e some ao cair no rio
  float pulso = sin(ciclo * 3.14159265);
  float esc = 0.42 * aParams.z * pow(max(pulso, 0.0), 0.55);

  // Alinha e estica a gota ao longo do vetor velocidade instantâneo
  float spd = length(velInst);
  vec3 eixoY = spd > 0.001 ? velInst / spd : vec3(0.0, 1.0, 0.0);
  vec3 refUp = abs(eixoY.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 eixoX = normalize(cross(refUp, eixoY));
  vec3 eixoZ = cross(eixoX, eixoY);

  float estica = 1.0 + min(1.3, spd * 0.14);
  vec3 pRot = (eixoX * position.x + eixoY * (position.y * estica) + eixoZ * position.z) * esc;
  vec3 nRot = normalize(eixoX * normal.x + eixoY * (normal.y / estica) + eixoZ * normal.z);

  vec4 wp = modelMatrix * vec4(centro + pRot, 1.0);
  vWorldPos = wp.xyz;
  vNormalMundo = normalize(mat3(modelMatrix) * nRot);
  vTipoCor = aParams.w;
  vVida = pulso;

  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG_GOTAS = /* glsl */ `
uniform vec3 uSolDir;
uniform vec3 uSolCor;
uniform float uSolForca;
uniform vec3 uCimaCor;
uniform vec3 uChaoCor;
uniform float uAmbForca;
uniform vec3 uNebCor;
uniform float uNebDen;
uniform vec3 uCorMedia;
uniform vec3 uCorEspuma;

varying vec3 vWorldPos;
varying vec3 vNormalMundo;
varying float vTipoCor;
varying float vVida;

${GLSL_NEBLINA}

void main() {
  if (vVida < 0.02) discard;

  vec3 N = normalize(vNormalMundo);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSolDir);
  vec3 H = normalize(L + V);

  float wrap = clamp((dot(N, L) + 0.45) / 1.45, 0.0, 1.0);
  float spec = pow(max(dot(N, H), 0.0), 64.0) * 0.85;

  vec3 base = mix(uCorMedia, uCorEspuma, vTipoCor);
  vec3 luzAmb = mix(uChaoCor, uCimaCor, N.y * 0.5 + 0.5) * uAmbForca * 0.5;
  vec3 luzSol = uSolCor * uSolForca;
  vec3 cor = base * (luzAmb + luzSol * wrap * 0.52) + uSolCor * luzSol * spec * 0.28;

  float fNeb = fatorNeblina(vWorldPos, uNebDen);
  cor = mix(cor, uNebCor, fNeb);

  gl_FragColor = vec4(cor, 1.0);
}
`;

// Névoa quente no pé da cascata (cartões macios, billboards animados no shader, aditivos fracos)
const VERT_NEVOA_CASCATA = /* glsl */ `
attribute vec3 aOrigem;
attribute vec4 aParams; // x: fase, y: duracao, z: tamBase, w: rotIni

uniform float uTempo;

varying vec2 vUv;
varying vec3 vWorldPos;
varying float vVida;
varying float vFase;

void main() {
  vUv = uv;
  float dur = aParams.y;
  float ciclo = fract(uTempo / dur + aParams.x);
  vVida = ciclo;
  vFase = aParams.x;

  // Sobe devagar, expande e balança suavemente no espaço local da cascata
  vec3 centroLocal = aOrigem + vec3(
    sin(uTempo * 0.55 + aParams.x * 6.2831) * 0.55 * ciclo,
    ciclo * (2.6 + aParams.z * 0.45),
    ciclo * 1.15
  );
  vec3 centroMundo = (modelMatrix * vec4(centroLocal, 1.0)).xyz;

  // Billboard voltado à câmera usando os eixos da câmera na viewMatrix
  vec3 camDir = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camCima = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);

  float ang = aParams.w + ciclo * 0.55;
  float c = cos(ang);
  float s = sin(ang);
  vec2 q = vec2(position.x * c - position.y * s, position.x * s + position.y * c);

  float tam = aParams.z * (0.65 + 0.95 * ciclo);
  vec3 posMundo = centroMundo + (camDir * q.x + camCima * q.y) * tam;
  vWorldPos = posMundo;

  gl_Position = projectionMatrix * viewMatrix * vec4(posMundo, 1.0);
}
`;

const FRAG_NEVOA_CASCATA = /* glsl */ `
uniform float uTempo;
uniform vec3 uBaixoCor;
uniform vec3 uCorNevoa;
uniform float uNebDen;

varying vec2 vUv;
varying vec3 vWorldPos;
varying float vVida;
varying float vFase;

${GLSL_RUIDO}
${GLSL_NEBLINA}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;

  // Cartão super macio com textura de vapor orgânica
  float n = fbm2(vUv * 2.6 + vec2(vFase * 7.3, -uTempo * 0.14));
  float gauss = exp(-r2 * 3.4) * (1.0 - smoothstep(0.62, 1.0, r2));
  float vidaF = smoothstep(0.0, 0.22, vVida) * (1.0 - smoothstep(0.45, 1.0, vVida));

  // Em blending aditivo, atenuamos pela neblina para sumir naturalmente ao longe
  float fNeb = fatorNeblina(vWorldPos, uNebDen);
  float intensidade = gauss * (0.65 + 0.35 * n) * vidaF * (1.0 - fNeb) * 0.075;
  if (intensidade < 0.002) discard;

  vec3 cor = mix(uCorNevoa, uBaixoCor, 0.38) * intensidade;
  gl_FragColor = vec4(cor, intensidade);
}
`;

export function criarCascata({
  x = 0,
  s = 0,
  yTopo = 10,
  yBase = Y_CHOCOLATE,
  largura = 6,
  rotY = 0,
  sabor = 'leite',
} = {}) {
  const pal = SABORES[sabor] || SABORES.leite;
  const altura = Math.max(1.5, yTopo - yBase);
  const larg = Math.max(1.5, largura);
  const alcanceZ = 1.55 + Math.min(2.4, altura * 0.14);

  const sementeBase = Math.abs(Math.round(x * 37 + s * 101 + larg * 17)) + 13;
  const rng = criarRng(sementeBase);

  const grupo = new THREE.Group();
  grupo.position.set(x, yBase, -s);
  grupo.rotation.y = rotY;

  // 1. Lábio de pedra esculpido no topo
  const labio = criarLabioPedra(larg, altura, rng);
  grupo.add(labio);

  // Uniforms compartilhados entre os shaders desta cascata
  const uniformsBase = {
    uTempo: { value: 0 },
    uAltura: { value: altura },
    uLargura: { value: larg },
    uEhVeu: { value: 0.0 },
    uSolDir: { value: SOL_DIR },
    uSolCor: { value: clima.sol },
    uSolForca: { value: clima.fs },
    uAltoCor: { value: clima.alto },
    uBaixoCor: { value: clima.baixo },
    uCimaCor: { value: clima.cima },
    uChaoCor: { value: clima.chao },
    uAmbForca: { value: clima.fa },
    uNebCor: { value: clima.neb },
    uNebDen: { value: clima.den },
    uCorEscura: { value: pal.escura },
    uCorMedia: { value: pal.media },
    uCorClara: { value: pal.clara },
    uCorTrans: { value: pal.trans },
    uCorEspuma: { value: pal.espuma },
  };

  // 2. Corpo principal da cascata: Lâmina 0 (núcleo espesso) + Lâmina 2 (cortina traseira)
  const dadosCorpo = { pos: [], uv: [], lamina: [], idx: [] };
  adicionarLamina(dadosCorpo, {
    largura: larg,
    altura,
    alcanceZ,
    deslocZ: 0.0,
    espessura: 0.42,
    laminaId: 0.0,
    nU: Math.min(28, Math.max(16, Math.round(larg * 2.2))),
    nV: Math.min(26, Math.max(16, Math.round(altura * 1.8))),
    comVolumeLateral: true,
    semente: sementeBase * 0.13,
  });
  adicionarLamina(dadosCorpo, {
    largura: larg * 1.06,
    altura,
    alcanceZ: alcanceZ * 0.88,
    deslocZ: -0.26,
    espessura: 0.25,
    laminaId: 2.0,
    nU: Math.min(20, Math.max(12, Math.round(larg * 1.5))),
    nV: Math.min(20, Math.max(12, Math.round(altura * 1.3))),
    comVolumeLateral: false,
    semente: sementeBase * 0.29 + 4.2,
  });

  const matCorpo = new THREE.ShaderMaterial({
    uniforms: uniformsBase,
    vertexShader: VERT_CASCATA,
    fragmentShader: FRAG_CASCATA,
    side: THREE.DoubleSide,
    depthWrite: true,
    transparent: false,
    toneMapped: false,
  });
  const meshCorpo = new THREE.Mesh(finalizarGeoCascata(dadosCorpo), matCorpo);
  grupo.add(meshCorpo);

  // 3. Lâmina 1: véu frontal lançado ligeiramente à frente com translucidez e fios rápidos
  const dadosVeu = { pos: [], uv: [], lamina: [], idx: [] };
  adicionarLamina(dadosVeu, {
    largura: larg * 0.92,
    altura,
    alcanceZ: alcanceZ * 1.08,
    deslocZ: 0.24,
    espessura: 0.18,
    laminaId: 1.0,
    nU: Math.min(22, Math.max(14, Math.round(larg * 1.7))),
    nV: Math.min(22, Math.max(14, Math.round(altura * 1.4))),
    comVolumeLateral: false,
    semente: sementeBase * 0.47 + 9.1,
  });

  const uniformsVeu = {
    ...uniformsBase,
    uEhVeu: { value: 1.0 },
  };
  const matVeu = new THREE.ShaderMaterial({
    uniforms: uniformsVeu,
    vertexShader: VERT_CASCATA,
    fragmentShader: FRAG_CASCATA,
    side: THREE.DoubleSide,
    depthWrite: false,
    transparent: true,
    toneMapped: false,
  });
  const meshVeu = new THREE.Mesh(finalizarGeoCascata(dadosVeu), matVeu);
  meshVeu.renderOrder = 1;
  grupo.add(meshVeu);

  // 4. Anéis de onda expansivos no pé da cascata (subdividido para acompanhar ondas do rio)
  const zImpacto = alcanceZ * 0.96;
  const geoAneis = new THREE.PlaneGeometry(larg * 1.75 + 2.6, Math.max(4.4, larg * 0.65 + 3.2), 10, 6);
  geoAneis.rotateX(-Math.PI * 0.5);

  const pesoOnda = Math.abs(yBase - Y_CHOCOLATE) < 0.6 ? 1.0 : 0.12;
  const uniformsAneis = {
    uTempo: uniformsBase.uTempo,
    uPesoOnda: { value: pesoOnda },
    uSolDir: { value: SOL_DIR },
    uSolCor: { value: clima.sol },
    uSolForca: uniformsBase.uSolForca,
    uCimaCor: { value: clima.cima },
    uChaoCor: { value: clima.chao },
    uAmbForca: uniformsBase.uAmbForca,
    uNebCor: { value: clima.neb },
    uNebDen: uniformsBase.uNebDen,
    uCorEspuma: { value: pal.espuma },
    uCorClara: { value: pal.clara },
  };
  const matAneis = new THREE.ShaderMaterial({
    uniforms: uniformsAneis,
    vertexShader: VERT_ANEIS,
    fragmentShader: FRAG_ANEIS,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const meshAneis = new THREE.Mesh(geoAneis, matAneis);
  meshAneis.position.set(0, 0.09, zImpacto + 0.25);
  meshAneis.renderOrder = 2;
  grupo.add(meshAneis);

  // 5. Respingos em gotas (InstancedMesh único animado no shader)
  const qtdGotas = Math.min(110, Math.max(48, Math.round(larg * 8.5)));
  const geoGotasInst = obterGeoGota().clone();
  const arrOrigG = new Float32Array(qtdGotas * 3);
  const arrVelG = new Float32Array(qtdGotas * 3);
  const arrParG = new Float32Array(qtdGotas * 4);

  for (let i = 0; i < qtdGotas; i++) {
    const gx = (rng() - 0.5) * (larg * 1.12);
    const gz = zImpacto + (rng() - 0.5) * 1.1;
    arrOrigG[i * 3] = gx;
    arrOrigG[i * 3 + 1] = 0.05;
    arrOrigG[i * 3 + 2] = gz;

    const angLat = (rng() - 0.5) * 1.6;
    const imp = 0.85 + Math.min(0.65, altura * 0.035);
    arrVelG[i * 3] = Math.sin(angLat) * (1.2 + rng() * 2.2) + (gx / (larg * 0.5)) * 0.7;
    arrVelG[i * 3 + 1] = (3.8 + rng() * 3.6) * imp;
    arrVelG[i * 3 + 2] = (1.1 + rng() * 2.6) * imp;

    arrParG[i * 4] = rng(); // fase
    arrParG[i * 4 + 1] = 0.58 + rng() * 0.52; // duração
    arrParG[i * 4 + 2] = 0.65 + rng() * 1.15; // escala
    arrParG[i * 4 + 3] = rng() < 0.48 ? 1.0 : 0.0; // espuma clara ou gota de chocolate
  }

  geoGotasInst.setAttribute('aOrigem', new THREE.InstancedBufferAttribute(arrOrigG, 3));
  geoGotasInst.setAttribute('aVel', new THREE.InstancedBufferAttribute(arrVelG, 3));
  geoGotasInst.setAttribute('aParams', new THREE.InstancedBufferAttribute(arrParG, 4));
  geoGotasInst.boundingSphere = new THREE.Sphere(
    new THREE.Vector3(0, 2.2, zImpacto + 1.2),
    Math.max(larg, 6) + 4.5
  );

  const uniformsGotas = {
    uTempo: uniformsBase.uTempo,
    uSolDir: { value: SOL_DIR },
    uSolCor: { value: clima.sol },
    uSolForca: uniformsBase.uSolForca,
    uCimaCor: { value: clima.cima },
    uChaoCor: { value: clima.chao },
    uAmbForca: uniformsBase.uAmbForca,
    uNebCor: { value: clima.neb },
    uNebDen: uniformsBase.uNebDen,
    uCorMedia: { value: pal.media },
    uCorEspuma: { value: pal.espuma },
  };
  const matGotas = new THREE.ShaderMaterial({
    uniforms: uniformsGotas,
    vertexShader: VERT_GOTAS,
    fragmentShader: FRAG_GOTAS,
    side: THREE.DoubleSide,
    depthWrite: true,
    transparent: false,
    toneMapped: false,
  });
  const meshGotas = new THREE.InstancedMesh(geoGotasInst, matGotas, qtdGotas);
  for (let i = 0; i < qtdGotas; i++) {
    meshGotas.setMatrixAt(i, MAT_IDENTIDADE);
  }
  meshGotas.instanceMatrix.needsUpdate = true;
  grupo.add(meshGotas);

  // 6. Névoa quente no pé em cartões macios (aditivos fracos, animados no shader)
  const qtdNevoa = Math.min(28, Math.max(14, Math.round(larg * 2.2)));
  const geoNevInst = obterGeoQuad().clone();
  const arrOrigN = new Float32Array(qtdNevoa * 3);
  const arrParN = new Float32Array(qtdNevoa * 4);

  for (let i = 0; i < qtdNevoa; i++) {
    arrOrigN[i * 3] = (rng() - 0.5) * (larg * 1.15);
    arrOrigN[i * 3 + 1] = 0.4 + rng() * 0.9;
    arrOrigN[i * 3 + 2] = zImpacto + 0.1 + rng() * 1.4;

    arrParN[i * 4] = rng(); // fase
    arrParN[i * 4 + 1] = 2.8 + rng() * 2.2; // duração
    arrParN[i * 4 + 2] = 2.4 + rng() * (1.8 + Math.min(2.0, larg * 0.14)); // tamanho
    arrParN[i * 4 + 3] = rng() * Math.PI * 2; // rotação inicial
  }

  geoNevInst.setAttribute('aOrigem', new THREE.InstancedBufferAttribute(arrOrigN, 3));
  geoNevInst.setAttribute('aParams', new THREE.InstancedBufferAttribute(arrParN, 4));
  geoNevInst.boundingSphere = new THREE.Sphere(
    new THREE.Vector3(0, 2.5, zImpacto + 1.0),
    Math.max(larg, 6) + 5.5
  );

  const uniformsNev = {
    uTempo: uniformsBase.uTempo,
    uBaixoCor: { value: clima.baixo },
    uCorNevoa: { value: pal.nevoa },
    uNebDen: uniformsBase.uNebDen,
  };
  const matNev = new THREE.ShaderMaterial({
    uniforms: uniformsNev,
    vertexShader: VERT_NEVOA_CASCATA,
    fragmentShader: FRAG_NEVOA_CASCATA,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const meshNevoa = new THREE.InstancedMesh(geoNevInst, matNev, qtdNevoa);
  for (let i = 0; i < qtdNevoa; i++) {
    meshNevoa.setMatrixAt(i, MAT_IDENTIDADE);
  }
  meshNevoa.instanceMatrix.needsUpdate = true;
  meshNevoa.renderOrder = 3;
  grupo.add(meshNevoa);

  function atualizar(t) {
    uniformsBase.uTempo.value = Number.isFinite(t) ? t : 0;
    uniformsBase.uNebDen.value = clima.den;
    uniformsBase.uSolForca.value = clima.fs;
    uniformsBase.uAmbForca.value = clima.fa;
  }

  return { grupo, atualizar };
}

// ============================================================================
// 3. NÉVOA BAIXA ENTRE OS PAREDÕES (InstancedMesh único)
// ============================================================================
const VERT_NEVOA_VALE = /* glsl */ `
attribute vec3 aBasePos;
attribute vec2 aEscala; // largura, altura
attribute vec4 aParams; // x: fase, y: velDeriva, z: opacidadeBase, w: ampDeriva

uniform float uTempo;

varying vec2 vUv;
varying vec3 vWorldPos;
varying float vOpac;
varying float vFase;

void main() {
  vUv = uv;
  vOpac = aParams.z;
  vFase = aParams.x;

  // Deriva horizontal lenta e respiração vertical sutil
  float derivaX = sin(uTempo * aParams.y + aParams.x * 6.2831) * aParams.w;
  float respY = cos(uTempo * aParams.y * 0.7 + aParams.x * 4.1) * 0.45;
  vec3 centro = (modelMatrix * vec4(aBasePos + vec3(derivaX, respY, 0.0), 1.0)).xyz;

  // Billboard cilíndrico (gira em Y para encarar a câmera sem inclinar no chão)
  vec3 paraCam = cameraPosition - centro;
  paraCam.y = 0.0;
  float lenXZ = length(paraCam);
  vec3 frente = lenXZ > 0.001 ? paraCam / lenXZ : vec3(0.0, 0.0, 1.0);
  vec3 direita = normalize(cross(vec3(0.0, 1.0, 0.0), frente));

  vec3 posMundo = centro
                + direita * (position.x * aEscala.x)
                + vec3(0.0, position.y * aEscala.y, 0.0);
  vWorldPos = posMundo;

  gl_Position = projectionMatrix * viewMatrix * vec4(posMundo, 1.0);
}
`;

const FRAG_NEVOA_VALE = /* glsl */ `
uniform float uTempo;
uniform vec3 uNebCor;
uniform vec3 uBaixoCor;
uniform float uNebDen;

varying vec2 vUv;
varying vec3 vWorldPos;
varying float vOpac;
varying float vFase;

${GLSL_RUIDO}
${GLSL_NEBLINA}

void main() {
  // Recorte elíptico ultra macio sem nenhuma borda reta
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;

  float mascaraX = 1.0 - smoothstep(0.15, 0.98, abs(p.x));
  float mascaraY = smoothstep(0.0, 0.36, vUv.y) * (1.0 - smoothstep(0.32, 1.0, vUv.y));
  float n = fbm2(vec2(vUv.x * 2.4 + uTempo * 0.025 + vFase * 5.0, vUv.y * 1.8 + vFase * 3.1));
  float nuvem = mascaraX * mascaraY * (0.58 + 0.42 * n);

  // Fade suave perto da câmera (nunca cobre o jogador nem a pista próxima) e longe no horizonte
  float distCam = length(vWorldPos - cameraPosition);
  float fadePerto = smoothstep(12.0, 28.0, distCam);
  float fadeLonge = 1.0 - smoothstep(88.0, 145.0, distCam);

  float alpha = nuvem * vOpac * fadePerto * fadeLonge;
  if (alpha < 0.003) discard;

  // Cor principal clima.neb com leve brilho quente na borda superior
  vec3 cor = mix(uNebCor, uBaixoCor, smoothstep(0.35, 0.95, vUv.y) * 0.24);
  float fNeb = fatorNeblina(vWorldPos, uNebDen);
  cor = mix(cor, uNebCor, fNeb * 0.5);

  gl_FragColor = vec4(cor, alpha);
}
`;

export function criarNevoa() {
  const rng = criarRng(772026);
  const qtd = 76;

  const geo = obterGeoQuad().clone();
  const arrPos = new Float32Array(qtd * 3);
  const arrEsc = new Float32Array(qtd * 2);
  const arrPar = new Float32Array(qtd * 4);

  for (let i = 0; i < qtd; i++) {
    // Distribuição ao longo de toda a fase (-12 a 392 m) entre os paredões
    const frac = (i + rng() * 0.85) / qtd;
    const s = -12 + frac * 404;
    const centroX = cx(s);

    const ehRio = s >= 82 && s <= 154;
    const ehFloresta = s >= 150 && s <= 218;
    const ehChegada = s >= 342;

    // Alterna entre lateral esquerda, direita e faixas baixas atravessando vales/rio
    const modo = i % 3;
    let offX;
    if (modo === 0) {
      offX = -(8.5 + rng() * 14.0);
    } else if (modo === 1) {
      offX = 8.5 + rng() * 14.0;
    } else {
      offX = (rng() - 0.5) * (ehRio ? 26.0 : 18.0);
    }

    const yBase = ehRio
      ? Y_CHOCOLATE + 1.9 + rng() * 2.4
      : Y_CHOCOLATE + 2.6 + rng() * 3.4;

    arrPos[i * 3] = centroX + offX;
    arrPos[i * 3 + 1] = yBase;
    arrPos[i * 3 + 2] = -s;

    // Cartões grandes e baixos (largos na horizontal, baixos na vertical)
    arrEsc[i * 2] = (ehRio ? 18.0 : 14.0) + rng() * 14.0;
    arrEsc[i * 2 + 1] = 4.6 + rng() * 4.4;

    const opac = ehChegada
      ? 0.06 + rng() * 0.05
      : ehFloresta
        ? 0.12 + rng() * 0.08
        : ehRio
          ? 0.11 + rng() * 0.07
          : 0.08 + rng() * 0.06;

    arrPar[i * 4] = rng(); // fase
    arrPar[i * 4 + 1] = 0.08 + rng() * 0.12; // velocidade da deriva
    arrPar[i * 4 + 2] = opac; // opacidade sutil
    arrPar[i * 4 + 3] = 1.6 + rng() * 2.8; // amplitude da deriva lateral
  }

  geo.setAttribute('aBasePos', new THREE.InstancedBufferAttribute(arrPos, 3));
  geo.setAttribute('aEscala', new THREE.InstancedBufferAttribute(arrEsc, 2));
  geo.setAttribute('aParams', new THREE.InstancedBufferAttribute(arrPar, 4));

  const uniforms = {
    uTempo: { value: 0 },
    uNebCor: { value: clima.neb },
    uBaixoCor: { value: clima.baixo },
    uNebDen: { value: clima.den },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT_NEVOA_VALE,
    fragmentShader: FRAG_NEVOA_VALE,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });

  const malha = new THREE.InstancedMesh(geo, mat, qtd);
  for (let i = 0; i < qtd; i++) {
    malha.setMatrixAt(i, MAT_IDENTIDADE);
  }
  malha.instanceMatrix.needsUpdate = true;
  malha.frustumCulled = false;
  malha.renderOrder = 4;

  function atualizar(t, s) {
    uniforms.uTempo.value = Number.isFinite(t) ? t : 0;
    uniforms.uNebDen.value = clima.den;
    // O parâmetro s fica aceito na assinatura; visibilidade é controlada suavemente no shader
    void s;
  }

  // Expõe tanto como InstancedMesh direto quanto via { malha, grupo, atualizar }
  malha.atualizar = atualizar;
  malha.malha = malha;
  malha.grupo = malha;
  return malha;
}
