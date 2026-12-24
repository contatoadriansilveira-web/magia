// ============================================================================
// js/som.js - Áudio 100% sintetizado em WebAudio (sem arquivos externos)
// Músicas com agendador antecipado (0,2 s) e efeitos sonoros alegres.
// ============================================================================

let ctx = null;
let ganhoMestre = null;
let ganhoMusica = null;
let ganhoEfeitos = null;
let bufferRuido = null;

let estaMudo = false;
let musicaAtual = null;
let musicaDesejada = null;

// Agendador musical
const ANTECIPACAO = 0.2;
const INTERVALO_MS = 50;
let timerMusica = null;
let proximoTempo = 0;
let passoAtual = 0;

// Tabela rápida de frequências MIDI -> Hz
function midiHz(m) {
  return 440 * Math.pow(2, (m - 69) / 12);
}

// Cria 1 segundo de ruído branco reutilizável (sem alocar a cada efeito)
function criarBufferRuido(audioCtx) {
  const tam = audioCtx.sampleRate;
  const buf = audioCtx.createBuffer(1, tam, tam);
  const dados = buf.getChannelData(0);
  for (let i = 0; i < tam; i++) {
    dados[i] = Math.random() * 2 - 1;
  }
  return buf;
}

function pronto() {
  return ctx !== null && ctx.state === 'running';
}

// Inicia o contexto de áudio (deve ser chamado em gesto do usuário)
export function iniciar() {
  if (!ctx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    ctx = new AudioCtx();

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.12;

    ganhoMestre = ctx.createGain();
    ganhoMestre.gain.value = estaMudo ? 0 : 0.85;

    ganhoMusica = ctx.createGain();
    ganhoMusica.gain.value = 0.32;

    ganhoEfeitos = ctx.createGain();
    ganhoEfeitos.gain.value = 0.72;

    ganhoMusica.connect(ganhoMestre);
    ganhoEfeitos.connect(ganhoMestre);
    ganhoMestre.connect(compressor);
    compressor.connect(ctx.destination);

    bufferRuido = criarBufferRuido(ctx);
  }

  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }

  if (musicaDesejada && musicaAtual !== musicaDesejada) {
    iniciarTrilha(musicaDesejada);
  }
}

export function mudo(valor) {
  estaMudo = Boolean(valor);
  if (ctx && ganhoMestre) {
    const agora = ctx.currentTime;
    ganhoMestre.gain.cancelScheduledValues(agora);
    ganhoMestre.gain.setTargetAtTime(estaMudo ? 0 : 0.85, agora, 0.025);
  }
  return estaMudo;
}

// ============================================================================
// Instrumentos sintetizados para música
// ============================================================================

function tocarMarimba(tempo, midi, dur, vol) {
  if (!ctx) return;
  const freq = midiHz(midi);

  // Fundamental suave
  const osc1 = ctx.createOscillator();
  const g1 = ctx.createGain();
  osc1.type = 'sine';
  osc1.frequency.setValueAtTime(freq, tempo);
  g1.gain.setValueAtTime(0.0001, tempo);
  g1.gain.linearRampToValueAtTime(vol, tempo + 0.008);
  g1.gain.exponentialRampToValueAtTime(0.0001, tempo + dur);
  osc1.connect(g1);
  g1.connect(ganhoMusica);
  osc1.start(tempo);
  osc1.stop(tempo + dur + 0.02);

  // Harmônico de madeira (4x com decaimento rápido)
  const osc2 = ctx.createOscillator();
  const g2 = ctx.createGain();
  osc2.type = 'sine';
  osc2.frequency.setValueAtTime(freq * 4, tempo);
  g2.gain.setValueAtTime(0.0001, tempo);
  g2.gain.linearRampToValueAtTime(vol * 0.22, tempo + 0.004);
  g2.gain.exponentialRampToValueAtTime(0.0001, tempo + Math.min(0.06, dur * 0.4));
  osc2.connect(g2);
  g2.connect(ganhoMusica);
  osc2.start(tempo);
  osc2.stop(tempo + 0.08);
}

function tocarPizzicato(tempo, midi, dur, vol) {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const filtro = ctx.createBiquadFilter();
  const g = ctx.createGain();

  osc.type = 'triangle';
  osc.frequency.setValueAtTime(midiHz(midi), tempo);

  filtro.type = 'lowpass';
  filtro.frequency.setValueAtTime(900, tempo);
  filtro.frequency.exponentialRampToValueAtTime(260, tempo + dur);

  g.gain.setValueAtTime(0.0001, tempo);
  g.gain.linearRampToValueAtTime(vol, tempo + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, tempo + dur);

  osc.connect(filtro);
  filtro.connect(g);
  g.connect(ganhoMusica);
  osc.start(tempo);
  osc.stop(tempo + dur + 0.02);
}

