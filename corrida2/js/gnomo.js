// Gnomo guardião: cabeça 3D flutuante que acompanha o Valdirzinho enquanto o escudo está ativo.
// Tudo em geometria própria com cor por vértice (4 malhas, sem textura para baixar).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const PELE = new THREE.Color(0xf6b98c), CORADO = new THREE.Color(0xee7a66), SOMBRA_PELE = new THREE.Color(0xc9764f);
const FELTRO = new THREE.Color(0xe0247f), FELTRO_ESC = new THREE.Color(0x9c1257), FELTRO_CLARO = new THREE.Color(0xff5aa6);
const RENDA = new THREE.Color(0xfff1d8), RENDA_ESC = new THREE.Color(0xd9b78c);
const _c = new THREE.Color();

// Malha a partir de uma grade (u, v) -> posição e cor
function grade(nu, nv, ponto, inverter = false) {
  const pos = [], cor = [], idx = [], p = new THREE.Vector3();
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    ponto(i / nu, j / nv, p, _c);
    pos.push(p.x, p.y, p.z); cor.push(_c.r, _c.g, _c.b);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
    if (inverter) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cor, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
function pintar(g, cor) {
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([cor.r, cor.g, cor.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}
const tubo = (pts, r, cor, seg = 28, fechado = false, lados = 7) =>
  pintar(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, fechado), seg, r, lados, fechado), cor);
// Fecha a costura das grades circulares: iguala as normais da primeira e da última coluna
function costurar(g, nu, nv) {
  const n = g.attributes.normal, a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let j = 0; j <= nv; j++) {
    const i0 = j * (nu + 1), i1 = i0 + nu;
    a.fromBufferAttribute(n, i0); b.fromBufferAttribute(n, i1); a.add(b).normalize();
    n.setXYZ(i0, a.x, a.y, a.z); n.setXYZ(i1, a.x, a.y, a.z);
  }
  return g;
}

// ---------------------------------------------------------------- rosto
const BOSSAS = [
  [-0.62, -0.26, 0.74, 0.15, 0.42], [0.62, -0.26, 0.74, 0.15, 0.42], // bochechas
  [0, -0.36, 0.93, 0.1, 0.5],                                       // focinho
  [0, -0.8, 0.6, 0.07, 0.32],                                       // queixo
  [-0.3, 0.2, 0.93, -0.05, 0.24], [0.3, 0.2, 0.93, -0.05, 0.24],    // olhos
  [0, -0.04, 1, 0.075, 0.13],                                       // narizinho
].map(([x, y, z, amp, larg]) => ({ d: new THREE.Vector3(x, y, z).normalize(), amp, larg }));
function raioRosto(d) {
  let r = Math.pow(Math.pow(Math.abs(d.x) / 0.96, 2.35) + Math.pow(Math.abs(d.y) / 0.88, 2.35) + Math.pow(Math.abs(d.z) / 0.86, 2.35), -1 / 2.35);
  for (const b of BOSSAS) r += b.amp * Math.exp(-(d.distanceToSquared(b.d)) / (b.larg * b.larg));
  return r;
}
const _d = new THREE.Vector3();
function zRosto(x, y) { // z da frente do rosto em (x, y)
  let a = 0, b = 1.6;
  for (let i = 0; i < 22; i++) {
    const m = (a + b) / 2; _d.set(x, y, m); const l = _d.length();
    if (l < raioRosto(_d.divideScalar(l))) a = m; else b = m;
  }
  return a;
}
const noRosto = (x, y, fora = 0) => new THREE.Vector3(x, y, zRosto(x, y) + fora);

