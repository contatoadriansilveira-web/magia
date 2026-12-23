// ============================================================================
// js/hud.js - Interface, telas, placar animado, fade e controles de toque
// ============================================================================

import * as som from './som.js';

// Estado público dos controles de toque (y positivo = para frente)
export const toque = {
  x: 0,
  y: 0,
  pulo: false,
  giro: false,
};

// Referências dos elementos do DOM
const el = {
  telaCarregando: document.getElementById('tela-carregando'),
  barraProgresso: document.getElementById('barra-progresso'),
  barraPreenchimento: document.getElementById('barra-preenchimento'),
  carregandoTexto: document.getElementById('carregando-texto'),

  telaTitulo: document.getElementById('tela-titulo'),
  btnJogar: document.getElementById('btn-jogar'),

  hudJogo: document.getElementById('hud-jogo'),
  valBombons: document.getElementById('val-bombons'),
  valCaixas: document.getElementById('val-caixas'),
  valVidas: document.getElementById('val-vidas'),
  badgeEscudo: document.getElementById('badge-escudo'),
  hudAviso: document.getElementById('hud-aviso'),

  telaPausa: document.getElementById('tela-pausa'),
  btnContinuar: document.getElementById('btn-continuar'),
  btnReiniciar: document.getElementById('btn-reiniciar'),

  telaFim: document.getElementById('tela-fim'),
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

// Estado interno da interface
let emJogo = false;
let pausado = false;
let dispositivoToque = detectarToque();
let ultimoBombons = null;
let ultimoCaixas = null;
let ultimoVidas = null;

let timerAviso = null;
let timerFade1 = null;
let timerFade2 = null;
let animFimId = null;

let cbJogar = null;
let cbContinuar = null;
let cbReiniciar = null;
let cbRepetir = null;

function detectarToque() {
  return (
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0 ||
    (window.matchMedia && window.matchMedia('(pointer: coarse)').matches)
  );
}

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
  if (!mostrar) limparToque();
}

