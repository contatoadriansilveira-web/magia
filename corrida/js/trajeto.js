// Traçado da fase. s = metros percorridos; no mundo, z = -s. Usado pelo mundo e pelo jogo.
export const SEGS = [
  // a, b: início e fim; w: meia largura; muro: true = o jogador não sai pelas laterais
  { a: -14, b: 60, w: 5, muro: true },
  { a: 63, b: 86, w: 5, muro: true },
  // rio de chocolate (sem muro: caiu, voltou ao checkpoint)
  { a: 90, b: 98, w: 3 },
  { a: 102, b: 109, w: 3 },
  { a: 125, b: 134, w: 3.4 },
  // floresta encantada
  { a: 150, b: 190, w: 5.5, muro: true },
  { a: 193, b: 248, w: 5.5, muro: true },
  // perseguição do triceratops
  { a: 251, b: 275, w: 5, muro: true },
  { a: 278.2, b: 303, w: 5, muro: true },
  { a: 306.2, b: 330, w: 5, muro: true },
  // chegada
  { a: 334.5, b: 385, w: 7, muro: true },
];
export const RIO = { a: 84, b: 152 };          // zona do rio largo de chocolate
export const Y_CHOCOLATE = -2.6;               // nível do chocolate (em todos os buracos)
export const PERSEGUICAO = { a: 222, b: 334.5 };
export const S_META = 366;
const liso = (x) => x * x * (3 - 2 * x);
const faixa = (s, a, b) => liso(Math.min(1, Math.max(0, (s - a) / (b - a))));
// centro lateral da trilha
export function cx(s) {
  const dentro = faixa(s, 8, 40) * (1 - faixa(s, 76, 90)) + faixa(s, 152, 175) * (1 - faixa(s, 340, 360));
  return 3.2 * Math.sin(s * 0.055) * dentro;
}
// altura do chão da trilha (zero e plano no rio, no começo e no fim)
export function gy(s) {
  const dentro = faixa(s, 10, 30) * (1 - faixa(s, 70, 84)) + faixa(s, 154, 170) * (1 - faixa(s, 335, 345));
  return 0.7 * (1 + Math.sin(s * 0.085 - 1.2)) * dentro;
}
export function segEm(s) { return SEGS.find((g) => s >= g.a && s <= g.b) || null; }
