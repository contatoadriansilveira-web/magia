// Relevo e funções puras do terreno da Selva de Chocolate.
// Sem dependências além de trajeto.js (usado por mundo.js e marcos.js).

import { SEGS, RIO, cx, gy } from './trajeto.js';

export const S_MIN = -28;
export const S_MAX = 415;

// Gerador pseudoaleatório determinístico (Mulberry32)
export function criarRng(semente) {
  let a = semente >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function liso(x) {
  const c = x < 0 ? 0 : x > 1 ? 1 : x;
  return c * c * (3 - 2 * c);
}

export function faixa(s, a, b) {
  return liso((s - a) / (b - a));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Segmentos fora do rio largo, usados para interpolar a largura nos buracos comuns
export const SEGS_TERRA = SEGS.filter((g) => g.b <= RIO.a + 3 || g.a >= RIO.b - 3);

// Meia largura base da trilha ao longo de s (interpolada sobre buracos comuns)
export function larguraTrilhaBase(s) {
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
export function fatorRio(s) {
  return faixa(s, RIO.a, RIO.a + 3) * (1 - faixa(s, RIO.b - 3, RIO.b));
}

// Distância do centro cx(s) até o início do terreno lateral (fecha buracos e margem do rio)
export function bordaInterna(s) {
  return lerp(larguraTrilhaBase(s), 16.5, fatorRio(s));
}

// Clareiras suaves para cabana e dinossauros de fundo (mantém boa visibilidade a partir da pista)
const CLAREIRAS = [
  // Cabana de duende na entrada (s=45 direita)
  { s: 45, xOff: 12.2, rs: 9.0, rx: 6.5, yAlvo: 1.55 },
  // Território dos dinossauros (clareiras entre 18 e 26 m do centro)
  { s: 238, xOff: -21.0, rs: 12.0, rx: 8.5, yAlvo: 3.1 },
  { s: 262, xOff: 19.5, rs: 11.0, rx: 8.0, yAlvo: 2.8 },
  { s: 296, xOff: 22.0, rs: 12.0, rx: 8.5, yAlvo: 3.2 },
  { s: 318, xOff: -20.0, rs: 11.0, rx: 8.0, yAlvo: 2.9 },
];

// Altura determinística do terreno lateral (exata na emenda da trilha e subindo rápido em cânion)
export function alturaTerreno(s, x) {
  const c = cx(s);
  const fRio = fatorRio(s);
  const borda = bordaInterna(s);
  const dxCentro = x - c;
  const d = Math.max(0, Math.abs(dxCentro) - borda);
  const yBase = lerp(gy(s), -0.45, fRio);

  // Fora do rio, terreno sobe rápido formando encostas de selva fechada (sem gramado aberto).
  // Na margem do rio também sobe rápido formando barrancos para os paredões e cascatas.
  const fPraca = faixa(s, 344, 360);
  const ganhoEncosta = lerp(1.0, 0.72, fPraca);

  // Transição natural nos primeiros 2 m para não enterrar plantas de borda, depois sobe firme
  const rampaPerto = 0.55 * liso(d / 2.2);
  const rampaMedia = 5.4 * liso((d - 1.2) / 11.5) * ganhoEncosta;
  const rampaAlta = 0.34 * Math.max(0, d - 10.5) * ganhoEncosta;
  const subida = rampaPerto + rampaMedia + rampaAlta;

  // Ondulação orgânica multi-frequência (zero na emenda com a trilha para fechar sem frestas)
  const fatorOnda = liso(d / 4.5);
  const onda = (
    Math.sin(s * 0.09 + x * 0.115) * 0.85 +
    Math.cos(s * 0.046 - x * 0.074) * 0.72 +
    Math.sin(s * 0.19 + x * 0.08) * 0.28
  ) * fatorOnda;

  // Falésias elevadas atrás das cascatas do rio (s 118 esq, s 104 dir, s 143 dir)
  let morroCascata = 0;
  if (x < -12 && s > 94 && s < 144) {
    const ds = (s - 118) / 12.0;
    const dx = (x + 25.5) / 9.0;
    morroCascata += 9.5 * Math.exp(-(ds * ds + dx * dx));
  }
  if (x > 12 && s > 88 && s < 120) {
    const ds = (s - 104) / 8.5;
    const dx = (x - 23.0) / 7.5;
    morroCascata += 6.5 * Math.exp(-(ds * ds + dx * dx));
  }
  if (x > 12 && s > 128 && s < 158) {
    const ds = (s - 143) / 8.5;
    const dx = (x - 23.0) / 7.5;
    morroCascata += 7.0 * Math.exp(-(ds * ds + dx * dx));
  }

  // Elevação cercando o fundo da praça de chegada atrás da estátua e das duas cascatas
  let morroFundo = 0;
  if (s > 382) {
    morroFundo = 11.5 * faixa(s, 382, 412);
  }

  let y = yBase + subida + onda + morroCascata + morroFundo;

  // Acomoda suavemente as clareiras de cabana e dinossauros sem mexer na borda (d=0)
  if (d > 1.0) {
    const pesoBorda = liso((d - 1.0) / 3.0);
    for (let i = 0; i < CLAREIRAS.length; i++) {
      const cl = CLAREIRAS[i];
      const ds = (s - cl.s) / cl.rs;
      if (Math.abs(ds) > 2.2) continue;
      const dx = (dxCentro - cl.xOff) / cl.rx;
      if (Math.abs(dx) > 2.2) continue;
      const w = Math.exp(-(ds * ds + dx * dx)) * pesoBorda;
      y = lerp(y, yBase + cl.yAlvo + onda * 0.25, w * 0.85);
    }
  }

  return y;
}