function pulsarNumero(elemento) {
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

function svgMedalha(nivel) {
  const paletas = {
    ouro: {
      principal: '#ffd23f',
      claro: '#fff1a6',
      escuro: '#d48b0c',
      fita: '#1f56c3',
      estrela: '#fff6e0',
    },
    prata: {
      principal: '#dce4ef',
      claro: '#ffffff',
      escuro: '#98a7bc',
      fita: '#1f56c3',
      estrela: '#fff6e0',
    },
    bronze: {
      principal: '#d98a4e',
      claro: '#f6ba86',
      escuro: '#9d5724',
      fita: '#1f56c3',
      estrela: '#fff6e0',
    },
  };
  const c = paletas[nivel] || paletas.bronze;
  return `
    <svg viewBox="0 0 80 80" aria-hidden="true">
      <path d="M24 6 L36 34 L26 36 L14 10 Z" fill="${c.fita}" stroke="#4a2511" stroke-width="3" stroke-linejoin="round"/>
      <path d="M56 6 L44 34 L54 36 L66 10 Z" fill="${c.fita}" stroke="#4a2511" stroke-width="3" stroke-linejoin="round"/>
      <circle cx="40" cy="48" r="24" fill="${c.principal}" stroke="#4a2511" stroke-width="3.5"/>
      <circle cx="40" cy="48" r="18" fill="${c.escuro}" opacity="0.28"/>
      <circle cx="40" cy="48" r="17" fill="${c.principal}" stroke="#4a2511" stroke-width="2"/>
      <path d="M40 34 L43.8 42.5 L53 43.4 L46 49.6 L48 58.6 L40 54 L32 58.6 L34 49.6 L27 43.4 L36.2 42.5 Z" fill="${c.estrela}" stroke="#4a2511" stroke-width="2.2" stroke-linejoin="round"/>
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
      nome: 'MEDALHA DE OURO',
      frase: 'Você brilhou pela Terra Mágica inteira!',
    };
  }
  if (media >= 0.55 || pctC >= 0.6 || pctB >= 0.65) {
    return {
      nivel: 'prata',
      nome: 'MEDALHA DE PRATA',
      frase: 'Mandou super bem na corrida de chocolate!',
    };
  }
  return {
    nivel: 'bronze',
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

// Detecta toque posterior em notebooks híbridos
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

function configurarJoystick() {
  if (!el.joyBase || !el.joyKnob) return;
  let idAtivo = null;
  let centroX = 0;
  let centroY = 0;
  let raioMax = 44;

  function atualizarPosicao(clientX, clientY) {
    const dx = clientX - centroX;
    const dy = clientY - centroY;
    const dist = Math.hypot(dx, dy);
    const limitado = Math.min(dist, raioMax);
    const ang = dist > 0.001 ? Math.atan2(dy, dx) : 0;

    const px = Math.cos(ang) * limitado;
    const py = Math.sin(ang) * limitado;
    el.joyKnob.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`;

    const norm = limitado / raioMax;
    if (norm < 0.12) {
      toque.x = 0;
      toque.y = 0;
    } else {
      toque.x = Number((px / raioMax).toFixed(3));
      // y positivo = para frente (arrastar para cima na tela)
      toque.y = Number((-py / raioMax).toFixed(3));
    }
  }

  function encerrar(e) {
    if (e.pointerId !== idAtivo) return;
    idAtivo = null;
    toque.x = 0;
    toque.y = 0;
    el.joyKnob.style.transform = 'translate(0px, 0px)';
  }

  el.joyBase.addEventListener('pointerdown', (e) => {
    if (idAtivo !== null) return;
    e.preventDefault();
    som.iniciar();
    idAtivo = e.pointerId;
    el.joyBase.setPointerCapture(e.pointerId);
    const r = el.joyBase.getBoundingClientRect();
    centroX = r.left + r.width * 0.5;
    centroY = r.top + r.height * 0.5;
    raioMax = Math.max(28, r.width * 0.34);
    atualizarPosicao(e.clientX, e.clientY);
  });

  el.joyBase.addEventListener('pointermove', (e) => {
    if (e.pointerId !== idAtivo) return;
    e.preventDefault();
    atualizarPosicao(e.clientX, e.clientY);
  });

  el.joyBase.addEventListener('pointerup', encerrar);
  el.joyBase.addEventListener('pointercancel', encerrar);
  el.joyBase.addEventListener('lostpointercapture', encerrar);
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
    const pct = Math.max(0, Math.min(1, Number(p) || 0));
    const inteiro = Math.round(pct * 100);

    el.telaCarregando.classList.add('visivel');
    el.telaTitulo.classList.remove('visivel');
    el.hudJogo.classList.remove('visivel');
    el.telaPausa.classList.remove('visivel');
    el.telaFim.classList.remove('visivel');
    atualizarVisibilidadeToque();

    el.barraPreenchimento.style.width = `${inteiro}%`;
    el.barraProgresso.setAttribute('aria-valuenow', String(inteiro));
    el.carregandoTexto.textContent =
      inteiro >= 100
        ? 'Tudo pronto! 100%'
        : `Preparando a Terra Mágica... ${inteiro}%`;
  },

  titulo(aoJogar) {
    emJogo = false;
    pausado = false;
    cbJogar = aoJogar || null;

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
    el.valBombons.textContent = String(val);
    if (ultimoBombons !== null && ultimoBombons !== val) {
      pulsarNumero(el.valBombons);
    }
    ultimoBombons = val;
  },

  caixas(n, total) {
    const atual = Math.max(0, Math.floor(Number(n) || 0));
    const tot = Math.max(0, Math.floor(Number(total) || 0));
    el.valCaixas.textContent = `${atual}/${tot}`;
    if (ultimoCaixas !== null && ultimoCaixas !== atual) {
      pulsarNumero(el.valCaixas);
    }
    ultimoCaixas = atual;
  },

  vidas(n) {
    const val = Math.max(0, Math.floor(Number(n) || 0));
    el.valVidas.textContent = String(val);
    if (ultimoVidas !== null && ultimoVidas !== val) {
      pulsarNumero(el.valVidas);
    }
    ultimoVidas = val;
  },

  escudo(ativo) {
    el.badgeEscudo.classList.toggle('ativo', Boolean(ativo));
  },

  aviso(texto, seg = 3) {
    if (timerAviso !== null) {
      clearTimeout(timerAviso);
      timerAviso = null;
    }
    if (!texto) {
      el.hudAviso.classList.remove('visivel');
      return;
    }
    el.hudAviso.textContent = String(texto);
    el.hudAviso.classList.add('visivel');

    const durMs = Math.max(500, (Number(seg) || 3) * 1000);
    timerAviso = setTimeout(() => {
      el.hudAviso.classList.remove('visivel');
      timerAviso = null;
    }, durMs);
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

    const bombons = Math.max(0, Math.floor(Number(dados?.bombons) || 0));
    const totalBombons = Math.max(0, Math.floor(Number(dados?.totalBombons) || 0));
    const caixas = Math.max(0, Math.floor(Number(dados?.caixas) || 0));
    const totalCaixas = Math.max(0, Math.floor(Number(dados?.totalCaixas) || 0));
    const tempo = Math.max(0, Number(dados?.tempo) || 0);
    const quedas = Math.max(0, Math.floor(Number(dados?.quedas) || 0));

    el.hudJogo.classList.remove('visivel');
    el.telaPausa.classList.remove('visivel');
    el.hudAviso.classList.remove('visivel');
    atualizarVisibilidadeToque();

    const medalha = calcularMedalha(bombons, totalBombons, caixas, totalCaixas);
    el.fimMedalhaIcone.innerHTML = svgMedalha(medalha.nivel);
    el.fimMedalhaNome.textContent = medalha.nome;
    el.fimMedalhaFrase.textContent = medalha.frase;

    el.telaFim.classList.add('visivel');
    if (el.btnRepetir) el.btnRepetir.focus({ preventScroll: true });

    // Contagem animada dos resultados
    if (animFimId !== null) cancelAnimationFrame(animFimId);
    const inicio = performance.now();
    const duracao = 1000;

    function animar(agora) {
      const t = Math.min(1, (agora - inicio) / duracao);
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