function tocarMetais(tempo, midi, dur, vol) {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const filtro = ctx.createBiquadFilter();
  const g = ctx.createGain();

  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(midiHz(midi), tempo);

  filtro.type = 'lowpass';
  filtro.frequency.setValueAtTime(1800, tempo);
  filtro.frequency.exponentialRampToValueAtTime(650, tempo + dur);

  g.gain.setValueAtTime(0.0001, tempo);
  g.gain.linearRampToValueAtTime(vol, tempo + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, tempo + dur);

  osc.connect(filtro);
  filtro.connect(g);
  g.connect(ganhoMusica);
  osc.start(tempo);
  osc.stop(tempo + dur + 0.02);
}

function tocarBumbo(tempo, vol) {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(135, tempo);
  osc.frequency.exponentialRampToValueAtTime(48, tempo + 0.11);
  g.gain.setValueAtTime(vol, tempo);
  g.gain.exponentialRampToValueAtTime(0.0001, tempo + 0.13);
  osc.connect(g);
  g.connect(ganhoMusica);
  osc.start(tempo);
  osc.stop(tempo + 0.15);
}

function tocarChocalho(tempo, vol) {
  if (!ctx || !bufferRuido) return;
  const src = ctx.createBufferSource();
  src.buffer = bufferRuido;
  const filtro = ctx.createBiquadFilter();
  filtro.type = 'highpass';
  filtro.frequency.value = 5500;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, tempo);
  g.gain.exponentialRampToValueAtTime(0.0001, tempo + 0.04);
  src.connect(filtro);
  filtro.connect(g);
  g.connect(ganhoMusica);
  src.start(tempo);
  src.stop(tempo + 0.05);
}

function tocarCaixaBateria(tempo, vol) {
  if (!ctx || !bufferRuido) return;
  const src = ctx.createBufferSource();
  src.buffer = bufferRuido;
  const filtro = ctx.createBiquadFilter();
  filtro.type = 'bandpass';
  filtro.frequency.value = 1900;
  filtro.Q.value = 0.9;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, tempo);
  g.gain.exponentialRampToValueAtTime(0.0001, tempo + 0.09);
  src.connect(filtro);
  filtro.connect(g);
  g.connect(ganhoMusica);
  src.start(tempo);
  src.stop(tempo + 0.1);
}

// ============================================================================
// Partituras originais (0 = pausa; números = notas MIDI)
// ============================================================================

// 'parque': 16 compassos em 4/4 (8 colcheias por compasso = 128 passos), ~130 BPM
const PARQUE_MELODIA = [
  // Compassos 1-4 (Tema A: alegre e saltitante em Dó maior)
  72, 0, 76, 79, 76, 0, 72, 74,
  76, 0, 79, 81, 79, 0, 0,  0,
  77, 0, 76, 74, 72, 0, 74, 76,
  74, 0, 71, 67, 74, 0, 0,  0,
  // Compassos 5-8 (Tema A' com fechamento luminoso)
  72, 0, 76, 79, 84, 0, 81, 79,
  76, 0, 74, 72, 74, 0, 76, 0,
  77, 79, 81, 0, 79, 76, 74, 0,
  72, 0, 76, 79, 72, 0, 0,  0,
  // Compassos 9-12 (Tema B: passeio pelo bosque em Fá e Lá menor)
  81, 0, 81, 79, 77, 0, 76, 77,
  79, 0, 76, 72, 76, 0, 0,  0,
  77, 0, 74, 77, 79, 0, 76, 79,
  81, 0, 79, 76, 74, 0, 0,  0,
  // Compassos 13-16 (Tema C: subida festiva e retorno ao início)
  72, 74, 76, 0, 79, 0, 81, 0,
  84, 0, 81, 79, 76, 0, 74, 0,
  77, 0, 76, 74, 76, 0, 74, 71,
  72, 0, 79, 0, 72, 0, 0,  0,
];

