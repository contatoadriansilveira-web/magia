// ============================================================================
// js/hud.js
// Interface comercial: carregamento em barra de chocolate, título aberto,
// HUD leve com retrato, progresso da fase, combo, aviso de zona e fim.
// ============================================================================

import * as som from './som.js';

// Estado público dos controles de toque (y positivo = para frente)
export const toque = {
  x: 0,
  y: 0,
  pulo: false,
  giro: false,
};

// Constantes de animação e medição
const CIRCUNFERENCIA_ESCUDO = 2 * Math.PI * 38; // raio 38 no SVG 84x84
const DURACAO_CAIXAS_MS = 3000;
const DURACAO_COMBO_MS = 2800;
const INTERVALO_DICA_MS = 2800;

const DICAS_CARREGAMENTO = [
  'Pressione Espaço duas vezes no ar para fazer o pulo duplo.',
  'Use X ou clique na tela para girar e quebrar caixotes.',
  'O caixote rosa libera o Gnomo, que protege contra um dano.',
  'Caixotes azuis com seta lançam o Valdirzinho bem alto.',
  'A cada 50 bombons coletados você ganha uma vida extra.',
  'Na perseguição do Triceratops, salte sobre as toras e buracos.',
];

// Referências dos elementos do DOM
const el = {
  telaCarregando: document.getElementById('tela-carregando'),
  barraProgresso: document.getElementById('barra-progresso'),
  barraPreenchimento: document.getElementById('barra-preenchimento'),
  barraQuadrados: document.getElementById('barra-quadrados'),
  carregandoTexto: document.getElementById('carregando-texto'),
  carregandoPct: document.getElementById('carregando-pct'),
  carregandoDica: document.getElementById('carregando-dica'),

  telaTitulo: document.getElementById('tela-titulo'),
  btnJogar: document.getElementById('btn-jogar'),

  hudJogo: document.getElementById('hud-jogo'),
  retratoWrap: document.getElementById('hud-retrato-wrap'),
  retratoImg: document.getElementById('hud-retrato-img'),
  escudoArco: document.getElementById('escudo-anel-arco'),
  badgeEscudo: document.getElementById('badge-escudo'),
  hudVidas: document.getElementById('hud-vidas'),
  valVidasExtra: document.getElementById('val-vidas-extra'),

  trilhaProgresso: document.getElementById('trilha-progresso'),
  trilhaMarcos: document.getElementById('trilha-marcos'),
  trilhaCabecaWrap: document.getElementById('trilha-cabeca-wrap'),
  trilhaCabecaImg: document.getElementById('trilha-cabeca-img'),

  valBombons: document.getElementById('val-bombons'),
  hudCombo: document.getElementById('hud-combo'),
  valCombo: document.getElementById('val-combo'),
  hudCaixas: document.getElementById('hud-caixas'),
  valCaixas: document.getElementById('val-caixas'),

  hudAviso: document.getElementById('hud-aviso'),
  hudAvisoTexto: document.getElementById('hud-aviso-texto'),

  telaPausa: document.getElementById('tela-pausa'),
  btnContinuar: document.getElementById('btn-continuar'),
  btnReiniciar: document.getElementById('btn-reiniciar'),

  telaFim: document.getElementById('tela-fim'),
  fimEstrelas: document.getElementById('fim-estrelas'),
  fimMedalhaIcone: document.getElementById('fim-medalha-icone'),
  fimMedalhaNome: document.getElementById('fim-medalha-nome'),
  fimMedalhaFrase: document.getElementById('fim-medalha-frase'),
  fimBombons: document.getElementById('fim-bombons'),
  fimCaixas: document.getElementById('fim-caixas'),
  fimTempo: document.getElementById('fim-tempo'),
  fimQuedas: document.getElementById('fim-quedas'),
  btnRepetir: document.getElementById('btn-repetir'),

  telaFade: document.getElementById('tela-fade'),

  controlesToque: document.getElementById('controles-toque'),
  joyBase: document.getElementById('joy-base'),
  joyKnob: document.getElementById('joy-knob'),
  btnPular: document.getElementById('btn-pular'),
  btnGirar: document.getElementById('btn-girar'),
};