function cabeca() {
  const nu = 56, nv = 40;
  return costurar(grade(nu, nv, (u, v, p, c) => {
    const t = u * Math.PI * 2 + Math.PI, f = v * Math.PI;
    p.set(Math.sin(f) * Math.sin(t), Math.cos(f), Math.sin(f) * Math.cos(t));
    const r = raioRosto(p);
    const cor = Math.max(Math.exp(-p.distanceToSquared(BOSSAS[0].d) / 0.09), Math.exp(-p.distanceToSquared(BOSSAS[1].d) / 0.09));
    c.copy(PELE).lerp(CORADO, cor * 0.55 + Math.exp(-p.distanceToSquared(BOSSAS[6].d) / 0.02) * 0.3);
    c.lerp(SOMBRA_PELE, Math.max(0, -p.y - 0.55) * 0.9 + Math.max(0, p.y - 0.42) * 0.8);
    p.multiplyScalar(r);
  }, true), nu, nv);
}
const LB = 0.52; // meia largura da boca
const labioCima = (u) => -0.33 + 0.13 * u * u, labioBaixo = (u) => -0.33 + 0.13 * u * u - 0.27 * (1 - u * u);
function boca() {
  const partes = [];
  partes.push(grade(28, 8, (u, v, p, c) => {
    const k = u * 2 - 1, x = k * LB, y = labioBaixo(k) + (labioCima(k) - labioBaixo(k)) * v;
    p.copy(noRosto(x, y, 0.012)); c.set(0x4a0f14).lerp(new THREE.Color(0x1f0507), v);
  }));
  partes.push(grade(18, 6, (u, v, p, c) => { // língua
    const k = (u * 2 - 1), x = k * 0.27, base = labioBaixo(x / LB) + 0.012, alto = base + 0.125 * Math.sqrt(Math.max(0, 1 - k * k));
    p.copy(noRosto(x, base + (alto - base) * v, 0.02 + 0.03 * Math.sin(v * Math.PI) * (1 - k * k))); c.set(0xe8606a);
  }));
  partes.push(grade(20, 3, (u, v, p, c) => { // dentes de cima
    const k = (u * 2 - 1) * 0.8, x = k * LB, topo = labioCima(k), h = 0.062 * (1 - k * k * 1.1);
    p.copy(noRosto(x, topo - h * (1 - v), 0.022)); c.set(0xfff8ea);
  }));
  const linha = (f, fora) => Array.from({ length: 15 }, (_, i) => { const k = i / 7 - 1; return noRosto(k * LB, f(k), fora); });
  const labio = PELE.clone().lerp(CORADO, 0.26);
  partes.push(tubo(linha(labioCima, 0.006), 0.018, labio), tubo(linha(labioBaixo, 0.006), 0.024, labio));
  for (const l of [-1, 1]) { // covinhas
    const g = new THREE.SphereGeometry(0.034, 10, 8); g.translate(...noRosto(l * (LB + 0.005), -0.195, 0.006).toArray()); partes.push(pintar(g, labio));
  }
  return partes;
}
function orelha(l) {
  const nu = 22, nv = 18, eixo = new THREE.Vector3(0.8, 0.66, -0.12).normalize(), frente = new THREE.Vector3(-0.28, 0.05, 1).normalize();
  const lado = new THREE.Vector3().crossVectors(frente, eixo).normalize();
  return costurar(grade(nu, nv, (u, v, p, c) => {
    const a = u * Math.PI * 2, s = Math.sin(a), w = 0.36 * Math.pow(1 - v, 0.72) * (0.62 + 1.15 * v) + 0.004;
    const z = s > 0 ? w * (0.62 * s - 1.0 * s * s) : w * 0.6 * s;
    p.set(0.76, 0.0, -0.06).addScaledVector(eixo, v * 0.98).addScaledVector(lado, w * Math.cos(a)).addScaledVector(frente, z + v * v * 0.1);
    p.x *= l;
    c.copy(PELE).lerp(CORADO, s > 0 ? s * s * 0.62 : 0).lerp(SOMBRA_PELE, s > 0 ? s ** 6 * 0.35 : 0);
  }, l < 0), nu, nv);
}