// Baixo saltitante (1 nota por tempo = 64 passos, repete em 128 colcheias)
const PARQUE_BAIXO = [
  48, 55, 48, 55,  48, 55, 52, 55,  53, 57, 53, 57,  55, 50, 55, 50,
  48, 55, 52, 55,  57, 52, 57, 52,  53, 57, 55, 50,  48, 55, 48, 0,
  53, 60, 53, 60,  48, 55, 48, 55,  50, 57, 55, 59,  57, 52, 55, 50,
  48, 55, 52, 55,  53, 60, 52, 55,  50, 57, 55, 50,  48, 55, 48, 0,
];

// 'perseguicao': 8 compassos rápidos em Ré dórico (64 colcheias), ~165 BPM
const PERSEG_MELODIA = [
  62, 0, 65, 69, 67, 65, 62, 0,
  62, 65, 69, 0, 72, 71, 69, 0,
  67, 0, 69, 72, 74, 72, 69, 67,
  65, 67, 69, 65, 64, 0, 62, 0,
  74, 0, 72, 69, 71, 0, 69, 65,
  67, 69, 72, 74, 76, 0, 74, 0,
  72, 0, 69, 67, 65, 67, 69, 72,
  74, 0, 69, 65, 62, 0, 0,  0,
];

const PERSEG_BAIXO = [
  38, 45, 38, 45,  38, 45, 43, 45,
  43, 50, 43, 50,  41, 45, 40, 45,
  38, 45, 41, 45,  43, 50, 45, 52,
  41, 48, 43, 50,  38, 45, 38, 45,
];

// 'vitoria': fanfarra alegre de 8 compassos (64 colcheias), ~136 BPM
const VITORIA_MELODIA = [
  72, 0, 76, 0, 79, 0, 84, 0,
  83, 84, 86, 0, 84, 0, 0,  0,
  81, 0, 84, 0, 79, 0, 76, 0,
  74, 76, 77, 79, 76, 0, 0,  0,
  72, 76, 79, 84, 86, 0, 84, 81,
  79, 0, 84, 0, 88, 0, 0,  0,
  86, 84, 83, 81, 79, 0, 83, 0,
  84, 0, 84, 84, 84, 0, 0,  0,
];

const VITORIA_BAIXO = [
  48, 55, 52, 55,  55, 59, 48, 55,
  53, 57, 48, 52,  50, 55, 48, 55,
  48, 55, 53, 57,  48, 55, 52, 55,
  50, 57, 55, 59,  48, 55, 48, 0,
];

const TRILHAS = {
  parque: { bpm: 130, passos: 128 },
  perseguicao: { bpm: 165, passos: 64 },
  vitoria: { bpm: 136, passos: 64 },
};

function agendarPasso(tipo, passo, t) {
  const beatPar = passo % 2 === 0;
  const idxBaixo = passo >> 1;

  if (tipo === 'parque') {
    const nota = PARQUE_MELODIA[passo];
    if (nota) tocarMarimba(t, nota, 0.24, 0.26);

    if (beatPar) {
      const baixo = PARQUE_BAIXO[idxBaixo];
      if (baixo) tocarPizzicato(t, baixo, 0.28, 0.26);
    } else if (nota === 0 && passo % 4 === 3) {
      // Contratempo suave de acompanhamento
      const baixo = PARQUE_BAIXO[idxBaixo] || 48;
      tocarMarimba(t, baixo + 19, 0.12, 0.08);
    }

    // Percussão leve e saltitante
    const posCompasso = passo % 8;
    if (posCompasso === 0 || posCompasso === 4) tocarBumbo(t, 0.22);
    if (posCompasso === 2 || posCompasso === 6) tocarChocalho(t, 0.09);
    else if (posCompasso % 2 === 1) tocarChocalho(t, 0.045);
  } else if (tipo === 'perseguicao') {
    const nota = PERSEG_MELODIA[passo];
    if (nota) {
      tocarMetais(t, nota, 0.16, 0.19);
      tocarMarimba(t, nota + 12, 0.14, 0.11);
    }

    if (beatPar) {
      const baixo = PERSEG_BAIXO[idxBaixo];
      if (baixo) tocarPizzicato(t, baixo, 0.2, 0.34);
    }

    const posCompasso = passo % 8;
    if (posCompasso === 0 || posCompasso === 3 || posCompasso === 4) tocarBumbo(t, 0.32);
    if (posCompasso === 2 || posCompasso === 6) tocarCaixaBateria(t, 0.18);
    tocarChocalho(t, 0.065);
  } else if (tipo === 'vitoria') {
    const nota = VITORIA_MELODIA[passo];
    if (nota) {
      tocarMarimba(t, nota, 0.3, 0.26);
      tocarMetais(t, nota - 12, 0.26, 0.11);
    }

    if (beatPar) {
      const baixo = VITORIA_BAIXO[idxBaixo];
      if (baixo) tocarPizzicato(t, baixo, 0.3, 0.26);
    }

    const posCompasso = passo % 8;
    if (posCompasso === 0 || posCompasso === 4) tocarBumbo(t, 0.22);
    if (posCompasso === 2 || posCompasso === 6) tocarCaixaBateria(t, 0.1);
  }
}