const coracoesEl = el.hudVidas ? Array.from(el.hudVidas.querySelectorAll('.coracao-item')) : [];
const marcosEl = el.trilhaMarcos ? Array.from(el.trilhaMarcos.querySelectorAll('.trilha-marco')) : [];
const estrelasEl = el.fimEstrelas ? Array.from(el.fimEstrelas.querySelectorAll('.estrela-slot')) : [];

// Estado interno da interface
let emJogo = false;
let pausado = false;
let dispositivoToque = detectarToque();
let ultimoBombons = null;
let ultimoCaixas = null;
let ultimoVidas = null;
let ultimoCombo = 0;

let timerAviso = null;
let timerCaixas = null;
let timerCombo = null;
let timerDicas = null;
let timerDicaTroca = null;
let indiceDica = 0;
let timerFade1 = null;
let timerFade2 = null;
let timersEstrelas = [];
let animFimId = null;

let cbJogar = null;
let cbContinuar = null;
let cbReiniciar = null;
let cbRepetir = null;

// ============================================================================
// Utilitários internos
// ============================================================================

function detectarToque() {
  return (
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0 ||
    (window.matchMedia && window.matchMedia('(pointer: coarse)').matches)
  );
}

function movimentoReduzido() {
  return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function limitar(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function configurarFallbackRetrato(img, container) {
  if (!img || !container) return;
  const marcarSemFoto = () => container.classList.add('sem-foto');
  const marcarComFoto = () => container.classList.remove('sem-foto');

  img.addEventListener('error', marcarSemFoto);
  img.addEventListener('load', () => {
    if (img.naturalWidth > 0) marcarComFoto();
    else marcarSemFoto();
  });

  if (img.complete) {
    if (img.naturalWidth === 0) marcarSemFoto();
    else marcarComFoto();
  }
}

configurarFallbackRetrato(el.retratoImg, el.retratoWrap);
configurarFallbackRetrato(el.trilhaCabecaImg, el.trilhaCabecaWrap);

function limparToque() {
  toque.x = 0;
  toque.y = 0;
  toque.pulo = false;
  toque.giro = false;
  if (el.joyKnob) el.joyKnob.style.transform = 'translate(0px, 0px)';
  if (el.btnPular) el.btnPular.classList.remove('ativo');
  if (el.btnGirar) el.btnGirar.classList.remove('ativo');
}

function atualizarVisibilidadeToque() {
  if (!el.controlesToque) return;
  const mostrar = dispositivoToque && emJogo && !pausado;
  el.controlesToque.classList.toggle('visivel', mostrar);
  if (!mostrar) {
    soltarJoystick();
    limparToque();
  }
}

function pulsarElemento(elemento) {
  if (!elemento) return;
  elemento.classList.remove('pulando');
  void elemento.offsetWidth;
  elemento.classList.add('pulando');
}

function formatarTempo(segundos) {
  const sTotal = Math.max(0, Math.floor(Number(segundos) || 0));
  const min = Math.floor(sTotal / 60);
  const seg = sTotal % 60;
  return `${String(min).padStart(2, '0')}:${String(seg).padStart(2, '0')}`;
}

function iniciarRotacaoDicas() {
  if (timerDicas !== null || !el.carregandoDica) return;
  el.carregandoDica.textContent = DICAS_CARREGAMENTO[indiceDica];
  el.carregandoDica.classList.add('visivel');

  timerDicas = setInterval(() => {
    if (!el.carregandoDica) return;
    el.carregandoDica.classList.remove('visivel');
    if (timerDicaTroca !== null) clearTimeout(timerDicaTroca);
    timerDicaTroca = setTimeout(() => {
      timerDicaTroca = null;
      indiceDica = (indiceDica + 1) % DICAS_CARREGAMENTO.length;
      if (el.carregandoDica) {
        el.carregandoDica.textContent = DICAS_CARREGAMENTO[indiceDica];
        el.carregandoDica.classList.add('visivel');
      }
    }, 240);
  }, INTERVALO_DICA_MS);
}

function pararRotacaoDicas() {
  if (timerDicas !== null) {
    clearInterval(timerDicas);
    timerDicas = null;
  }
  if (timerDicaTroca !== null) {
    clearTimeout(timerDicaTroca);
    timerDicaTroca = null;
  }
}

function limparTimersHUD() {
  if (timerCaixas !== null) {
    clearTimeout(timerCaixas);
    timerCaixas = null;
  }
  if (timerCombo !== null) {
    clearTimeout(timerCombo);
    timerCombo = null;
  }
  if (timerAviso !== null) {
    clearTimeout(timerAviso);
    timerAviso = null;
  }
  for (let i = 0; i < timersEstrelas.length; i++) {
    clearTimeout(timersEstrelas[i]);
  }
  timersEstrelas.length = 0;
}

function ocultarCombo() {
  ultimoCombo = 0;
  if (timerCombo !== null) {
    clearTimeout(timerCombo);
    timerCombo = null;
  }
  if (!el.hudCombo) return;
  el.hudCombo.classList.remove('ativo', 'pulando', 'combo-quente', 'combo-fogo');
  el.hudCombo.setAttribute('aria-hidden', 'true');
}

function ocultarCaixas() {
  if (timerCaixas !== null) {
    clearTimeout(timerCaixas);
    timerCaixas = null;
  }
  if (el.hudCaixas) el.hudCaixas.classList.remove('visivel');
}

function ehAvisoPerseguicao(texto) {
  const limpo = String(texto || '').toLowerCase();
  if (/caiu no chocolate|salvo|protegeu|vida|completa|semente/.test(limpo)) {
    return false;
  }
  return /corre|triceratops|persegui|cuidado|perigo|foge/.test(limpo);
}

function svgMedalha(nivel) {
  const paletas = {
    ouro: {
      principal: '#ffd036',
      claro: '#fff6be',
      escuro: '#c96f08',
      fita: '#c83226',
      estrela: '#fff8df',
    },
    prata: {
      principal: '#dde5f0',
      claro: '#ffffff',
      escuro: '#8f9eb3',
      fita: '#2a66c9',
      estrela: '#fff8df',
    },
    bronze: {
      principal: '#d9884a',
      claro: '#f8be8c',
      escuro: '#8f4a19',
      fita: '#2d8a4e',
      estrela: '#fff8df',
    },
  };
  const c = paletas[nivel] || paletas.bronze;
  return `
    <svg viewBox="0 0 80 80" aria-hidden="true">
      <path d="M24 6 L36 34 L26 36 L14 10 Z" fill="${c.fita}" stroke="#3a1909" stroke-width="3" stroke-linejoin="round"/>
      <path d="M56 6 L44 34 L54 36 L66 10 Z" fill="${c.fita}" stroke="#3a1909" stroke-width="3" stroke-linejoin="round"/>
      <circle cx="40" cy="48" r="24" fill="${c.principal}" stroke="#3a1909" stroke-width="3.5"/>
      <circle cx="40" cy="48" r="18" fill="${c.escuro}" opacity="0.32"/>
      <circle cx="40" cy="48" r="17" fill="${c.principal}" stroke="#3a1909" stroke-width="2"/>
      <path d="M40 34 L43.8 42.5 L53 43.4 L46 49.6 L48 58.6 L40 54 L32 58.6 L34 49.6 L27 43.4 L36.2 42.5 Z" fill="${c.estrela}" stroke="#3a1909" stroke-width="2.2" stroke-linejoin="round"/>
      <ellipse cx="31" cy="38" rx="4" ry="2.2" transform="rotate(-35 31 38)" fill="${c.claro}" opacity="0.85"/>
    </svg>
  `;
}

function calcularMedalha(bombons, totalBombons, caixas, totalCaixas) {
  const pctB = totalBombons > 0 ? bombons / totalBombons : 1;
  const pctC = totalCaixas > 0 ? caixas / totalCaixas : 1;
  const media = (pctB + pctC) * 0.5;

  if (pctC >= 0.85 && pctB >= 0.8) {
    return {
      nivel: 'ouro',
      estrelas: 3,
      nome: 'MEDALHA DE OURO',
      frase: 'Você brilhou pela Terra Mágica inteira!',
    };
  }
  if (media >= 0.55 || pctC >= 0.6 || pctB >= 0.65) {
    return {
      nivel: 'prata',
      estrelas: 2,
      nome: 'MEDALHA DE PRATA',
      frase: 'Mandou super bem na corrida de chocolate!',
    };
  }
  return {
    nivel: 'bronze',
    estrelas: 1,
    nome: 'MEDALHA DE BRONZE',
    frase: 'Chegada garantida! Tente pegar mais bombons!',
  };
}

// ============================================================================
// Eventos dos botões da interface
// ============================================================================

if (el.btnJogar) {
  el.btnJogar.addEventListener('click', () => {
    som.iniciar();
    som.clique();
    if (typeof cbJogar === 'function') cbJogar();
  });
}

if (el.btnContinuar) {
  el.btnContinuar.addEventListener('click', () => {
    som.iniciar();
    som.clique();
    if (typeof cbContinuar === 'function') cbContinuar();
  });
}

if (el.btnReiniciar) {
  el.btnReiniciar.addEventListener('click', () => {
    som.iniciar();
    som.clique();
    if (typeof cbReiniciar === 'function') cbReiniciar();
  });
}

if (el.btnRepetir) {
  el.btnRepetir.addEventListener('click', () => {
    som.iniciar();
    som.clique();
    if (typeof cbRepetir === 'function') cbRepetir();
  });
}

// ============================================================================
// Controles virtuais de toque (multi-touch com Pointer Events)
// ============================================================================

window.addEventListener(
  'touchstart',
  () => {
    if (!dispositivoToque) {
      dispositivoToque = true;
      atualizarVisibilidadeToque();
    }
  },
  { passive: true }
);

// Direcional flutuante: nasce onde o dedo encosta (metade esquerda) e acompanha se ele passar do limite
let soltarJoystick = () => {};
function configurarJoystick() {
  const zona = document.getElementById('joy-zona');
  if (!zona || !el.joyBase || !el.joyKnob) return;
  let idAtivo = null;
  let cx = 0;
  let cy = 0;
  let raio = 42;

  function mover(x, y) {
    let dx = x - cx;
    let dy = y - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > raio) {
      const sobra = (dist - raio) / dist;
      cx += dx * sobra;
      cy += dy * sobra;
      dx = x - cx;
      dy = y - cy;
    }
    el.joyBase.style.left = `${cx.toFixed(1)}px`;
    el.joyBase.style.top = `${cy.toFixed(1)}px`;
    el.joyKnob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
    const parado = Math.hypot(dx, dy) < raio * 0.12;
    toque.x = parado ? 0 : dx / raio;
    toque.y = parado ? 0 : -dy / raio; // positivo = para cima na tela
  }

  soltarJoystick = () => {
    idAtivo = null;
    toque.x = 0;
    toque.y = 0;
    el.joyBase.classList.remove('ativo');
    el.joyBase.style.left = '';
    el.joyBase.style.top = '';
    el.joyKnob.style.transform = '';
  };
  const encerrar = (e) => { if (e.pointerId === idAtivo) soltarJoystick(); };

  zona.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') { // notebook com tela de toque: clique continua girando
      toque.giro = true;
      setTimeout(() => { toque.giro = false; }, 90);
      return;
    }
    if (idAtivo !== null) return;
    e.preventDefault();
    som.iniciar();
    idAtivo = e.pointerId;
    try { zona.setPointerCapture(e.pointerId); } catch { /* ponteiro ja solto */ }
    const tam = el.joyBase.offsetWidth;
    raio = Math.max(26, tam * 0.36);
    // nasce inteiro dentro da tela
    const m = tam * 0.5 + 6;
    cx = Math.max(m, e.clientX);
    cy = Math.min(window.innerHeight - m, Math.max(m, e.clientY));
    el.joyBase.classList.add('ativo');
    mover(cx, cy);
  });
  zona.addEventListener('pointermove', (e) => {
    if (e.pointerId !== idAtivo) return;
    e.preventDefault();
    mover(e.clientX, e.clientY);
  });
  zona.addEventListener('pointerup', encerrar);
  zona.addEventListener('pointercancel', encerrar);
  zona.addEventListener('lostpointercapture', encerrar);
}