// ---------------------------------------------------------------- gorro
const GORRO = [[0, 0.4, 0.97], [0, 0.62, 0.92], [0, 0.9, 0.79], [0.02, 1.2, 0.63], [0.07, 1.5, 0.48], [0.19, 1.78, 0.36], [0.4, 1.98, 0.28], [0.66, 2.0, 0.23], [0.84, 1.83, 0.195], [0.86, 1.6, 0.165], [0.74, 1.46, 0.13]];
const eixoGorro = new THREE.CatmullRomCurve3(GORRO.map(([x, y, r]) => new THREE.Vector3(x, y, r)), false, 'centripetal');
function gorro() {
  const nu = 40, nv = 54, q = new THREE.Vector3(), t = new THREE.Vector3();
  const corpo = costurar(grade(nu, nv, (u, v, p, c) => {
    const fim = Math.max(0, (v - 0.94) / 0.06), k = Math.min(1, v / 0.94), a = u * Math.PI * 2 + Math.PI;
    eixoGorro.getPoint(k, q); eixoGorro.getTangent(k, t); t.z = 0; t.normalize();
    const dobra = 1 + 0.022 * Math.sin(k * 34 + Math.sin(a * 2) * 1.4) * Math.sin(Math.min(1, k * 2.2) * Math.PI * 0.5) * (1 - fim);
    const r = q.z * dobra * Math.sqrt(Math.max(0, 1 - fim * fim)), av = fim * q.z;
    p.set(q.x + t.y * Math.sin(a) * r + t.x * av, q.y - t.x * Math.sin(a) * r + t.y * av, -0.04 + Math.cos(a) * r * 0.93);
    c.copy(FELTRO).lerp(FELTRO_ESC, Math.max(0, (1 - dobra) * 14) + (k < 0.1 ? (0.1 - k) * 3 : 0)).lerp(FELTRO_CLARO, Math.max(0, (dobra - 1) * 11) + k * 0.18);
  }), nu, nv);
  const aro = Array.from({ length: 32 }, (_, i) => { const a = i / 32 * Math.PI * 2; return new THREE.Vector3(Math.sin(a) * 0.985, 0.42 + 0.03 * Math.cos(a * 2), -0.04 + Math.cos(a) * 0.925); });
  return [corpo, tubo(aro, 0.075, FELTRO.clone().lerp(FELTRO_ESC, 0.35), 64, true)];
}
function noGorro(x, y, fora) {
  const q = new THREE.Vector3(); let a = 0, b = 0.6;
  for (let i = 0; i < 18; i++) { const m = (a + b) / 2; eixoGorro.getPoint(m, q); if (q.y < y) a = m; else b = m; }
  return new THREE.Vector3(x, y, -0.04 + 0.93 * Math.sqrt(Math.max(0.0001, q.z * q.z - (x - q.x) ** 2)) + fora);
}
function emblema() { // "F" com a espiral
  const ouro = new THREE.Color(0xffc94a), L = (pts, r) => tubo(pts.map(([x, y]) => noGorro(x, y, 0.022)), r, ouro, 22);
  const esp = Array.from({ length: 22 }, (_, i) => { const k = i / 21, a = -0.5 * Math.PI + k * Math.PI * 3.3, r = 0.205 * (1 - k * 0.8); return [-0.03 + Math.cos(a) * r, 1.27 + Math.sin(a) * r]; });
  return [
    L([[-0.06, 0.62], [-0.02, 0.82], [0, 0.98], [-0.03, 1.065]], 0.042), L(esp, 0.038),
    L([[-0.02, 0.97], [0.1, 0.985], [0.22, 0.96], [0.25, 0.9]], 0.034), L([[-0.04, 0.81], [0.08, 0.82], [0.16, 0.8]], 0.031),
    L([[-0.17, 0.615], [-0.06, 0.63], [0.06, 0.615]], 0.031),
  ];
}

// ---------------------------------------------------------------- gola de renda
function gola() {
  const partes = [], ouro = new THREE.Color(0xffc94a), bordas = [];
  for (const [y, r1, n, fase] of [[-0.8, 0.92, 13, 0], [-0.93, 0.72, 11, 1]]) {
    const f = (a, v) => { const r = 0.25 + (r1 - 0.25) * v; return new THREE.Vector3(Math.sin(a) * r, y - 0.1 * v * v + 0.085 * v * Math.sin(a * n + fase), Math.cos(a) * r * 0.9); };
    partes.push(grade(104, 5, (u, v, p, c) => { const a = u * Math.PI * 2; p.copy(f(a, v)); c.copy(RENDA).lerp(RENDA_ESC, (1 - v) * 0.7 + Math.max(0, -Math.sin(a * n + fase)) * 0.35); }, true));
    bordas.push(tubo(Array.from({ length: 104 }, (_, i) => f(i / 104 * Math.PI * 2, 1)), 0.02, ouro, 104, true, 4));
  }
  return { partes, bordas };
}