function cicloAgendador() {
  if (!pronto() || !musicaAtual) return;
  const cfg = TRILHAS[musicaAtual];
  if (!cfg) return;

  const durPasso = 60 / cfg.bpm / 2; // colcheia
  const limite = ctx.currentTime + ANTECIPACAO;

  // Se ficou pausado em segundo plano, realinha sem disparar rajada
  if (proximoTempo < ctx.currentTime - 0.1) {
    proximoTempo = ctx.currentTime + 0.03;
  }

  while (proximoTempo < limite) {
    agendarPasso(musicaAtual, passoAtual, proximoTempo);
    proximoTempo += durPasso;
    passoAtual = (passoAtual + 1) % cfg.passos;
  }
}

function pararTrilha() {
  if (timerMusica !== null) {
    clearInterval(timerMusica);
    timerMusica = null;
  }
  musicaAtual = null;
}

function iniciarTrilha(tipo) {
  pararTrilha();
  if (!tipo || !TRILHAS[tipo]) return;
  musicaAtual = tipo;
  passoAtual = 0;
  proximoTempo = ctx.currentTime + 0.04;
  timerMusica = setInterval(cicloAgendador, INTERVALO_MS);
  cicloAgendador();
}

export function musica(tipo) {
  const normalizado = tipo && TRILHAS[tipo] ? tipo : null;
  musicaDesejada = normalizado;

  if (!normalizado) {
    pararTrilha();
    return;
  }

  if (!ctx) return;
  if (musicaAtual === normalizado && timerMusica !== null) return;
  iniciarTrilha(normalizado);
}

// ============================================================================
// Efeitos sonoros (nenhum quebra se iniciar() não foi chamado)
// ============================================================================

export function pulo() {
  if (!pronto()) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(260, t);
  osc.frequency.exponentialRampToValueAtTime(580, t + 0.13);
  g.gain.setValueAtTime(0.001, t);
  g.gain.linearRampToValueAtTime(0.28, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
  osc.connect(g);
  g.connect(ganhoEfeitos);
  osc.start(t);
  osc.stop(t + 0.18);
}

export function puloDuplo() {
  if (!pronto()) return;
  const t = ctx.currentTime;
  const notas = [440, 660, 880];
  notas.forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const inicio = t + i * 0.035;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, inicio);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.25, inicio + 0.09);
    g.gain.setValueAtTime(0.001, inicio);
    g.gain.linearRampToValueAtTime(0.22, inicio + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.11);
    osc.connect(g);
    g.connect(ganhoEfeitos);
    osc.start(inicio);
    osc.stop(inicio + 0.13);
  });
}

export function giro() {
  if (!pronto() || !bufferRuido) return;
  const t = ctx.currentTime;

  // Vento giratório filtrado
  const src = ctx.createBufferSource();
  src.buffer = bufferRuido;
  const filtro = ctx.createBiquadFilter();
  filtro.type = 'bandpass';
  filtro.Q.value = 3.2;
  filtro.frequency.setValueAtTime(420, t);
  filtro.frequency.exponentialRampToValueAtTime(1750, t + 0.14);
  filtro.frequency.exponentialRampToValueAtTime(520, t + 0.28);

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.001, t);
  g.gain.linearRampToValueAtTime(0.32, t + 0.04);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);

  src.connect(filtro);
  filtro.connect(g);
  g.connect(ganhoEfeitos);
  src.start(t);
  src.stop(t + 0.32);

  // Toque agudo de impulso
  const osc = ctx.createOscillator();
  const g2 = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(300, t);
  osc.frequency.exponentialRampToValueAtTime(760, t + 0.12);
  osc.frequency.exponentialRampToValueAtTime(360, t + 0.24);
  g2.gain.setValueAtTime(0.16, t);
  g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
  osc.connect(g2);
  g2.connect(ganhoEfeitos);
  osc.start(t);
  osc.stop(t + 0.26);
}