function configurarBotaoToque(botao, campo) {
  if (!botao) return;
  let idAtivo = null;

  function soltar(e) {
    if (e.pointerId !== idAtivo) return;
    idAtivo = null;
    toque[campo] = false;
    botao.classList.remove('ativo');
  }

  botao.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    som.iniciar();
    idAtivo = e.pointerId;
    botao.setPointerCapture(e.pointerId);
    toque[campo] = true;
    botao.classList.add('ativo');
  });

  botao.addEventListener('pointerup', soltar);
  botao.addEventListener('pointercancel', soltar);
  botao.addEventListener('lostpointercapture', soltar);
}

configurarJoystick();
configurarBotaoToque(el.btnPular, 'pulo');
configurarBotaoToque(el.btnGirar, 'giro');

// ============================================================================
// API pública: hud
// ============================================================================

export const hud = {
  carregando(p) {
    emJogo = false;
    pausado = false;
    const pct = limitar(Number(p) || 0, 0, 1);
    const inteiro = Math.round(pct * 100);

    el.telaCarregando.classList.add('visivel');
    el.telaTitulo.classList.remove('visivel');
    el.hudJogo.classList.remove('visivel');
    el.telaPausa.classList.remove('visivel');
    el.telaFim.classList.remove('visivel');
    ocultarCombo();
    ocultarCaixas();
    atualizarVisibilidadeToque();
    iniciarRotacaoDicas();

    const desloc = ((1 - pct) * 100).toFixed(2);
    if (el.barraPreenchimento) {
      el.barraPreenchimento.style.transform = `translateX(-${desloc}%)`;
    }
    if (el.barraQuadrados) {
      el.barraQuadrados.style.transform = `translateX(${desloc}%)`;
    }
    if (el.barraProgresso) {
      el.barraProgresso.setAttribute('aria-valuenow', String(inteiro));
    }
    if (el.carregandoPct) {
      el.carregandoPct.textContent = `${inteiro}%`;
    }
    if (el.carregandoTexto) {
      el.carregandoTexto.textContent =
        inteiro >= 100 ? 'Tudo pronto na Terra Mágica!' : 'Preparando a Terra Mágica...';
    }
  },

  titulo(aoJogar) {
    emJogo = false;
    pausado = false;
    cbJogar = aoJogar || null;
    pararRotacaoDicas();
    limparTimersHUD();
    ocultarCombo();
    ocultarCaixas();

    if (animFimId !== null) {
      cancelAnimationFrame(animFimId);
      animFimId = null;
    }

    el.telaCarregando.classList.remove('visivel');
    el.hudJogo.classList.remove('visivel');
    el.telaPausa.classList.remove('visivel');
    el.telaFim.classList.remove('visivel');
    el.telaTitulo.classList.add('visivel');
    atualizarVisibilidadeToque();

    if (el.btnJogar) el.btnJogar.focus({ preventScroll: true });
  },

  jogo() {
    emJogo = true;
    pausado = false;
    pararRotacaoDicas();
    ocultarCombo();

    if (animFimId !== null) {
      cancelAnimationFrame(animFimId);
      animFimId = null;
    }

    el.telaCarregando.classList.remove('visivel');
    el.telaTitulo.classList.remove('visivel');
    el.telaPausa.classList.remove('visivel');
    el.telaFim.classList.remove('visivel');
    el.hudJogo.classList.add('visivel');
    atualizarVisibilidadeToque();
  },

  bombons(n) {
    const val = Math.max(0, Math.floor(Number(n) || 0));
    if (el.valBombons) {
      el.valBombons.textContent = String(val);
      if (ultimoBombons !== null && ultimoBombons !== val && val > 0) {
        pulsarElemento(el.valBombons);
      }
    }
    ultimoBombons = val;
  },

  caixas(n, total) {
    const atual = Math.max(0, Math.floor(Number(n) || 0));
    const tot = Math.max(0, Math.floor(Number(total) || 0));
    if (el.valCaixas) {
      el.valCaixas.textContent = `${atual}/${tot}`;
    }

    const mudou = ultimoCaixas !== null && ultimoCaixas !== atual;
    ultimoCaixas = atual;

    if (!el.hudCaixas) return;

    // Mostra o contador de caixas por 3 s quando muda em jogo e depois recolhe
    if (mudou && emJogo && atual > 0) {
      el.hudCaixas.classList.add('visivel');
      pulsarElemento(el.valCaixas);

      if (timerCaixas !== null) clearTimeout(timerCaixas);
      timerCaixas = setTimeout(() => {
        timerCaixas = null;
        if (el.hudCaixas) el.hudCaixas.classList.remove('visivel');
      }, DURACAO_CAIXAS_MS);
    } else if (atual === 0) {
      ocultarCaixas();
    }
  },

  vidas(n) {
    const val = Math.max(0, Math.floor(Number(n) || 0));
    const cheios = Math.min(coracoesEl.length, val);

    for (let i = 0; i < coracoesEl.length; i++) {
      const item = coracoesEl[i];
      const estavaCheio = item.classList.contains('cheio');
      const agoraCheio = i < cheios;
      item.classList.toggle('cheio', agoraCheio);
      item.classList.toggle('vazio', !agoraCheio);
      if (ultimoVidas !== null && estavaCheio !== agoraCheio) {
        pulsarElemento(item);
      }
    }

    if (el.valVidasExtra) {
      const extra = val - coracoesEl.length;
      if (extra > 0) {
        el.valVidasExtra.textContent = `+${extra}`;
        el.valVidasExtra.classList.add('visivel');
        el.valVidasExtra.setAttribute('aria-hidden', 'false');
        if (ultimoVidas !== null && ultimoVidas !== val) {
          pulsarElemento(el.valVidasExtra);
        }
      } else {
        el.valVidasExtra.textContent = '';
        el.valVidasExtra.classList.remove('visivel');
        el.valVidasExtra.setAttribute('aria-hidden', 'true');
      }
    }

    if (el.hudVidas) {
      el.hudVidas.setAttribute('aria-label', `${val} vidas restantes`);
    }
    ultimoVidas = val;
  },

  escudo(ativo) {
    let nivel = 0;
    if (typeof ativo === 'number') {
      nivel = limitar(ativo, 0, 1);
    } else {
      nivel = ativo ? 1 : 0;
    }

    const ligado = nivel > 0.001;
    if (el.retratoWrap) {
      el.retratoWrap.classList.toggle('com-escudo', ligado);
    }
    if (el.badgeEscudo) {
      el.badgeEscudo.classList.toggle('ativo', ligado);
    }
    if (el.escudoArco) {
      const offset = CIRCUNFERENCIA_ESCUDO * (1 - nivel);
      el.escudoArco.style.strokeDasharray = `${CIRCUNFERENCIA_ESCUDO.toFixed(2)}`;
      el.escudoArco.style.strokeDashoffset = `${offset.toFixed(2)}`;
    }
  },

  progresso(p) {
    const frac = limitar(Number(p) || 0, 0, 1);
    if (el.trilhaProgresso) {
      el.trilhaProgresso.style.setProperty('--prog', frac.toFixed(4));
      el.trilhaProgresso.setAttribute('aria-valuenow', String(Math.round(frac * 100)));
    }
    for (let i = 0; i < marcosEl.length; i++) {
      const marco = marcosEl[i];
      const pos = Number(marco.dataset.pos) || 0;
      marco.classList.toggle('alcancado', frac + 0.005 >= pos);
    }
  },

  combo(n) {
    const val = Math.max(0, Math.floor(Number(n) || 0));
    if (val < 2) {
      ocultarCombo();
      return;
    }

    if (!el.hudCombo || !el.valCombo) return;
    el.valCombo.textContent = `x${val}`;
    el.hudCombo.classList.add('ativo');
    el.hudCombo.classList.toggle('combo-quente', val >= 5 && val < 9);
    el.hudCombo.classList.toggle('combo-fogo', val >= 9);
    el.hudCombo.setAttribute('aria-hidden', 'false');

    if (val !== ultimoCombo) {
      pulsarElemento(el.hudCombo);
    }
    ultimoCombo = val;

    if (timerCombo !== null) clearTimeout(timerCombo);
    timerCombo = setTimeout(() => {
      timerCombo = null;
      ocultarCombo();
    }, DURACAO_COMBO_MS);
  },

  aviso(texto, seg = 2.5) {
    if (timerAviso !== null) {
      clearTimeout(timerAviso);
      timerAviso = null;
    }
    if (!el.hudAviso || !el.hudAvisoTexto) return;

    if (!texto) {
      el.hudAviso.classList.remove('visivel', 'aviso-perseguicao');
      return;
    }

    const msg = String(texto);
    const alerta = ehAvisoPerseguicao(msg);

    // Reinicia a entrada por máscara quando surge um aviso novo
    el.hudAviso.classList.remove('visivel', 'aviso-perseguicao');
    void el.hudAviso.offsetWidth;

    el.hudAvisoTexto.textContent = msg;
    el.hudAviso.classList.toggle('aviso-perseguicao', alerta);
    el.hudAviso.classList.add('visivel');

    const durMs = Math.max(600, (Number(seg) || 2.5) * 1000);
    timerAviso = setTimeout(() => {
      timerAviso = null;
      if (el.hudAviso) {
        el.hudAviso.classList.remove('visivel', 'aviso-perseguicao');
      }
    }, durMs);
  },

  // Botoes de angulo de camera na pausa
  cameras(lista, atual, aoEscolher) {
    const caixa = document.getElementById('cam-opcoes');
    if (!caixa) return;
    caixa.replaceChildren(...lista.map((c) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cam-opcao';
      b.textContent = c.nome;
      b.setAttribute('aria-pressed', String(c.id === atual));
      b.addEventListener('click', () => {
        som.clique();
        aoEscolher(c.id);
        for (const o of caixa.children) o.setAttribute('aria-pressed', String(o === b));
      });
      return b;
    }));
  },

  aoPausar(cb) {
    const b = document.getElementById('btn-pausa');
    if (b) b.addEventListener('click', () => { som.clique(); cb(); });
  },

  pausa(ativo, callbacks = {}) {
    pausado = Boolean(ativo);
    if (pausado) {
      cbContinuar = callbacks && callbacks.continuar ? callbacks.continuar : null;
      cbReiniciar = callbacks && callbacks.reiniciar ? callbacks.reiniciar : null;
      el.telaPausa.classList.add('visivel');
      if (el.btnContinuar) el.btnContinuar.focus({ preventScroll: true });
    } else {
      el.telaPausa.classList.remove('visivel');
    }
    atualizarVisibilidadeToque();
  },

  fim(dados, aoRepetir) {
    emJogo = false;
    pausado = false;
    cbRepetir = aoRepetir || null;
    limparTimersHUD();
    ocultarCombo();
    ocultarCaixas();

    const bombons = Math.max(0, Math.floor(Number(dados?.bombons) || 0));
    const totalBombons = Math.max(0, Math.floor(Number(dados?.totalBombons) || 0));
    const caixas = Math.max(0, Math.floor(Number(dados?.caixas) || 0));
    const totalCaixas = Math.max(0, Math.floor(Number(dados?.totalCaixas) || 0));
    const tempo = Math.max(0, Number(dados?.tempo) || 0);
    const quedas = Math.max(0, Math.floor(Number(dados?.quedas) || 0));

    el.hudJogo.classList.remove('visivel');
    el.telaPausa.classList.remove('visivel');
    el.hudAviso.classList.remove('visivel', 'aviso-perseguicao');
    atualizarVisibilidadeToque();

    const medalha = calcularMedalha(bombons, totalBombons, caixas, totalCaixas);
    el.fimMedalhaIcone.innerHTML = svgMedalha(medalha.nivel);
    el.fimMedalhaNome.textContent = medalha.nome;
    el.fimMedalhaFrase.textContent = medalha.frase;

    // Prepara as três estrelas que caem e batem em sequência
    for (let i = 0; i < estrelasEl.length; i++) {
      const slot = estrelasEl[i];
      slot.classList.remove('conquistada', 'apagada');
      if (i >= medalha.estrelas) {
        slot.classList.add('apagada');
      }
    }

    el.telaFim.classList.add('visivel');
    if (el.btnRepetir) el.btnRepetir.focus({ preventScroll: true });

    const reduzido = movimentoReduzido();
    for (let i = 0; i < medalha.estrelas && i < estrelasEl.length; i++) {
      const slot = estrelasEl[i];
      if (reduzido) {
        slot.classList.add('conquistada');
      } else {
        const atraso = 160 + i * 190;
        const tid = setTimeout(() => {
          slot.classList.add('conquistada');
        }, atraso);
        timersEstrelas.push(tid);
      }
    }

    // Contagem rápida dos números
    if (animFimId !== null) cancelAnimationFrame(animFimId);
    if (reduzido) {
      el.fimBombons.textContent = `${bombons} / ${totalBombons}`;
      el.fimCaixas.textContent = `${caixas} / ${totalCaixas}`;
      el.fimTempo.textContent = formatarTempo(tempo);
      el.fimQuedas.textContent = String(quedas);
      return;
    }

    const inicio = performance.now();
    const duracao = 650;

    function animar(agora) {
      const t = limitar((agora - inicio) / duracao, 0, 1);
      const suave = 1 - Math.pow(1 - t, 3);

      el.fimBombons.textContent = `${Math.round(bombons * suave)} / ${totalBombons}`;
      el.fimCaixas.textContent = `${Math.round(caixas * suave)} / ${totalCaixas}`;
      el.fimTempo.textContent = formatarTempo(tempo * suave);
      el.fimQuedas.textContent = String(Math.round(quedas * suave));

      if (t < 1) {
        animFimId = requestAnimationFrame(animar);
      } else {
        animFimId = null;
      }
    }
    animFimId = requestAnimationFrame(animar);
  },

  fade(aoEscurecer) {
    if (timerFade1 !== null) {
      clearTimeout(timerFade1);
      timerFade1 = null;
    }
    if (timerFade2 !== null) {
      clearTimeout(timerFade2);
      timerFade2 = null;
    }

    el.telaFade.classList.add('escuro');

    timerFade1 = setTimeout(() => {
      timerFade1 = null;
      try {
        if (typeof aoEscurecer === 'function') aoEscurecer();
      } finally {
        timerFade2 = setTimeout(() => {
          timerFade2 = null;
          el.telaFade.classList.remove('escuro');
        }, 90);
      }
    }, 250);
  },
};