export function criarGnomo(altura = 0.98) {
  const grupo = new THREE.Group(), corpo = new THREE.Group();
  const g = gola();
  const malha = (geos, mat) => {
    const m = new THREE.Mesh(mergeGeometries(geos.map((x) => { x.deleteAttribute('uv'); return x; })), mat);
    m.castShadow = true; geos.forEach((x) => x.dispose()); return m;
  };
  const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  corpo.add(malha([cabeca(), orelha(-1), orelha(1), ...boca()], std({ roughness: 0.48, emissive: 0x5a2a18, emissiveIntensity: 0.35 })));
  corpo.add(malha([...gorro(), ...g.partes], std({ roughness: 0.92, side: THREE.DoubleSide, emissive: 0x4a0a28, emissiveIntensity: 0.35 })));
  corpo.add(malha([...emblema(), ...g.bordas], std({ roughness: 0.28, metalness: 0.75, emissive: 0x7a4a00, emissiveIntensity: 0.55 })));
  // olhos separados para piscar
  const olhos = [-1, 1].map((l) => {
    const e = new THREE.SphereGeometry(1, 20, 16); e.scale(0.118, 0.172, 0.07);
    const b1 = new THREE.SphereGeometry(0.036, 10, 8); b1.translate(-0.035, 0.07, 0.058);
    const b2 = new THREE.SphereGeometry(0.017, 8, 6); b2.translate(0.04, -0.06, 0.062);
    const m = malha([pintar(e, new THREE.Color(0x0b0706)), pintar(b1, new THREE.Color(6, 6, 6)), pintar(b2, new THREE.Color(3, 3, 3))], std({ roughness: 0.12 }));
    m.castShadow = false;
    m.position.copy(noRosto(l * 0.29, 0.13, 0.005)); m.rotation.y = l * 0.16;
    corpo.add(m); return m;
  });
  corpo.scale.setScalar(altura / 3.1);
  grupo.add(corpo); grupo.visible = false;

  let fase = 'fora', tFase = 0, giro = 0, piscar = 2, yaw = 0;
  const alvo = new THREE.Vector3(), ant = new THREE.Vector3();
  return {
    grupo, corpo,
    // ativo: escudo ligado; (x, y, z): ponto ao lado do ombro; camera: para mostrar o rosto
    atualizar(dt, tempo, ativo, x, y, z, camera) {
      if (ativo && fase !== 'dentro') { fase = 'dentro'; tFase = 0; grupo.visible = true; grupo.position.set(x, y + 0.5, z); }
      else if (!ativo && fase === 'dentro') { fase = 'saindo'; tFase = 0; }
      if (!grupo.visible) return;
      tFase += dt;
      ant.copy(grupo.position);
      alvo.set(x, y + Math.sin(tempo * 2.7) * 0.09, z);
      let esc = 1;
      if (fase === 'saindo') { // protegeu: dá uma pirueta, sobe e some
        const k = Math.min(1, tFase / 0.55);
        grupo.position.y += dt * 2.4; giro += dt * 22;
        esc = k < 0.3 ? 1 + k : 1.3 * (1 - (k - 0.3) / 0.7);
        if (k >= 1) { fase = 'fora'; grupo.visible = false; return; }
      } else {
        if (dt <= 0 || grupo.position.distanceTo(alvo) > 5) grupo.position.copy(alvo);
        else grupo.position.lerp(alvo, 1 - Math.exp(-dt * 11));
        const k = Math.min(1, tFase / 0.6), q = k - 1;
        esc = Math.max(0.01, 1 + 2.7 * q * q * q + 1.7 * q * q); // surge com mola
        giro = (1 - k) * (1 - k) * Math.PI * 4;
      }
      grupo.scale.setScalar(esc);
      // Rosto em três quartos para a câmera, inclinando com o movimento
      const paraCam = Math.atan2(camera.position.x - grupo.position.x, camera.position.z - grupo.position.z);
      const dir = Math.sign(camera.position.z - grupo.position.z) || 1;
      const quer = paraCam - 0.3 * dir + Math.sin(tempo * 1.3) * 0.16;
      let dif = (quer - yaw) % (Math.PI * 2); if (dif > Math.PI) dif -= Math.PI * 2; else if (dif < -Math.PI) dif += Math.PI * 2;
      yaw += dif * (dt > 0 ? 1 - Math.exp(-dt * 8) : 1);
      const vx = dt > 0 ? THREE.MathUtils.clamp((grupo.position.x - ant.x) / dt, -6, 6) : 0;
      corpo.rotation.set(0.1 + Math.sin(tempo * 2.7 + 0.8) * 0.05, yaw + giro, 0);
      grupo.rotation.z += (-vx * 0.045 + Math.sin(tempo * 1.9) * 0.05 - grupo.rotation.z) * Math.min(1, dt * 8);
      piscar -= dt; if (piscar < -0.14) piscar = 1.8 + Math.random() * 2.6;
      const ab = piscar < 0 ? Math.max(0.08, Math.abs(piscar + 0.07) / 0.07) : 1;
      olhos[0].scale.y = olhos[1].scale.y = ab;
    },
  };
}