export function moeda(n = 0) {
  if (!pronto()) return;
  const t = ctx.currentTime;
  const passo = Math.max(0, Math.min(16, Number(n) || 0));
  const escala = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
  const semi = escala[passo % escala.length] + (passo >= escala.length ? 5 : 0);
  const base = midiHz(72 + Math.min(24, semi));

  [base, base * 1.5].forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const inicio = t + i * 0.045;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, inicio);
    g.gain.setValueAtTime(0.001, inicio);
    g.gain.linearRampToValueAtTime(0.24, inicio + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.16);
    osc.connect(g);
    g.connect(ganhoEfeitos);
    osc.start(inicio);
    osc.stop(inicio + 0.18);
  });
}

export function caixa() {
  if (!pronto() || !bufferRuido) return;
  const t = ctx.currentTime;

  // Estalo de madeira
  const src = ctx.createBufferSource();
  src.buffer = bufferRuido;
  const filtro = ctx.createBiquadFilter();
  filtro.type = 'bandpass';
  filtro.frequency.setValueAtTime(1100, t);
  filtro.Q.value = 1.2;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.38, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
  src.connect(filtro);
  filtro.connect(g);
  g.connect(ganhoEfeitos);
  src.start(t);
  src.stop(t + 0.16);

  // Pancada oca alegre
  const osc = ctx.createOscillator();
  const g2 = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(220, t);
  osc.frequency.exponentialRampToValueAtTime(85, t + 0.1);
  g2.gain.setValueAtTime(0.32, t);
  g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
  osc.connect(g2);
  g2.connect(ganhoEfeitos);
  osc.start(t);
  osc.stop(t + 0.14);
}

export function mola() {
  if (!pronto()) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const lfo = ctx.createOscillator();
  const lfoGanho = ctx.createGain();
  const g = ctx.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(180, t);
  osc.frequency.exponentialRampToValueAtTime(760, t + 0.34);

  lfo.type = 'sine';
  lfo.frequency.value = 26;
  lfoGanho.gain.value = 38;
  lfo.connect(lfoGanho);
  lfoGanho.connect(osc.frequency);

  g.gain.setValueAtTime(0.001, t);
  g.gain.linearRampToValueAtTime(0.3, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);

  osc.connect(g);
  g.connect(ganhoEfeitos);
  osc.start(t);
  lfo.start(t);
  osc.stop(t + 0.4);
  lfo.stop(t + 0.4);
}

export function dano() {
  if (!pronto()) return;
  const t = ctx.currentTime;
  // "Bóim" brincalhão de desenho animado
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'sawtooth';
  const filtro = ctx.createBiquadFilter();
  filtro.type = 'lowpass';
  filtro.frequency.value = 900;

  osc.frequency.setValueAtTime(340, t);
  osc.frequency.exponentialRampToValueAtTime(140, t + 0.24);
  g.gain.setValueAtTime(0.24, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);

  osc.connect(filtro);
  filtro.connect(g);
  g.connect(ganhoEfeitos);
  osc.start(t);
  osc.stop(t + 0.28);
}

export function queda() {
  if (!pronto()) return;
  const t = ctx.currentTime;
  // Apito cômico descendo
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(720, t);
  osc.frequency.exponentialRampToValueAtTime(170, t + 0.48);
  g.gain.setValueAtTime(0.001, t);
  g.gain.linearRampToValueAtTime(0.24, t + 0.03);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
  osc.connect(g);
  g.connect(ganhoEfeitos);
  osc.start(t);
  osc.stop(t + 0.52);
}

export function checkpoint() {
  if (!pronto()) return;
  const t = ctx.currentTime;
  const notas = [72, 76, 79, 84];
  notas.forEach((m, i) => {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const inicio = t + i * 0.065;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(midiHz(m), inicio);
    g.gain.setValueAtTime(0.001, inicio);
    g.gain.linearRampToValueAtTime(0.26, inicio + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.28);
    osc.connect(g);
    g.connect(ganhoEfeitos);
    osc.start(inicio);
    osc.stop(inicio + 0.3);
  });
}

export function escudo() {
  if (!pronto()) return;
  const t = ctx.currentTime;
  const notas = [69, 73, 76, 81, 88];
  notas.forEach((m, i) => {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const inicio = t + i * 0.05;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(midiHz(m), inicio);
    g.gain.setValueAtTime(0.001, inicio);
    g.gain.linearRampToValueAtTime(0.22, inicio + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.34);
    osc.connect(g);
    g.connect(ganhoEfeitos);
    osc.start(inicio);
    osc.stop(inicio + 0.36);
  });
}

