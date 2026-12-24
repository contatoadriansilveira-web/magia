// Sistema de iluminacao, ceu, ambiente PMREM e pos-processamento proprio.
// Renderiza a cena em espaco linear (HalfFloat) e aplica bloom, god rays,
// tone mapping AgX, gradacao, efeitos de tela, dithering e sRGB no quadro final.

import * as THREE from 'three';
import { SOL_DIR, clima, atualizarClima } from './zonas.js';

const LARGURA_SOMBRA = 34;
const MEIA_SOMBRA = LARGURA_SOMBRA * 0.5;
const DISTANCIA_SOL = 48;
const DESLOCAMENTO_FRENTE_SOL = 6;

const DURACAO_DANO = 0.4;
const DURACAO_MAGIA = 0.55;

const PERFIS_QUALIDADE = {
  alta: { samples: 2, niveisBloom: 4, godRays: true, tamSombra: 2048, normalBias: 0.03 },
  media: { samples: 0, niveisBloom: 4, godRays: false, tamSombra: 2048, normalBias: 0.032 },
  baixa: { samples: 0, niveisBloom: 2, godRays: false, tamSombra: 1024, normalBias: 0.048 },
};

// ============================================================================
// Utilitarios matematicos simples (sem alocacao)
// ============================================================================
function limitar(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function suavizar(a, b, x) {
  const t = limitar((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

// Triangulo unico cobrindo a tela inteira em clip space (evita costura diagonal)
function criarGeometriaTelaCheia() {
  const geo = new THREE.BufferGeometry();
  const posicoes = new Float32Array([
    -1, -1, 0,
     3, -1, 0,
    -1,  3, 0,
  ]);
  geo.setAttribute('position', new THREE.BufferAttribute(posicoes, 3));
  return geo;
}

// ============================================================================
// Shaders GLSL
// ============================================================================
const VERT_TELA = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// Domo do ceu em espaco linear (sem tone mapping nem conversao sRGB)
const VERT_CEU = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAG_CEU = /* glsl */ `
precision highp float;

uniform vec3 uAlto;
uniform vec3 uBaixo;
uniform vec3 uNeb;
uniform vec3 uSolCor;
uniform vec3 uSolDir;
uniform float uSolForca;
uniform float uTempo;

varying vec3 vDir;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float hash31(vec3 p) {
  p = fract(p * vec3(443.897, 441.423, 437.195));
  p += dot(p, p.yzx + 19.19);
  return fract((p.x + p.y) * p.z);
}

float ruido2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

const mat2 ROT_NUVEM = mat2(0.80, -0.60, 0.60, 0.80);

float fbm4(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    v += amp * ruido2(p);
    p = ROT_NUVEM * p * 2.03 + vec2(17.1, 31.7);
    amp *= 0.5;
  }
  return v;
}

float fbm2(vec2 p) {
  float v = 0.58 * ruido2(p);
  p = ROT_NUVEM * p * 2.12 + vec2(9.3, 23.4);
  v += 0.42 * ruido2(p);
  return v;
}

void main() {
  vec3 dir = normalize(vDir);
  float elev = dir.y;
  float cosSol = max(dot(dir, uSolDir), 0.0);

  // Gradiente vertical do ceu (alto/baixo)
  float tAlto = pow(clamp(elev, 0.0, 1.0), 0.52);
  vec3 corCeu = mix(uBaixo, uAlto, tAlto);

  // Halo atmosferico amplo ao redor do sol perto do horizonte
  float forcaNorm = clamp(uSolForca / 3.3, 0.35, 1.25);
  float espalhaSol = pow(cosSol, 5.0) * smoothstep(0.65, -0.05, elev);
  corCeu += uSolCor * espalhaSol * 0.28 * forcaNorm;

  // Casamento exato do horizonte com a cor da neblina da cena
  float fHoriz = smoothstep(0.24, -0.01, elev);
  corCeu = mix(corCeu, uNeb, fHoriz * fHoriz);
  if (elev < 0.0) {
    corCeu = uNeb;
  }

  // Disco e halo do sol (acima de 1.0 linear para acionar o bloom)
  float acimaHoriz = smoothstep(-0.04, 0.04, elev);
  float disco = smoothstep(0.9983, 0.99935, cosSol);
  float haloForte = pow(cosSol, 96.0);
  float haloSuave = pow(cosSol, 14.0);
  vec3 corSol = uSolCor * (disco * 4.2 + haloForte * 1.15 + haloSuave * 0.24) * forcaNorm * acimaHoriz;
  corCeu += corSol;

  // Nuvens estilizadas volumosas em 2 camadas (so acima do horizonte)
  float coberturaTotal = 0.0;
  if (elev > 0.01) {
    float mascaraElev = smoothstep(0.01, 0.17, elev);
    vec2 proj = dir.xz / (elev + 0.16);
    vec2 dirSol2D = normalize(uSolDir.xz + vec2(1e-4));

    // Camada alta: veus amplos e suaves andando devagar
    vec2 uvAlta = proj * 0.55 + vec2(uTempo * 0.007, -uTempo * 0.004);
    float nAlta = fbm2(uvAlta);
    float dAlta = smoothstep(0.54, 0.86, nAlta) * mascaraElev * 0.42;
    vec3 corAltaLuz = mix(uBaixo * 1.12, uSolCor * 1.15, 0.35 + 0.45 * pow(cosSol, 4.0));
    vec3 corAltaSombra = mix(uAlto * 0.65 + vec3(0.11, 0.06, 0.16), uNeb * 0.85, 0.35);
    vec3 corAlta = mix(corAltaSombra, corAltaLuz, smoothstep(0.45, 0.85, nAlta));
    corCeu = mix(corCeu, corAlta, dAlta);

    // Camada principal: nuvens volumosas com borda iluminada pelo sol e sombra lilas embaixo
    vec2 uvBaixa = proj * 1.08 + vec2(uTempo * 0.013, uTempo * 0.006);
    float formaBase = fbm4(uvBaixa);
    float dBaixa = smoothstep(0.47, 0.74, formaBase);

    // Amostra deslocada em direcao ao sol para sombreamento volumetrico estilizado
    float formaSol = fbm4(uvBaixa + dirSol2D * 0.11);
    float faceSol = clamp((formaBase - formaSol) * 2.6 + 0.48, 0.0, 1.0);
    // Topo mais claro e base mais sombreada
    float luzNuvem = clamp(faceSol * 0.75 + smoothstep(0.45, 0.82, formaBase) * 0.25, 0.0, 1.0);

    vec3 sombraLilas = mix(vec3(0.16, 0.09, 0.26), uAlto * 0.48 + vec3(0.12, 0.06, 0.18), 0.55);
    vec3 luzQuente = mix(vec3(1.05, 0.96, 0.88), uSolCor * 1.32, 0.55) * mix(0.75, 1.05, forcaNorm);
    vec3 corNuvem = mix(sombraLilas, luzQuente, luzNuvem);

    // Borda luminosa (silver lining) do lado voltado ao sol
    float bordaFina = dBaixa * (1.0 - smoothstep(0.25, 0.92, dBaixa));
    float brilhoBorda = pow(cosSol, 9.0) * bordaFina * 2.1 * forcaNorm;
    corNuvem += uSolCor * brilhoBorda;

    // Aproxima a nuvem da cor da neblina perto do horizonte
    float mistHoriz = smoothstep(0.28, 0.03, elev);
    corNuvem = mix(corNuvem, uNeb, mistHoriz * 0.72);

    float opacidadeBaixa = dBaixa * mascaraElev * 0.92;
    corCeu = mix(corCeu, corNuvem, opacidadeBaixa);
    coberturaTotal = clamp(dAlta + opacidadeBaixa, 0.0, 1.0);
  }

  // Raras estrelas quando clima.fs < 2.4 (floresta encantada crepuscular)
  float fEstrela = smoothstep(2.4, 2.02, uSolForca) * smoothstep(0.14, 0.45, elev);
  if (fEstrela > 0.001) {
    vec3 grade = dir * 135.0;
    vec3 celula = floor(grade);
    vec3 local = fract(grade) - 0.5;
    float r = hash31(celula);
    if (r > 0.968) {
      vec3 desloc = vec3(
        hash31(celula + 13.7),
        hash31(celula + 29.1),
        hash31(celula + 53.3)
      ) - 0.5;
      float dist = length(local - desloc * 0.55);
      float ponto = smoothstep(0.16, 0.02, dist);
      float cintila = 0.65 + 0.35 * sin(uTempo * (2.2 + fract(r * 73.1) * 3.0) + r * 62.8);
      vec3 corEstrela = mix(vec3(0.85, 0.92, 1.25), vec3(1.25, 1.12, 0.85), fract(r * 19.7));
      corCeu += corEstrela * ponto * cintila * fEstrela * (1.0 - coberturaTotal) * 1.45;
    }
  }

  gl_FragColor = vec4(max(corCeu, vec3(0.0)), 1.0);
}
`;

// Mini-ceu linear usado uma unica vez para gerar o mapa PMREM de ambiente
const FRAG_AMBIENTE = /* glsl */ `
precision mediump float;
uniform vec3 uSolDir;
varying vec3 vDir;

void main() {
  vec3 dir = normalize(vDir);
  float elev = dir.y;
  float cosSol = max(dot(dir, uSolDir), 0.0);

  // Paleta equilibrada de selva de chocolate ao entardecer (linear)
  vec3 corAlto = vec3(0.07, 0.24, 0.68);
  vec3 corHoriz = vec3(0.95, 0.64, 0.34);
  vec3 corChao = vec3(0.14, 0.11, 0.06);
  vec3 corSol = vec3(1.0, 0.78, 0.45);

  vec3 cor;
  if (elev >= 0.0) {
    cor = mix(corHoriz, corAlto, pow(elev, 0.55));
  } else {
    cor = mix(corHoriz * 0.65, corChao, pow(-elev, 0.5));
  }
  cor += corSol * (pow(cosSol, 24.0) * 1.4 + pow(cosSol, 4.0) * 0.22);

  gl_FragColor = vec4(cor, 1.0);
}
`;

// Bloom passe 1: extracao com limiar suave em 1.0 e media Karis anti-cintilacao
const FRAG_BLOOM_EXTRAIR = /* glsl */ `
precision highp float;

uniform sampler2D tEntrada;
uniform vec2 uTexel;
uniform float uLimiar;
uniform float uJoelho;

varying vec2 vUv;

vec3 limpar(vec3 c) {
  vec3 limpo = vec3(
    c.r >= 0.0 ? c.r : 0.0,
    c.g >= 0.0 ? c.g : 0.0,
    c.b >= 0.0 ? c.b : 0.0
  );
  return clamp(limpo, vec3(0.0), vec3(10.0));
}

vec3 aplicarLimiar(vec3 c) {
  float br = max(c.r, max(c.g, c.b));
  float rq = clamp(br - uLimiar + uJoelho, 0.0, 2.0 * uJoelho);
  rq = (rq * rq) / (4.0 * uJoelho + 0.0001);
  float fator = max(rq, br - uLimiar) / max(br, 0.0001);
  return c * fator;
}

float pesoKaris(vec3 c) {
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return 1.0 / (1.0 + l);
}

void main() {
  vec2 d = uTexel;
  vec3 c0 = limpar(texture2D(tEntrada, vUv).rgb);
  vec3 c1 = limpar(texture2D(tEntrada, vUv + vec2(-d.x, -d.y)).rgb);
  vec3 c2 = limpar(texture2D(tEntrada, vUv + vec2( d.x, -d.y)).rgb);
  vec3 c3 = limpar(texture2D(tEntrada, vUv + vec2(-d.x,  d.y)).rgb);
  vec3 c4 = limpar(texture2D(tEntrada, vUv + vec2( d.x,  d.y)).rgb);

  float w0 = pesoKaris(c0) * 0.5;
  float w1 = pesoKaris(c1) * 0.125;
  float w2 = pesoKaris(c2) * 0.125;
  float w3 = pesoKaris(c3) * 0.125;
  float w4 = pesoKaris(c4) * 0.125;

  vec3 media = (c0 * w0 + c1 * w1 + c2 * w2 + c3 * w3 + c4 * w4) / max(w0 + w1 + w2 + w3 + w4, 0.0001);
  gl_FragColor = vec4(aplicarLimiar(media), 1.0);
}
`;

// Bloom reducao: 13 amostras estilo Jimenez (suave e sem quadriculado)
const FRAG_BLOOM_REDUZIR = /* glsl */ `
precision highp float;

uniform sampler2D tEntrada;
uniform vec2 uTexel;

varying vec2 vUv;

void main() {
  float x = uTexel.x;
  float y = uTexel.y;

  vec3 a = texture2D(tEntrada, vUv + vec2(-2.0 * x,  2.0 * y)).rgb;
  vec3 b = texture2D(tEntrada, vUv + vec2( 0.0,      2.0 * y)).rgb;
  vec3 c = texture2D(tEntrada, vUv + vec2( 2.0 * x,  2.0 * y)).rgb;

  vec3 d = texture2D(tEntrada, vUv + vec2(-2.0 * x,  0.0)).rgb;
  vec3 e = texture2D(tEntrada, vUv).rgb;
  vec3 f = texture2D(tEntrada, vUv + vec2( 2.0 * x,  0.0)).rgb;

  vec3 g = texture2D(tEntrada, vUv + vec2(-2.0 * x, -2.0 * y)).rgb;
  vec3 h = texture2D(tEntrada, vUv + vec2( 0.0,     -2.0 * y)).rgb;
  vec3 i = texture2D(tEntrada, vUv + vec2( 2.0 * x, -2.0 * y)).rgb;

  vec3 j = texture2D(tEntrada, vUv + vec2(-x,  y)).rgb;
  vec3 k = texture2D(tEntrada, vUv + vec2( x,  y)).rgb;
  vec3 l = texture2D(tEntrada, vUv + vec2(-x, -y)).rgb;
  vec3 m = texture2D(tEntrada, vUv + vec2( x, -y)).rgb;

  vec3 cor = e * 0.125;
  cor += (a + c + g + i) * 0.03125;
  cor += (b + d + f + h) * 0.0625;
  cor += (j + k + l + m) * 0.125;

  gl_FragColor = vec4(max(cor, vec3(0.0)), 1.0);
}
`;

// Bloom subida: filtro tenda 9 amostras somado aditivamente ao nivel superior
const FRAG_BLOOM_SUBIR = /* glsl */ `
precision highp float;

uniform sampler2D tEntrada;
uniform vec2 uTexel;
uniform float uPeso;

varying vec2 vUv;

void main() {
  float x = uTexel.x * 1.15;
  float y = uTexel.y * 1.15;

  vec3 a = texture2D(tEntrada, vUv + vec2(-x,  y)).rgb;
  vec3 b = texture2D(tEntrada, vUv + vec2( 0.0, y)).rgb;
  vec3 c = texture2D(tEntrada, vUv + vec2( x,  y)).rgb;

  vec3 d = texture2D(tEntrada, vUv + vec2(-x,  0.0)).rgb;
  vec3 e = texture2D(tEntrada, vUv).rgb;
  vec3 f = texture2D(tEntrada, vUv + vec2( x,  0.0)).rgb;

  vec3 g = texture2D(tEntrada, vUv + vec2(-x, -y)).rgb;
  vec3 h = texture2D(tEntrada, vUv + vec2( 0.0,-y)).rgb;
  vec3 i = texture2D(tEntrada, vUv + vec2( x, -y)).rgb;

  vec3 cor = e * 4.0 + (b + d + f + h) * 2.0 + (a + c + g + i);
  cor *= (1.0 / 16.0) * uPeso;

  gl_FragColor = vec4(max(cor, vec3(0.0)), 1.0);
}
`;

// Raios de sol (god rays) em 1/4 de resolucao com 24 amostras e mascara de profundidade
const FRAG_GOD_RAYS = /* glsl */ `
precision highp float;

uniform sampler2D tDepth;
uniform vec2 uSolUV;
uniform vec3 uSolCor;
uniform float uForca;
uniform float uAspecto;

varying vec2 vUv;

float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

void main() {
  if (uForca <= 0.001) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  const int AMOSTRAS = 24;
  vec2 paraSol = uSolUV - vUv;
  float dist = length(paraSol);
  // Limita o alcance para raios coerentes mesmo com o sol perto da borda
  vec2 delta = (paraSol / max(dist, 0.0001)) * min(dist, 0.85) * (0.92 / float(AMOSTRAS));

  float jitter = ign(gl_FragCoord.xy);
  vec2 coord = vUv + delta * jitter;

  float soma = 0.0;
  float decaimento = 1.0;

  for (int i = 0; i < AMOSTRAS; i++) {
    if (coord.x >= 0.0 && coord.x <= 1.0 && coord.y >= 0.0 && coord.y <= 1.0) {
      float prof = texture2D(tDepth, coord).r;
      // Ceu tem depthWrite false, portanto fica no fundo (profundidade ~1.0)
      float ceu = smoothstep(0.9985, 0.9997, prof);

      // Concentra a fonte ao redor da posicao do sol na tela
      vec2 ds = (coord - uSolUV) * vec2(uAspecto, 1.0);
      float fonte = exp(-dot(ds, ds) * 4.2);

      soma += ceu * fonte * decaimento;
    }
    coord += delta;
    decaimento *= 0.945;
  }

  float energia = (soma / float(AMOSTRAS)) * 1.9 * uForca;

  // Fade suave nas bordas da tela para evitar corte seco
  vec2 borda = smoothstep(vec2(0.0), vec2(0.08), vUv) * smoothstep(vec2(1.0), vec2(0.92), vUv);
  energia *= borda.x * borda.y;

  gl_FragColor = vec4(uSolCor * energia, 1.0);
}
`;

// Quadro final: soma, nitidez, AgX com punch, gradacao, vinheta, efeitos, dithering e sRGB
const FRAG_FINAL = /* glsl */ `
precision highp float;

uniform sampler2D tCena;
uniform sampler2D tBloom;
uniform sampler2D tGodRays;
uniform vec2 uTexelCena;
uniform float uForcaBloom;
uniform float uForcaGodRays;
uniform float uExposicao;
uniform float uDano;
uniform float uVelocidade;
uniform float uMagia;

varying vec2 vUv;

// Matrizes AgX (column-major)
const mat3 AGX_INSET = mat3(
  0.856627153315983, 0.137318972929847, 0.11189821299995,
  0.0951212405381588, 0.761241990602591, 0.0767994186031903,
  0.0482516061458583, 0.101439036467562, 0.811302368396859
);

const mat3 AGX_OUTSET = mat3(
  1.1271005818144368, -0.1413297634984383, -0.14132976349843826,
  -0.11060664309660323, 1.157823702216272, -0.11060664309660298,
  -0.016493938717834573, -0.016493938717834257, 1.2519364065950405
);

vec3 agxCurva(vec3 val) {
  vec3 x2 = val * val;
  vec3 x4 = x2 * x2;
  return + 15.5 * x4 * x2
         - 40.14 * x4 * val
         + 31.96 * x4
         - 6.868 * x2 * val
         + 0.4298 * x2
         + 0.1191 * val
         - 0.00232;
}

vec3 toneMapAgXPunch(vec3 cor) {
  const float MIN_EV = -12.47393;
  const float MAX_EV = 4.026069;

  cor = AGX_INSET * max(cor, vec3(0.0));
  cor = clamp(log2(max(cor, vec3(1e-6))), MIN_EV, MAX_EV);
  cor = (cor - MIN_EV) / (MAX_EV - MIN_EV);
  cor = clamp(agxCurva(cor), vec3(0.0), vec3(1.0));

  // Punch suave que preserva cor vibrante e legibilidade nas sombras
  float luma = dot(cor, vec3(0.2126, 0.7152, 0.0722));
  cor = pow(max(cor, vec3(0.0)), vec3(1.07));
  cor = luma + 1.06 * (cor - luma);

  cor = AGX_OUTSET * cor;
  return pow(clamp(cor, vec3(0.0), vec3(1.0)), vec3(2.2));
}

vec3 linearParaSRGB(vec3 c) {
  c = clamp(c, vec3(0.0), vec3(1.0));
  vec3 baixo = c * 12.92;
  vec3 alto = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
  return mix(baixo, alto, step(vec3(0.0031308), c));
}

float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

vec3 lerCenaLimpa(vec2 uv) {
  vec3 c = texture2D(tCena, clamp(uv, vec2(0.0005), vec2(0.9995))).rgb;
  return vec3(
    c.r >= 0.0 ? c.r : 0.0,
    c.g >= 0.0 ? c.g : 0.0,
    c.b >= 0.0 ? c.b : 0.0
  );
}

// Curva neutra (Khronos PBR Neutral): mantem matiz e saturacao, comprime so as luzes altas
vec3 toneMapNeutro(vec3 c) {
  float x = min(c.r, min(c.g, c.b));
  float desl = x < 0.08 ? x - 6.25 * x * x : 0.04;
  c -= desl;
  float pico = max(c.r, max(c.g, c.b));
  float ini = 0.72;
  if (pico < ini) return c;
  float d = 1.0 - ini;
  float novo = 1.0 - d * d / (pico + d - ini);
  c *= novo / pico;
  float g = 1.0 - 1.0 / (0.12 * (pico - novo) + 1.0);
  return mix(c, vec3(novo), g);
}

void main() {
  vec2 dCentro = vUv - 0.5;
  float r = length(dCentro);

  // Leitura da cena com nitidez leve adaptativa (4 vizinhos)
  vec3 cor = lerCenaLimpa(vUv);
  vec3 cN = lerCenaLimpa(vUv + vec2(0.0, uTexelCena.y));
  vec3 cS = lerCenaLimpa(vUv - vec2(0.0, uTexelCena.y));
  vec3 cL = lerCenaLimpa(vUv + vec2(uTexelCena.x, 0.0));
  vec3 cO = lerCenaLimpa(vUv - vec2(uTexelCena.x, 0.0));
  vec3 mediaViz = (cN + cS + cL + cO) * 0.25;
  vec3 detalhe = cor - mediaViz;
  // Limita o ganho em bordas de altissimo contraste para evitar halos
  float pesoNitidez = 0.16 / (1.0 + dot(abs(detalhe), vec3(1.5)));
  cor = max(cor + detalhe * pesoNitidez, vec3(0.0));

  // Efeito de velocidade (perseguicao): leve borrao radial e aberracao cromatica nas bordas
  if (uVelocidade > 0.001) {
    float bordaVel = smoothstep(0.24, 0.72, r) * uVelocidade;
    vec2 dirRad = dCentro / max(r, 0.001);

    // Aberracao cromatica sutil nas bordas
    vec2 deslocCA = dirRad * bordaVel * 0.0042;
    float rCA = lerCenaLimpa(vUv + deslocCA).r;
    float bCA = lerCenaLimpa(vUv - deslocCA).b;
    vec3 corCA = vec3(rCA, cor.g, bCA);

    // Borrao radial rapido (3 passos ao longo do raio)
    vec2 passoRad = dCentro * bordaVel * 0.022;
    vec3 borrao = corCA * 0.40;
    borrao += lerCenaLimpa(vUv - passoRad * 0.5) * 0.26;
    borrao += lerCenaLimpa(vUv - passoRad * 1.1) * 0.20;
    borrao += lerCenaLimpa(vUv - passoRad * 1.8) * 0.14;
    cor = mix(cor, borrao, bordaVel * 0.72);
  }

  // Soma bloom e raios de sol em espaco linear
  vec3 bloom = texture2D(tBloom, vUv).rgb;
  cor += max(bloom, vec3(0.0)) * uForcaBloom;

  if (uForcaGodRays > 0.001) {
    vec3 raios = texture2D(tGodRays, vUv).rgb;
    cor += max(raios, vec3(0.0)) * uForcaGodRays;
  }

  // Efeito de magia: clarao dourado suave que some
  if (uMagia > 0.001) {
    float m = uMagia * uMagia;
    float aura = mix(0.45, 1.15, smoothstep(0.15, 0.75, r));
    cor += vec3(1.35, 0.96, 0.32) * m * aura * 0.65;
  }

  // Exposicao 1.0 e tone mapping AgX com punch
  cor *= uExposicao;
  cor = toneMapNeutro(cor);

  // Gradacao: sombras levemente azuladas, altas luzes quentes, saturacao 1.12
  float lumaLin = dot(cor, vec3(0.2126, 0.7152, 0.0722));
  float pesoSombra = pow(1.0 - clamp(lumaLin, 0.0, 1.0), 2.1);
  float pesoAlta = pow(clamp(lumaLin, 0.0, 1.0), 1.8);
  cor += vec3(-0.010, -0.001, 0.020) * pesoSombra;
  cor += vec3(0.022, 0.011, -0.013) * pesoAlta;
  cor = max(cor, vec3(0.0));

  float lumaPos = dot(cor, vec3(0.2126, 0.7152, 0.0722));
  cor = mix(vec3(lumaPos), cor, 1.10);
  cor = clamp(cor, vec3(0.0), vec3(1.0));

  // Conversao para sRGB
  cor = linearParaSRGB(cor);

  // Contraste leve em sRGB (curva S suave)
  vec3 curvaS = cor * cor * (3.0 - 2.0 * cor);
  cor = mix(cor, curvaS, 0.30);

  // Vinheta sutil
  float vinheta = 1.0 - smoothstep(0.44, 1.02, r) * 0.17;
  cor *= vinheta;

  // Efeito de dano: borda avermelhada suave que some em 0.4 s
  if (uDano > 0.001) {
    float mascaraDano = smoothstep(0.28, 0.78, r) * uDano;
    cor = mix(cor, vec3(0.92, 0.14, 0.11), mascaraDano * 0.62);
  }

  // Dithering triangular contra faixas no ceu e na neblina
  float d1 = ign(gl_FragCoord.xy);
  float d2 = ign(gl_FragCoord.xy + vec2(17.0, 59.0));
  cor += (d1 + d2 - 1.0) / 255.0;

  gl_FragColor = vec4(clamp(cor, vec3(0.0), vec3(1.0)), 1.0);
}
`;

// ============================================================================
// Geracao unica do ambiente PMREM a partir de uma cena minima do ceu
// ============================================================================
function gerarAmbienteCeu(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);

  const cenaEnv = new THREE.Scene();
  const geoEnv = new THREE.SphereGeometry(10, 24, 16);
  const matEnv = new THREE.ShaderMaterial({
    vertexShader: VERT_CEU,
    fragmentShader: FRAG_AMBIENTE,
    uniforms: {
      uSolDir: { value: SOL_DIR.clone() },
    },
    side: THREE.BackSide,
    depthWrite: false,
  });
  const esferaEnv = new THREE.Mesh(geoEnv, matEnv);
  cenaEnv.add(esferaEnv);

  const rtEnv = pmrem.fromScene(cenaEnv, 0.04);

  geoEnv.dispose();
  matEnv.dispose();
  pmrem.dispose();

  return rtEnv;
}

// ============================================================================
// Fabrica principal de luz, ceu e pos-processamento
// ============================================================================
export function criarLuz(renderer, cena, camera) {
  // O render da cena e linear; tone mapping e sRGB acontecem so no quadro final
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const isWebGL2 = Boolean(renderer.capabilities && renderer.capabilities.isWebGL2);
  let nivelQualidade = 'alta';
  let perfil = PERFIS_QUALIDADE[nivelQualidade];

  // Inicializa clima na largada
  atualizarClima(0);

  // --------------------------------------------------------------------------
  // 1. Luzes da cena e neblina
  // --------------------------------------------------------------------------
  const sol = new THREE.DirectionalLight(clima.sol, clima.fs);
  sol.castShadow = true;
  sol.shadow.mapSize.set(perfil.tamSombra, perfil.tamSombra);
  sol.shadow.camera.left = -MEIA_SOMBRA;
  sol.shadow.camera.right = MEIA_SOMBRA;
  sol.shadow.camera.top = MEIA_SOMBRA;
  sol.shadow.camera.bottom = -MEIA_SOMBRA;
  sol.shadow.camera.near = 4;
  sol.shadow.camera.far = 110;
  sol.shadow.bias = -0.0004;
  sol.shadow.normalBias = perfil.normalBias;
  sol.shadow.radius = 2.4;
  cena.add(sol);
  cena.add(sol.target);

  const luzHemi = new THREE.HemisphereLight(clima.cima, clima.chao, clima.fa);
  cena.add(luzHemi);

  // Luz direcional fraca fria vinda de tras da camera (sem sombra) para evitar silhueta preta
  const luzPreenchimento = new THREE.DirectionalLight(0x9bc2ff, 0.42);
  luzPreenchimento.castShadow = false;
  cena.add(luzPreenchimento);
  cena.add(luzPreenchimento.target);

  cena.fog = new THREE.FogExp2(clima.neb.getHex(), clima.den);
  cena.fog.color.copy(clima.neb);
  cena.background = null;

  // Ambiente PMREM gerado uma vez (intensidade 0.55)
  const rtAmbiente = gerarAmbienteCeu(renderer);
  cena.environment = rtAmbiente.texture;
  cena.environmentIntensity = 0.55;

  // --------------------------------------------------------------------------
  // 2. Domo do ceu
  // --------------------------------------------------------------------------
  const geoCeu = new THREE.SphereGeometry(1, 40, 24);
  const matCeu = new THREE.ShaderMaterial({
    vertexShader: VERT_CEU,
    fragmentShader: FRAG_CEU,
    uniforms: {
      uAlto: { value: clima.alto.clone() },
      uBaixo: { value: clima.baixo.clone() },
      uNeb: { value: clima.neb.clone() },
      uSolCor: { value: clima.sol.clone() },
      uSolDir: { value: SOL_DIR.clone() },
      uSolForca: { value: clima.fs },
      uTempo: { value: 0 },
    },
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    fog: false,
  });
  const domoCeu = new THREE.Mesh(geoCeu, matCeu);
  domoCeu.frustumCulled = false;
  // Desenha apos opacos (aproveita early-Z) e antes de transparentes
  domoCeu.renderOrder = 999;
  cena.add(domoCeu);

  // --------------------------------------------------------------------------
  // 3. Pos-processamento proprio (sem EffectComposer)
  // --------------------------------------------------------------------------
  const cenaPos = new THREE.Scene();
  const camPos = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const geoTela = criarGeometriaTelaCheia();
  const malhaPos = new THREE.Mesh(geoTela);
  malhaPos.frustumCulled = false;
  cenaPos.add(malhaPos);

  const matBloomExtrair = new THREE.ShaderMaterial({
    vertexShader: VERT_TELA,
    fragmentShader: FRAG_BLOOM_EXTRAIR,
    uniforms: {
      tEntrada: { value: null },
      uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
      uLimiar: { value: 1.0 },
      uJoelho: { value: 0.45 },
    },
    depthTest: false,
    depthWrite: false,
  });

  const matBloomReduzir = new THREE.ShaderMaterial({
    vertexShader: VERT_TELA,
    fragmentShader: FRAG_BLOOM_REDUZIR,
    uniforms: {
      tEntrada: { value: null },
      uTexel: { value: new THREE.Vector2(1 / 640, 1 / 360) },
    },
    depthTest: false,
    depthWrite: false,
  });

  const matBloomSubir = new THREE.ShaderMaterial({
    vertexShader: VERT_TELA,
    fragmentShader: FRAG_BLOOM_SUBIR,
    uniforms: {
      tEntrada: { value: null },
      uTexel: { value: new THREE.Vector2(1 / 320, 1 / 180) },
      uPeso: { value: 0.85 },
    },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: false,
    depthWrite: false,
  });

  const matGodRays = new THREE.ShaderMaterial({
    vertexShader: VERT_TELA,
    fragmentShader: FRAG_GOD_RAYS,
    uniforms: {
      tDepth: { value: null },
      uSolUV: { value: new THREE.Vector2(0.5, 0.5) },
      uSolCor: { value: clima.sol.clone() },
      uForca: { value: 0 },
      uAspecto: { value: 16 / 9 },
    },
    depthTest: false,
    depthWrite: false,
  });

  const matFinal = new THREE.ShaderMaterial({
    vertexShader: VERT_TELA,
    fragmentShader: FRAG_FINAL,
    uniforms: {
      tCena: { value: null },
      tBloom: { value: null },
      tGodRays: { value: null },
      uTexelCena: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
      uForcaBloom: { value: 0.26 },
      uForcaGodRays: { value: 0 },
      uExposicao: { value: 1.12 },
      uDano: { value: 0 },
      uVelocidade: { value: 0 },
      uMagia: { value: 0 },
    },
    depthTest: false,
    depthWrite: false,
  });

  // Dimensoes dos alvos de renderizacao
  const _tamRenderer = new THREE.Vector2();
  renderer.getSize(_tamRenderer);
  let largLogica = Math.max(1, _tamRenderer.x || window.innerWidth || 1280);
  let altLogica = Math.max(1, _tamRenderer.y || window.innerHeight || 720);
  let escalaAtual = renderer.getPixelRatio() || 1;
  let largAlvo = Math.max(1, Math.round(largLogica * escalaAtual));
  let altAlvo = Math.max(1, Math.round(altLogica * escalaAtual));

  let rtCena = null;
  let rtGodRays = null;
  const rtsBloom = [];

  function criarRTCena() {
    const samples = isWebGL2 ? perfil.samples : 0;
    const usarDepthTex = perfil.godRays;
    let depthTexture = null;
    if (usarDepthTex) {
      depthTexture = new THREE.DepthTexture(largAlvo, altAlvo, THREE.UnsignedIntType);
      depthTexture.format = THREE.DepthFormat;
      depthTexture.minFilter = THREE.NearestFilter;
      depthTexture.magFilter = THREE.NearestFilter;
    }

    const rt = new THREE.WebGLRenderTarget(largAlvo, altAlvo, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
      samples,
      depthTexture,
    });
    rt.texture.generateMipmaps = false;
    rt.texture.colorSpace = THREE.NoColorSpace;
    return rt;
  }

  function criarRTCor(w, h) {
    const rt = new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });
    rt.texture.generateMipmaps = false;
    rt.texture.colorSpace = THREE.NoColorSpace;
    return rt;
  }

  function descartarRTCena() {
    if (!rtCena) return;
    if (rtCena.depthTexture) {
      rtCena.depthTexture.dispose();
    }
    rtCena.dispose();
    rtCena = null;
  }

  function ajustarBloomRTs() {
    const qtd = perfil.niveisBloom;
    while (rtsBloom.length > qtd) {
      const sobrando = rtsBloom.pop();
      sobrando.dispose();
    }
    let w = largAlvo;
    let h = altAlvo;
    for (let i = 0; i < qtd; i++) {
      w = Math.max(1, w >> 1);
      h = Math.max(1, h >> 1);
      if (i < rtsBloom.length) {
        if (rtsBloom[i].width !== w || rtsBloom[i].height !== h) {
          rtsBloom[i].setSize(w, h);
        }
      } else {
        rtsBloom.push(criarRTCor(w, h));
      }
    }
  }

  function ajustarGodRaysRT() {
    if (!perfil.godRays) {
      if (rtGodRays) {
        rtGodRays.dispose();
        rtGodRays = null;
      }
      return;
    }
    const w = Math.max(1, largAlvo >> 2);
    const h = Math.max(1, altAlvo >> 2);
    if (!rtGodRays) {
      rtGodRays = criarRTCor(w, h);
    } else if (rtGodRays.width !== w || rtGodRays.height !== h) {
      rtGodRays.setSize(w, h);
    }
  }

  function reconstruirAlvos(recriarCena) {
    if (recriarCena || !rtCena) {
      descartarRTCena();
      rtCena = criarRTCena();
    } else if (rtCena.width !== largAlvo || rtCena.height !== altAlvo) {
      rtCena.setSize(largAlvo, altAlvo);
    }
    ajustarBloomRTs();
    ajustarGodRaysRT();
    matFinal.uniforms.uTexelCena.value.set(1 / largAlvo, 1 / altAlvo);
  }

  reconstruirAlvos(true);

  // --------------------------------------------------------------------------
  // 4. Objetos pre-alocados para o laco (zero alocacoes por quadro)
  // --------------------------------------------------------------------------
  const _up = new THREE.Vector3(0, 1, 0);
  const _luzDirX = new THREE.Vector3().crossVectors(_up, SOL_DIR).normalize();
  const _luzDirY = new THREE.Vector3().crossVectors(SOL_DIR, _luzDirX).normalize();

  const _alvoSol = new THREE.Vector3();
  const _alvoSnap = new THREE.Vector3();
  const _camFrente = new THREE.Vector3();
  const _alvoFill = new THREE.Vector3();
  const _corFillBase = new THREE.Color(0.45, 0.68, 1.0);
  const _corFill = new THREE.Color();
  const _posSolMundo = new THREE.Vector3();
  const _solNDC = new THREE.Vector3();

  // Estado dos efeitos de tela
  let efDano = 0;
  let efMagia = 0;
  let efVel = 0;
  let efVelAlvo = 0;
  let timersAtualizados = false;
  let tempoUltimo = 0;

  function avancarEfeitos(dt) {
    if (!(dt > 0)) return;
    if (efDano > 0) {
      efDano = Math.max(0, efDano - dt / DURACAO_DANO);
    }
    if (efMagia > 0) {
      efMagia = Math.max(0, efMagia - dt / DURACAO_MAGIA);
    }
    if (Math.abs(efVel - efVelAlvo) > 0.0005) {
      const k = Math.min(1, dt * 7);
      efVel += (efVelAlvo - efVel) * k;
    } else {
      efVel = efVelAlvo;
    }
  }

  // --------------------------------------------------------------------------
  // 5. API publica
  // --------------------------------------------------------------------------
  function atualizar(dt, t, s, posJogador) {
    const d = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const tempo = Number.isFinite(t) ? t : tempoUltimo + d;
    tempoUltimo = tempo;

    // Clima da zona atual
    atualizarClima(Number.isFinite(s) ? s : 0);

    // Atualiza cores e intensidades das luzes e neblina
    sol.color.copy(clima.sol);
    sol.intensity = clima.fs;

    luzHemi.color.copy(clima.cima);
    luzHemi.groundColor.copy(clima.chao);
    luzHemi.intensity = clima.fa;

    _corFill.copy(_corFillBase).lerp(clima.cima, 0.35);
    luzPreenchimento.color.copy(_corFill);
    luzPreenchimento.intensity = 0.34 * clima.fa;

    cena.fog.color.copy(clima.neb);
    cena.fog.density = clima.den;

    // Luz de preenchimento vinda de tras da camera
    camera.getWorldDirection(_camFrente);
    _alvoFill.copy(camera.position).addScaledVector(_camFrente, 10);
    luzPreenchimento.target.position.copy(_alvoFill);
    luzPreenchimento.position.copy(_alvoFill).addScaledVector(_camFrente, -12);
    luzPreenchimento.position.y += 4.0;
    luzPreenchimento.target.updateMatrixWorld();

    // Centro da sombra 6 m a frente do jogador, arredondado ao texel no espaco da luz
    const px = posJogador ? posJogador.x : camera.position.x;
    const py = posJogador ? posJogador.y : Math.max(0, camera.position.y - 3.5);
    const pz = posJogador ? posJogador.z : -(Number.isFinite(s) ? s : 0);
    _alvoSol.set(px, py, pz - DESLOCAMENTO_FRENTE_SOL);

    const tamTexel = LARGURA_SOMBRA / perfil.tamSombra;
    const uSnap = Math.round(_alvoSol.dot(_luzDirX) / tamTexel) * tamTexel;
    const vSnap = Math.round(_alvoSol.dot(_luzDirY) / tamTexel) * tamTexel;
    const wSnap = Math.round(_alvoSol.dot(SOL_DIR) / tamTexel) * tamTexel;

    _alvoSnap.set(0, 0, 0)
      .addScaledVector(_luzDirX, uSnap)
      .addScaledVector(_luzDirY, vSnap)
      .addScaledVector(SOL_DIR, wSnap);

    sol.target.position.copy(_alvoSnap);
    sol.position.copy(_alvoSnap).addScaledVector(SOL_DIR, DISTANCIA_SOL);
    sol.target.updateMatrixWorld();

    // Atualiza domo do ceu seguindo a camera e dentro do plano far
    domoCeu.position.copy(camera.position);
    const raioCeu = limitar((camera.far || 180) * 0.86, 120, 420);
    domoCeu.scale.setScalar(raioCeu);

    matCeu.uniforms.uAlto.value.copy(clima.alto);
    matCeu.uniforms.uBaixo.value.copy(clima.baixo);
    matCeu.uniforms.uNeb.value.copy(clima.neb);
    matCeu.uniforms.uSolCor.value.copy(clima.sol);
    matCeu.uniforms.uSolForca.value = clima.fs;
    matCeu.uniforms.uTempo.value = tempo;

    avancarEfeitos(d);
    timersAtualizados = true;
  }

  function pintar(dt, t) {
    if (!timersAtualizados) {
      const d = Number.isFinite(dt) && dt > 0 ? dt : 0;
      avancarEfeitos(d);
      if (Number.isFinite(t)) {
        matCeu.uniforms.uTempo.value = t;
      }
    }
    timersAtualizados = false;

    const autoClearAnterior = renderer.autoClear;

    // 1. Renderiza a cena principal em HalfFloat linear
    renderer.setRenderTarget(rtCena);
    renderer.autoClear = true;
    renderer.render(cena, camera);

    // 2. Bloom: extracao + reducao nos niveis ativos
    renderer.autoClear = false;
    const qtdBloom = rtsBloom.length;

    malhaPos.material = matBloomExtrair;
    matBloomExtrair.uniforms.tEntrada.value = rtCena.texture;
    matBloomExtrair.uniforms.uTexel.value.set(1 / largAlvo, 1 / altAlvo);
    renderer.setRenderTarget(rtsBloom[0]);
    renderer.render(cenaPos, camPos);

    malhaPos.material = matBloomReduzir;
    for (let i = 1; i < qtdBloom; i++) {
      const ant = rtsBloom[i - 1];
      matBloomReduzir.uniforms.tEntrada.value = ant.texture;
      matBloomReduzir.uniforms.uTexel.value.set(1 / ant.width, 1 / ant.height);
      renderer.setRenderTarget(rtsBloom[i]);
      renderer.render(cenaPos, camPos);
    }

    // 3. Bloom: subida com filtro tenda e soma aditiva
    malhaPos.material = matBloomSubir;
    for (let i = qtdBloom - 1; i >= 1; i--) {
      const baixo = rtsBloom[i];
      const cima = rtsBloom[i - 1];
      matBloomSubir.uniforms.tEntrada.value = baixo.texture;
      matBloomSubir.uniforms.uTexel.value.set(1 / baixo.width, 1 / baixo.height);
      renderer.setRenderTarget(cima);
      renderer.render(cenaPos, camPos);
    }

    // 4. Raios de sol (god rays) em 1/4 de resolucao quando o sol esta a frente da camera
    let forcaRaios = 0;
    if (perfil.godRays && rtGodRays && rtCena.depthTexture) {
      camera.getWorldDirection(_camFrente);
      const cosFrente = _camFrente.dot(SOL_DIR);

      if (cosFrente > 0.04) {
        _posSolMundo.copy(camera.position).addScaledVector(SOL_DIR, 1000);
        _solNDC.copy(_posSolMundo).project(camera);

        const ux = _solNDC.x * 0.5 + 0.5;
        const uy = _solNDC.y * 0.5 + 0.5;
        const dxBorda = Math.max(0, -ux, ux - 1);
        const dyBorda = Math.max(0, -uy, uy - 1);
        const distBorda = Math.hypot(dxBorda, dyBorda);

        const fadeFrente = suavizar(0.05, 0.35, cosFrente);
        const fadeBorda = 1 - suavizar(0.0, 0.55, distBorda);
        const fadeClima = suavizar(1.3, 3.0, clima.fs);
        const intensidadeRaios = fadeFrente * fadeBorda * fadeClima;

        if (intensidadeRaios > 0.002) {
          matGodRays.uniforms.tDepth.value = rtCena.depthTexture;
          matGodRays.uniforms.uSolUV.value.set(ux, uy);
          matGodRays.uniforms.uSolCor.value.copy(clima.sol);
          matGodRays.uniforms.uForca.value = intensidadeRaios;
          matGodRays.uniforms.uAspecto.value = largAlvo / Math.max(1, altAlvo);

          malhaPos.material = matGodRays;
          renderer.setRenderTarget(rtGodRays);
          renderer.render(cenaPos, camPos);
          forcaRaios = 0.44;
        }
      }
    }

    // 5. Quadro final na tela cheia (tone mapping AgX, gradacao, efeitos, dither, sRGB)
    matFinal.uniforms.tCena.value = rtCena.texture;
    matFinal.uniforms.tBloom.value = rtsBloom[0].texture;
    matFinal.uniforms.tGodRays.value = rtGodRays ? rtGodRays.texture : rtsBloom[0].texture;
    matFinal.uniforms.uForcaBloom.value = qtdBloom <= 2 ? 0.22 : 0.26;
    matFinal.uniforms.uForcaGodRays.value = forcaRaios * 0.6;
    matFinal.uniforms.uDano.value = efDano;
    matFinal.uniforms.uVelocidade.value = efVel;
    matFinal.uniforms.uMagia.value = efMagia;

    malhaPos.material = matFinal;
    renderer.setRenderTarget(null);
    renderer.render(cenaPos, camPos);

    renderer.autoClear = autoClearAnterior;
  }

  function tamanho(w, h, escala) {
    const novaLarg = Math.max(1, Math.round(Number(w) || largLogica));
    const novaAlt = Math.max(1, Math.round(Number(h) || altLogica));
    const novaEscala = Number.isFinite(escala) && escala > 0
      ? escala
      : (renderer.getPixelRatio() || escalaAtual);

    largLogica = novaLarg;
    altLogica = novaAlt;
    escalaAtual = novaEscala;

    const novoAlvoW = Math.max(1, Math.round(largLogica * escalaAtual));
    const novoAlvoH = Math.max(1, Math.round(altLogica * escalaAtual));
    if (novoAlvoW === largAlvo && novoAlvoH === altAlvo) return;

    largAlvo = novoAlvoW;
    altAlvo = novoAlvoH;
    reconstruirAlvos(false);
  }

  function efeito(nome, forca = 1) {
    const f = limitar(Number.isFinite(forca) ? forca : 1, 0, 1);
    if (nome === 'dano') {
      if (f > efDano) efDano = f;
    } else if (nome === 'velocidade') {
      efVelAlvo = f;
    } else if (nome === 'magia') {
      if (f > efMagia) efMagia = f;
    }
  }

  function definirQualidade(novoNivel) {
    if (!PERFIS_QUALIDADE[novoNivel] || novoNivel === nivelQualidade) return;
    const anterior = perfil;
    nivelQualidade = novoNivel;
    perfil = PERFIS_QUALIDADE[novoNivel];

    const mudouCena = anterior.samples !== perfil.samples || anterior.godRays !== perfil.godRays;
    reconstruirAlvos(mudouCena);

    if (anterior.tamSombra !== perfil.tamSombra) {
      sol.shadow.mapSize.set(perfil.tamSombra, perfil.tamSombra);
      if (sol.shadow.map) {
        sol.shadow.map.dispose();
        sol.shadow.map = null;
        renderer.shadowMap.needsUpdate = true; // refaz ja no proximo quadro
      }
      sol.shadow.needsUpdate = true;
      renderer.shadowMap.needsUpdate = true;
    }
    sol.shadow.normalBias = perfil.normalBias;
  }

  return {
    sol,
    atualizar,
    pintar,
    tamanho,
    efeito,
    get qualidade() {
      return nivelQualidade;
    },
    set qualidade(v) {
      definirQualidade(v);
    },
  };
}