export function rugido() {
  if (!pronto() || !bufferRuido) return;
  const t = ctx.currentTime;

  // Rugido grave e divertido de dinossauro
  const osc = ctx.createOscillator();
  const lfo = ctx.createOscillator();
  const lfoG = ctx.createGain();
  const filtro = ctx.createBiquadFilter();
  const g = ctx.createGain();

  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(145, t);
  osc.frequency.linearRampToValueAtTime(175, t + 0.14);
  osc.frequency.exponentialRampToValueAtTime(72, t + 0.65);

  lfo.frequency.value = 28;
  lfoG.gain.value = 18;
  lfo.connect(lfoG);
  lfoG.connect(osc.frequency);

  filtro.type = 'lowpass';
  filtro.frequency.setValueAtTime(620, t);
  filtro.frequency.exponentialRampToValueAtTime(240, t + 0.65);

  g.gain.setValueAtTime(0.001, t);
  g.gain.linearRampToValueAtTime(0.32, t + 0.06);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.68);

  osc.connect(filtro);
  filtro.connect(g);
  g.connect(ganhoEfeitos);
  osc.start(t);
  lfo.start(t);
  osc.stop(t + 0.7);
  lfo.stop(t + 0.7);

  // Sopro de ar junto
  const src = ctx.createBufferSource();
  src.buffer = bufferRuido;
  const fAr = ctx.createBiquadFilter();
  fAr.type = 'bandpass';
  fAr.frequency.value = 480;
  const gAr = ctx.createGain();
  gAr.gain.setValueAtTime(0.001, t);
  gAr.gain.linearRampToValueAtTime(0.18, t + 0.08);
  gAr.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
  src.connect(fAr);
  fAr.connect(gAr);
  gAr.connect(ganhoEfeitos);
  src.start(t);
  src.stop(t + 0.62);
}

export function pisada(vol = 0.5) {
  if (!pronto()) return;
  const v = Math.max(0.02, Math.min(1, Number(vol) || 0.5));
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(95, t);
  osc.frequency.exponentialRampToValueAtTime(36, t + 0.14);
  g.gain.setValueAtTime(0.36 * v, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
  osc.connect(g);
  g.connect(ganhoEfeitos);
  osc.start(t);
  osc.stop(t + 0.18);
}

export function splash() {
  if (!pronto() || !bufferRuido) return;
  const t = ctx.currentTime;

  // Espirro de chocolate
  const src = ctx.createBufferSource();
  src.buffer = bufferRuido;
  const filtro = ctx.createBiquadFilter();
  filtro.type = 'bandpass';
  filtro.frequency.setValueAtTime(950, t);
  filtro.frequency.exponentialRampToValueAtTime(320, t + 0.36);
  filtro.Q.value = 1.1;

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.001, t);
  g.gain.linearRampToValueAtTime(0.34, t + 0.025);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);

  src.connect(filtro);
  filtro.connect(g);
  g.connect(ganhoEfeitos);
  src.start(t);
  src.stop(t + 0.4);

  // Bolhas cremosas
  [210, 310, 260].forEach((f, i) => {
    const osc = ctx.createOscillator();
    const gb = ctx.createGain();
    const inicio = t + 0.04 + i * 0.07;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f, inicio);
    osc.frequency.exponentialRampToValueAtTime(f * 1.9, inicio + 0.07);
    gb.gain.setValueAtTime(0.16, inicio);
    gb.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.09);
    osc.connect(gb);
    gb.connect(ganhoEfeitos);
    osc.start(inicio);
    osc.stop(inicio + 0.11);
  });
}

export function vida() {
  if (!pronto()) return;
  const t = ctx.currentTime;
  const notas = [64, 67, 76, 72, 74, 79];
  notas.forEach((m, i) => {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const inicio = t + i * 0.075;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(midiHz(m), inicio);
    g.gain.setValueAtTime(0.001, inicio);
    g.gain.linearRampToValueAtTime(0.26, inicio + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.22);
    osc.connect(g);
    g.connect(ganhoEfeitos);
    osc.start(inicio);
    osc.stop(inicio + 0.24);
  });
}

export function clique() {
  if (!pronto()) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(640, t);
  osc.frequency.exponentialRampToValueAtTime(920, t + 0.045);
  g.gain.setValueAtTime(0.22, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
  osc.connect(g);
  g.connect(ganhoEfeitos);
  osc.start(t);
  osc.stop(t + 0.07);
}
