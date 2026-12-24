// Mundo 3D da Selva de Chocolate ao entardecer.
// Monta trilha PBR, terreno inclinado em pedaços de 30 m, paredões em duas fileiras,
// vegetação densa com vento e translucidez, moldura de primeiro plano, cascatas,
// marcos, dinossauros de fundo, estátua do Gigante Semeador, montanhas e vida ambiente.
// NÃO cria luz, céu, neblina nem fundo (responsabilidade de js/luz.js).

import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { SEGS, RIO, Y_CHOCOLATE, cx, gy } from './trajeto.js';
import { SOL_DIR, clima } from './zonas.js';
import {
  criarRng,
  liso,
  faixa,
  lerp,
  larguraTrilhaBase,
  fatorRio,
  bordaInterna,
  alturaTerreno,
  S_MIN,
  S_MAX,
  SEGS_TERRA,
} from './terreno.js';
import { criarRio, criarCascata, criarNevoa } from './liquido.js';
import { criarMarcos } from './marcos.js';

const TAM_PEDACO = 30;
const DIST_VISIVEL = 110;
const DIST_MIUDO = 58; // capim, flores e pedrinhas somem na névoa antes disso
const RE_MIUDO = /Grass|Flower|Fern|Plant|samambaia|anturio|calateia|_l$|toco|Mushroom|Clover|Pebble/;
const IDENTIDADE = new THREE.Matrix4();

// Blocos GLSL reutilizados pelos ShaderMaterial próprios (espaço linear + neblina exp2)
const GLSL_NEBLINA_EXP2 = /* glsl */ `
float calcNeblinaExp2(vec3 posMundo, float den) {
  float d = length(posMundo - cameraPosition);
  return clamp(1.0 - exp(-den * den * d * d), 0.0, 1.0);
}
`;

// ============================================================================
// Carregamento seguro de texturas PBR e fallbacks procedurais
// ============================================================================
function criarTexturaFallback(tipo) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const rng = criarRng(
    tipo === 'cobblestone' ? 11 : tipo === 'cliff' ? 22 : tipo === 'rock' ? 44 : 33
  );

  if (tipo === 'cobblestone') {
    ctx.fillStyle = '#c4a87a';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 32) {
      for (let x = 0; x < 256; x += 64) {
        const off = ((y / 32) % 2) * 32;
        const lum = 175 + Math.floor(rng() * 34);
        ctx.fillStyle = `rgb(${lum},${lum - 18},${lum - 46})`;
        ctx.fillRect(((x + off) % 256) + 2, y + 2, 60, 28);
      }
    }
  } else if (tipo === 'cliff' || tipo === 'rock') {
    ctx.fillStyle = tipo === 'rock' ? '#6c6858' : '#7f6448';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 16) {
      const lum = 98 + Math.floor(rng() * 38);
      ctx.fillStyle = tipo === 'rock'
        ? `rgb(${lum},${lum + 4},${Math.floor(lum * 0.85)})`
        : `rgb(${lum + 14},${Math.floor(lum * 0.86)},${Math.floor(lum * 0.64)})`;
      ctx.fillRect(0, y, 256, 14);
    }
    if (tipo === 'rock') {
      for (let i = 0; i < 180; i++) {
        ctx.fillStyle = 'rgba(64, 112, 46, 0.35)';
        ctx.fillRect(rng() * 256, rng() * 256, 14, 9);
      }
    }
  } else {
    ctx.fillStyle = '#3f622c';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 650; i++) {
      const g = 88 + Math.floor(rng() * 58);
      ctx.fillStyle = `rgb(${Math.floor(g * 0.62)},${g},${Math.floor(g * 0.36)})`;
      ctx.fillRect(rng() * 256, rng() * 256, 6, 6);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Gera texturas PBR de casca de tronco (cor + normal derivado da altura) para marcos e galhos
function criarTexturasCasca(aniso) {
  const tam = 256;
  const altura = new Float32Array(tam * tam);
  const rng = criarRng(6501);

  // Ruído esticado verticalmente imitando fibras e fendas de casca tropical
  const colunas = new Float32Array(tam);
  for (let x = 0; x < tam; x++) {
    colunas[x] = rng();
  }

  const cCor = document.createElement('canvas');
  cCor.width = tam;
  cCor.height = tam;
  const ctxC = cCor.getContext('2d');
  const imgCor = ctxC.createImageData(tam, tam);

  for (let y = 0; y < tam; y++) {
    for (let x = 0; x < tam; x++) {
      const warp = Math.sin(y * 0.049 + x * 0.025) * 3.5;
      const xw = ((x + warp) % tam + tam) % tam;
      const xi = Math.floor(xw);
      const xf = xw - xi;
      const fCol = lerp(colunas[xi], colunas[(xi + 1) % tam], xf);
      const sulco = Math.sin(xw * 0.245) * 0.5 + 0.5;
      const micro = Math.sin(x * 0.49 + y * 0.098) * 0.16 + Math.cos(x * 0.19 - y * 0.147) * 0.12;
      const h = Math.max(0, Math.min(1, sulco * 0.52 + fCol * 0.36 + micro * 0.25 + 0.12));
      altura[y * tam + x] = h;

      const musgo = h > 0.72 && Math.sin(x * 0.07 + y * 0.05) > 0.45 ? 0.35 : 0.0;
      const r = Math.round(lerp(54, 126, h) * (1 - musgo) + 56 * musgo);
      const g = Math.round(lerp(34, 84, h) * (1 - musgo) + 92 * musgo);
      const b = Math.round(lerp(22, 54, h) * (1 - musgo) + 38 * musgo);

      const p = (y * tam + x) * 4;
      imgCor.data[p] = r;
      imgCor.data[p + 1] = g;
      imgCor.data[p + 2] = b;
      imgCor.data[p + 3] = 255;
    }
  }
  ctxC.putImageData(imgCor, 0, 0);

  // Normal map gerado pelo gradiente do campo de altura
  const cNorm = document.createElement('canvas');
  cNorm.width = tam;
  cNorm.height = tam;
  const ctxN = cNorm.getContext('2d');
  const imgNorm = ctxN.createImageData(tam, tam);
  const forca = 3.2;

  for (let y = 0; y < tam; y++) {
    const ym = (y - 1 + tam) % tam;
    const yp = (y + 1) % tam;
    for (let x = 0; x < tam; x++) {
      const xm = (x - 1 + tam) % tam;
      const xp = (x + 1) % tam;
      const dx = (altura[y * tam + xp] - altura[y * tam + xm]) * forca;
      const dy = (altura[yp * tam + x] - altura[ym * tam + x]) * forca;
      const invLen = 1 / Math.hypot(dx, dy, 1);
      const nx = -dx * invLen;
      const ny = -dy * invLen;
      const nz = invLen;
      const p = (y * tam + x) * 4;
      imgNorm.data[p] = Math.round((nx * 0.5 + 0.5) * 255);
      imgNorm.data[p + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      imgNorm.data[p + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      imgNorm.data[p + 3] = 255;
    }
  }
  ctxN.putImageData(imgNorm, 0, 0);

  const map = new THREE.CanvasTexture(cCor);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = aniso;

  const normalMap = new THREE.CanvasTexture(cNorm);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.anisotropy = aniso;

  return { map, normalMap };
}

async function carregarTexturaOpcional(texLoader, url, ehCor, repX, repY, aniso) {
  try {
    const tex = await texLoader.loadAsync(url);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repX, repY);
    tex.colorSpace = ehCor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = aniso;
    tex.channel = 0;
    return tex;
  } catch {
    return null;
  }
}

async function carregarConjuntoPBR(texLoader, baseUrl, repX, repY, aniso, tipoFallback) {
  const [cor, normal, arm] = await Promise.all([
    carregarTexturaOpcional(texLoader, `${baseUrl}_cor.jpg`, true, repX, repY, aniso),
    carregarTexturaOpcional(texLoader, `${baseUrl}_normal.jpg`, false, repX, repY, aniso),
    carregarTexturaOpcional(texLoader, `${baseUrl}_arm.jpg`, false, repX, repY, aniso),
  ]);
  const corFinal = cor || criarTexturaFallback(tipoFallback);
  if (!cor) {
    corFinal.repeat.set(repX, repY);
    corFinal.anisotropy = aniso;
  }
  return { cor: corFinal, normal, arm };
}

async function carregarModeloSeguro(loader, url, urlFallback = null) {
  try {
    return await loader.loadAsync(url);
  } catch (erro) {
    if (urlFallback) {
      try {
        return await loader.loadAsync(urlFallback);
      } catch (erro2) {
        console.warn('Falha ao carregar modelo e reserva:', url, urlFallback, erro2);
        return null;
      }
    }
    console.warn('Falha ao carregar modelo:', url, erro);
    return null;
  }
}

// ============================================================================
// Materiais PBR customizados (trilha com musgo, terreno inclinado, vento/SSS)
// ============================================================================

// Trilha: cobblestone dourado quente com invasão orgânica de musgo nas bordas
function criarMaterialTrilha(pbrCobble, pbrGround) {
  const mat = new THREE.MeshStandardMaterial({
    map: pbrCobble.cor,
    normalMap: pbrCobble.normal,
    normalScale: new THREE.Vector2(1.15, 1.15),
    aoMap: pbrCobble.arm,
    aoMapIntensity: 0.85,
    roughnessMap: pbrCobble.arm,
    metalnessMap: pbrCobble.arm,
    roughness: 0.92,
    metalness: 0.05,
    color: new THREE.Color('#f4d29a'),
  });

  const texMusgo = pbrGround.cor;
  mat.customProgramCacheKey = () => 'trilha-musgo-borda-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uMusgoCor = { value: texMusgo };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        attribute float aBorda;
        varying float vBordaTrilha;
        varying vec3 vPosTrilha;
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vBordaTrilha = aBorda;
        vPosTrilha = (modelMatrix * vec4(transformed, 1.0)).xyz;
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform sampler2D uMusgoCor;
        varying float vBordaTrilha;
        varying vec3 vPosTrilha;
        `
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        #include <map_fragment>
        float ondulacaoMusgo = sin(vPosTrilha.z * 0.85 + vPosTrilha.x * 1.15) * 0.16
                             + cos(vPosTrilha.z * 2.15 - vPosTrilha.x * 1.75) * 0.10;
        float fMusgo = smoothstep(0.46, 0.94, vBordaTrilha + ondulacaoMusgo);
        vec3 corMusgo = texture2D(uMusgoCor, vPosTrilha.xz * 0.22).rgb * vec3(0.68, 0.96, 0.44);
        diffuseColor.rgb = mix(diffuseColor.rgb, corMusgo, fMusgo * 0.82);
        `
      );
  };

  return mat;
}

// Terreno: mistura forest_ground_04 (plano) com mossy_rock (encosta íngreme) pela inclinação
function criarMaterialTerreno(pbrGround, pbrRock) {
  const mat = new THREE.MeshStandardMaterial({
    map: pbrGround.cor,
    normalMap: pbrGround.normal,
    normalScale: new THREE.Vector2(1.1, 1.1),
    aoMap: pbrGround.arm,
    aoMapIntensity: 0.85,
    roughnessMap: pbrGround.arm,
    metalnessMap: pbrGround.arm,
    roughness: 0.95,
    metalness: 0.03,
    color: new THREE.Color('#bfd49a'),
  });

  const temArmRocha = Boolean(pbrRock.arm);
  mat.customProgramCacheKey = () => (temArmRocha ? 'terreno-inclinacao-arm-v1' : 'terreno-inclinacao-v1');
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRochaCor = { value: pbrRock.cor };
    if (temArmRocha) {
      shader.uniforms.uRochaArm = { value: pbrRock.arm };
    }

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying float vPlanoTerreno;
        varying vec2 vUvRocha;
        varying vec3 vPosTerreno;
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vPlanoTerreno = smoothstep(0.60, 0.89, normal.y);
        vUvRocha = uv * 1.18;
        vPosTerreno = (modelMatrix * vec4(transformed, 1.0)).xyz;
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform sampler2D uRochaCor;
        ${temArmRocha ? 'uniform sampler2D uRochaArm;' : ''}
        varying float vPlanoTerreno;
        varying vec2 vUvRocha;
        varying vec3 vPosTerreno;
        `
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        #include <map_fragment>
        float ruidoEncosta = sin(vPosTerreno.x * 0.27 + vPosTerreno.z * 0.23) * 0.13
                           + cos(vPosTerreno.x * 0.69 - vPosTerreno.z * 0.58) * 0.07;
        float fChaoTerreno = clamp(vPlanoTerreno + ruidoEncosta, 0.0, 1.0);
        vec3 corRocha = texture2D(uRochaCor, vUvRocha).rgb * vec3(0.92, 0.95, 0.88);
        diffuseColor.rgb = mix(corRocha, diffuseColor.rgb, fChaoTerreno);
        `
      );

    if (temArmRocha) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        #include <roughnessmap_fragment>
        float aspRocha = texture2D(uRochaArm, vUvRocha).g;
        roughnessFactor = mix(aspRocha, roughnessFactor, fChaoTerreno);
        `
      );
    }
  };

  return mat;
}

// Injeta vento animado por instância e translucidez falsa na contraluz em materiais de folhagem
function aplicarVentoETranslucidez(mat, uniformsFolha, forcaVento = 1.0, forcaSss = 1.0) {
  const key = `folha-vento-${forcaVento.toFixed(2)}-${forcaSss.toFixed(2)}`;
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTempoVento = uniformsFolha.uTempoVento;
    shader.uniforms.uSolDirFolha = uniformsFolha.uSolDirFolha;
    shader.uniforms.uSolCorFolha = uniformsFolha.uSolCorFolha;
    shader.uniforms.uSolForcaFolha = uniformsFolha.uSolForcaFolha;
    shader.uniforms.uForcaVento = { value: forcaVento };
    shader.uniforms.uForcaSss = { value: forcaSss };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uTempoVento;
        uniform float uForcaVento;
        varying vec3 vPosMundoFolha;
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 origInst = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        #else
          vec3 origInst = vec3(modelMatrix[3][0], modelMatrix[3][1], modelMatrix[3][2]);
        #endif
        float faseV = origInst.x * 0.37 + origInst.z * 0.29 + position.x * 0.65;
        float pesoAlt = clamp(max(0.0, position.y) * 0.52, 0.0, 2.2);
        float balanco = sin(uTempoVento * 1.6 + faseV) * 0.09
                      + sin(uTempoVento * 3.15 + faseV * 1.85 + position.y * 0.7) * 0.032;
        float deslV = balanco * pesoAlt * uForcaVento;
        transformed.x += deslV;
        transformed.z += deslV * 0.55;
        transformed.y -= abs(deslV) * 0.12;
        `
      )
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        vec4 wpFolha = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wpFolha = instanceMatrix * wpFolha;
        #endif
        wpFolha = modelMatrix * wpFolha;
        vPosMundoFolha = wpFolha.xyz;
        #include <project_vertex>
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform vec3 uSolDirFolha;
        uniform vec3 uSolCorFolha;
        uniform float uSolForcaFolha;
        uniform float uForcaSss;
        varying vec3 vPosMundoFolha;
        `
      )
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `
        #include <lights_fragment_end>
        vec3 vDirFolha = normalize(cameraPosition - vPosMundoFolha);
        float contraF = pow(clamp(dot(-vDirFolha, uSolDirFolha), 0.0, 1.0), 3.0);
        float sssF = (0.07 + 0.56 * contraF) * uForcaSss;
        reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.16, 1.32, 0.52) * uSolCorFolha * (uSolForcaFolha * 0.18 * sssF);
        `
      );
  };
}

function detectarMaterialFolha(mat, opcoes) {
  if (opcoes.forcarFolha) return true;
  if (opcoes.nuncaFolha) return false;
  if (!mat) return false;
  const nome = (mat.name || '').toLowerCase();
  const ehSolido =
    nome.includes('bark') ||
    nome.includes('wood') ||
    nome.includes('trunk') ||
    nome.includes('rock') ||
    nome.includes('stone') ||
    nome.includes('mushroom') ||
    nome.includes('stem') ||
    nome.includes('cliff');
  if (ehSolido) return false;
  return (
    nome.includes('leaf') ||
    nome.includes('leaves') ||
    nome.includes('foliage') ||
    nome.includes('flower') ||
    nome.includes('petal') ||
    nome.includes('grass') ||
    nome.includes('fern') ||
    nome.includes('plant') ||
    nome.includes('bush') ||
    nome.includes('blossom') ||
    nome.includes('folha') ||
    Boolean(mat.transparent) ||
    (mat.alphaTest || 0) > 0
  );
}

function prepararMaterialPBR(matOrig, uniformsFolha, opcoes = {}) {
  const ehFolha = detectarMaterialFolha(matOrig, opcoes);
  let novo;

  if (matOrig && matOrig.isMeshPhysicalMaterial) {
    novo = new THREE.MeshStandardMaterial();
    THREE.MeshStandardMaterial.prototype.copy.call(novo, matOrig);
  } else if (matOrig && matOrig.isMeshStandardMaterial) {
    novo = matOrig.clone();
  } else {
    novo = new THREE.MeshStandardMaterial({
      color: matOrig && matOrig.color ? matOrig.color.clone() : new THREE.Color(0xffffff),
      map: (matOrig && matOrig.map) || null,
      normalMap: (matOrig && matOrig.normalMap) || null,
      alphaMap: (matOrig && matOrig.alphaMap) || null,
    });
  }

  if (novo.map) {
    novo.map.colorSpace = THREE.SRGBColorSpace;
  }
  if (novo.normalMap) {
    novo.normalMap.colorSpace = THREE.NoColorSpace;
  }
  if (novo.aoMap) {
    novo.aoMap.channel = 0;
  }

  if (ehFolha) {
    novo.side = THREE.DoubleSide;
    novo.alphaTest = 0.4;
    novo.transparent = false;
    novo.roughness = Math.max(0.66, novo.roughness !== undefined ? novo.roughness : 0.78);
    novo.metalness = 0.0;
    novo.envMapIntensity = 0.75;
    aplicarVentoETranslucidez(
      novo,
      uniformsFolha,
      opcoes.forcaVento !== undefined ? opcoes.forcaVento : 1.0,
      opcoes.forcaSss !== undefined ? opcoes.forcaSss : 1.0
    );
  } else {
    novo.side = THREE.FrontSide;
    novo.transparent = false;
    novo.alphaTest = 0;
    novo.roughness = Math.max(0.76, novo.roughness !== undefined ? novo.roughness : 0.88);
    novo.metalness = Math.min(0.08, novo.metalness !== undefined ? novo.metalness : 0.03);
    novo.envMapIntensity = opcoes.envMapIntensity !== undefined ? opcoes.envMapIntensity : 0.7;
  }

  if (opcoes.tingir) {
    novo.color.multiply(opcoes.tingir);
  }

  return { material: novo, ehFolha };
}

// Extrai partes prontas para InstancedMesh preservando PBR, normalMap e altura real
function extrairPartesModelo(gltf, uniformsFolha, opcoes = {}) {
  if (!gltf || !gltf.scene) return null;
  gltf.scene.updateMatrixWorld(true);
  const partes = [];
  const caixa = new THREE.Box3();
  const caixaTemp = new THREE.Box3();
  let temCaixa = false;

  gltf.scene.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return;
    const geo = obj.geometry.clone();
    if (!obj.matrixWorld.equals(IDENTIDADE)) {
      geo.applyMatrix4(obj.matrixWorld);
    }
    if (!geo.attributes.normal) {
      geo.computeVertexNormals();
    }
    geo.computeBoundingBox();
    if (geo.boundingBox) {
      caixaTemp.copy(geo.boundingBox);
      if (!temCaixa) {
        caixa.copy(caixaTemp);
        temCaixa = true;
      } else {
        caixa.union(caixaTemp);
      }
    }

    let matFinal;
    let ehFolha = false;
    if (Array.isArray(obj.material)) {
      matFinal = obj.material.map((m) => {
        const res = prepararMaterialPBR(m, uniformsFolha, opcoes);
        if (res.ehFolha) ehFolha = true;
        return res.material;
      });
    } else {
      const res = prepararMaterialPBR(obj.material, uniformsFolha, opcoes);
      matFinal = res.material;
      ehFolha = res.ehFolha;
    }

    partes.push({ geometry: geo, material: matFinal, ehFolha });
  });

  if (partes.length === 0) return null;
  const tam = new THREE.Vector3();
  if (temCaixa) caixa.getSize(tam);
  return {
    partes,
    altura: temCaixa ? tam.y : 1,
    minY: temCaixa ? caixa.min.y : 0,
  };
}

// ============================================================================
// Construtor de malhas para trilha, terreno e fundo da chegada
// ============================================================================
function criarConstrutorMalha(comBorda = false) {
  const pos = [];
  const uvs = [];
  const bordas = comBorda ? [] : null;
  const idx = [];
  return {
    addQuad(a, b, c, d, ua, ub, uc, ud, ba = 0, bb = 0, bc = 0, bd = 0) {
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
      if (comBorda) {
        bordas.push(ba, bb, bc, bd);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    },
    construir() {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      if (comBorda) {
        geo.setAttribute('aBorda', new THREE.Float32BufferAttribute(bordas, 1));
      }
      geo.setIndex(idx);
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
      return geo;
    },
  };
}

// Trilha: topo EXATAMENTE em gy(s) e largura EXATAMENTE seg.w; bordas irregulares e paredes em cliff_side
function criarTrilha(cena, matPiso, matPenhasco) {
  const segmentosVisiveis = [];
  const Y_FUNDO = -4.2;
  const BORDA_QUEDA = 0.16;

  for (let si = 0; si < SEGS.length; si++) {
    const seg = SEGS[si];
    const grupo = new THREE.Group();
    const n = Math.max(1, Math.ceil(seg.b - seg.a));
    const ds = (seg.b - seg.a) / n;

    const pisoBuilder = criarConstrutorMalha(true);
    const paredeBuilder = criarConstrutorMalha(false);

    // Faixa interna onde começa o gradiente de musgo nas bordas (até 1.15 m de cada lado)
    const margemMusgo = Math.min(1.15, seg.w * 0.34);

    const fatias = [];
    for (let i = 0; i <= n; i++) {
      const s = seg.a + i * ds;
      const c = cx(s);
      const y = gy(s);
      // Borda externa varia organicamente fora da largura jogável seg.w
      const largEsq = 0.34 + 0.11 * Math.sin(s * 1.35 + 0.7) + 0.06 * Math.cos(s * 2.8);
      const largDir = 0.34 + 0.11 * Math.cos(s * 1.25 - 0.4) + 0.06 * Math.sin(s * 2.5);
      fatias.push({
        s,
        z: -s,
        c,
        y,
        xL: c - seg.w,
        xLM: c - seg.w + margemMusgo,
        xRM: c + seg.w - margemMusgo,
        xR: c + seg.w,
        xLB: c - seg.w - largEsq,
        xRB: c + seg.w + largDir,
        yB: y - BORDA_QUEDA,
      });
    }

    for (let i = 0; i < n; i++) {
      const f0 = fatias[i];
      const f1 = fatias[i + 1];
      const v0 = f0.s * 0.25;
      const v1 = f1.s * 0.25;
      const uL = -seg.w * 0.25 + 0.5;
      const uLM = (-seg.w + margemMusgo) * 0.25 + 0.5;
      const uRM = (seg.w - margemMusgo) * 0.25 + 0.5;
      const uR = seg.w * 0.25 + 0.5;

      // Topo da trilha dividido em 3 faixas para aBorda (1 na borda, 0 no miolo), sempre plano em gy(s)
      pisoBuilder.addQuad(
        [f0.xL, f0.y, f0.z],
        [f0.xLM, f0.y, f0.z],
        [f1.xLM, f1.y, f1.z],
        [f1.xL, f1.y, f1.z],
        [uL, v0], [uLM, v0], [uLM, v1], [uL, v1],
        1, 0, 0, 1
      );
      pisoBuilder.addQuad(
        [f0.xLM, f0.y, f0.z],
        [f0.xRM, f0.y, f0.z],
        [f1.xRM, f1.y, f1.z],
        [f1.xLM, f1.y, f1.z],
        [uLM, v0], [uRM, v0], [uRM, v1], [uLM, v1],
        0, 0, 0, 0
      );
      pisoBuilder.addQuad(
        [f0.xRM, f0.y, f0.z],
        [f0.xR, f0.y, f0.z],
        [f1.xR, f1.y, f1.z],
        [f1.xRM, f1.y, f1.z],
        [uRM, v0], [uR, v0], [uR, v1], [uRM, v1],
        0, 1, 1, 0
      );

      // Borda chanfrada esquerda
      paredeBuilder.addQuad(
        [f0.xLB, f0.yB, f0.z],
        [f0.xL, f0.y, f0.z],
        [f1.xL, f1.y, f1.z],
        [f1.xLB, f1.yB, f1.z],
        [0, v0], [0.14, v0], [0.14, v1], [0, v1]
      );

      // Borda chanfrada direita
      paredeBuilder.addQuad(
        [f0.xR, f0.y, f0.z],
        [f0.xRB, f0.yB, f0.z],
        [f1.xRB, f1.yB, f1.z],
        [f1.xR, f1.y, f1.z],
        [0, v0], [0.14, v0], [0.14, v1], [0, v1]
      );

      // Parede lateral esquerda descendo até y=-4.2
      paredeBuilder.addQuad(
        [f0.xLB, f0.yB, f0.z],
        [f1.xLB, f1.yB, f1.z],
        [f1.xLB, Y_FUNDO, f1.z],
        [f0.xLB, Y_FUNDO, f0.z],
        [v0, f0.yB * 0.22],
        [v1, f1.yB * 0.22],
        [v1, Y_FUNDO * 0.22],
        [v0, Y_FUNDO * 0.22]
      );

      // Parede lateral direita descendo até y=-4.2
      paredeBuilder.addQuad(
        [f0.xRB, f0.yB, f0.z],
        [f0.xRB, Y_FUNDO, f0.z],
        [f1.xRB, Y_FUNDO, f1.z],
        [f1.xRB, f1.yB, f1.z],
        [v0, f0.yB * 0.22],
        [v0, Y_FUNDO * 0.22],
        [v1, Y_FUNDO * 0.22],
        [v1, f1.yB * 0.22]
      );
    }

    // Cabeceira inicial (s = seg.a)
    const ini = fatias[0];
    paredeBuilder.addQuad(
      [ini.xLB, ini.y, ini.z],
      [ini.xLB, Y_FUNDO, ini.z],
      [ini.xRB, Y_FUNDO, ini.z],
      [ini.xRB, ini.y, ini.z],
      [ini.xLB * 0.22, ini.y * 0.22],
      [ini.xLB * 0.22, Y_FUNDO * 0.22],
      [ini.xRB * 0.22, Y_FUNDO * 0.22],
      [ini.xRB * 0.22, ini.y * 0.22]
    );

    // Cabeceira final (s = seg.b)
    const fim = fatias[n];
    paredeBuilder.addQuad(
      [fim.xLB, fim.y, fim.z],
      [fim.xRB, fim.y, fim.z],
      [fim.xRB, Y_FUNDO, fim.z],
      [fim.xLB, Y_FUNDO, fim.z],
      [fim.xLB * 0.22, fim.y * 0.22],
      [fim.xRB * 0.22, fim.y * 0.22],
      [fim.xRB * 0.22, Y_FUNDO * 0.22],
      [fim.xLB * 0.22, Y_FUNDO * 0.22]
    );

    const meshPiso = new THREE.Mesh(pisoBuilder.construir(), matPiso);
    meshPiso.receiveShadow = true;
    grupo.add(meshPiso);

    const meshParede = new THREE.Mesh(paredeBuilder.construir(), matPenhasco);
    meshParede.receiveShadow = true;
    grupo.add(meshParede);

    cena.add(grupo);
    segmentosVisiveis.push({ grupo, sMin: seg.a, sMax: seg.b });
  }

  return segmentosVisiveis;
}

// Terreno lateral de um pedaço (~30 m): fecha buracos e margens do rio e sobe rápido em cânion
function criarTerrenoPedaco(s0, s1, matTerreno, matPenhasco) {
  const grupo = new THREE.Group();
  const passoS = 1.0;
  const nS = Math.max(1, Math.round((s1 - s0) / passoS));
  const ds = (s1 - s0) / nS;
  const faixasD = [0, 1.3, 3.2, 6.2, 10.4, 16.0, 23.5, 33.0, 44.0];
  const nD = faixasD.length;
  const Y_FUNDO = -4.2;

  const chaoBuilder = criarConstrutorMalha(false);
  const paredeBuilder = criarConstrutorMalha(false);

  for (const lado of [-1, 1]) {
    const grade = [];
    for (let i = 0; i <= nS; i++) {
      const s = s0 + i * ds;
      const z = -s;
      const c = cx(s);
      const fRio = fatorRio(s);
      const borda = bordaInterna(s);
      const linha = [];

      // Irregularidade leve fora do rio, sempre para fora da faixa jogável
      const irrg =
        (1 - fRio) *
        (0.12 + 0.1 * Math.sin(s * 1.45 + lado * 1.7) + 0.06 * Math.cos(s * 2.9));

      for (let j = 0; j < nD; j++) {
        const dist = faixasD[j];
        const deslocBorda = j === 0 ? irrg : 0;
        const x = c + lado * (borda + dist + deslocBorda);
        let y = alturaTerreno(s, x);
        // Recuo de 2 cm na emenda para evitar z-fighting com a trilha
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

        if (lado === 1) {
          chaoBuilder.addQuad(
            p00, p01, p11, p10,
            [p00[0] / 5.5, p00[3] / 5.5],
            [p01[0] / 5.5, p01[3] / 5.5],
            [p11[0] / 5.5, p11[3] / 5.5],
            [p10[0] / 5.5, p10[3] / 5.5]
          );
        } else {
          chaoBuilder.addQuad(
            p01, p00, p10, p11,
            [p01[0] / 5.5, p01[3] / 5.5],
            [p00[0] / 5.5, p00[3] / 5.5],
            [p10[0] / 5.5, p10[3] / 5.5],
            [p11[0] / 5.5, p11[3] / 5.5]
          );
        }
      }

      // Parede de margem descendo até y=-4.2 (fecha buracos e a margem do rio)
      const b0 = l0[0];
      const b1 = l1[0];
      if (lado === 1) {
        paredeBuilder.addQuad(
          [b0[0], b0[1], b0[2]],
          [b1[0], b1[1], b1[2]],
          [b1[0], Y_FUNDO, b1[2]],
          [b0[0], Y_FUNDO, b0[2]],
          [b0[3] * 0.22, b0[1] * 0.22],
          [b1[3] * 0.22, b1[1] * 0.22],
          [b1[3] * 0.22, Y_FUNDO * 0.22],
          [b0[3] * 0.22, Y_FUNDO * 0.22]
        );
      } else {
        paredeBuilder.addQuad(
          [b0[0], b0[1], b0[2]],
          [b0[0], Y_FUNDO, b0[2]],
          [b1[0], Y_FUNDO, b1[2]],
          [b1[0], b1[1], b1[2]],
          [b0[3] * 0.22, b0[1] * 0.22],
          [b0[3] * 0.22, Y_FUNDO * 0.22],
          [b1[3] * 0.22, Y_FUNDO * 0.22],
          [b1[3] * 0.22, b1[1] * 0.22]
        );
      }
    }
  }

  const meshChao = new THREE.Mesh(chaoBuilder.construir(), matTerreno);
  meshChao.receiveShadow = true;
  grupo.add(meshChao);

  const meshParede = new THREE.Mesh(paredeBuilder.construir(), matPenhasco);
  meshParede.receiveShadow = true;
  grupo.add(meshParede);

  return grupo;
}

// Encosta atrás da praça de chegada (fecha o fundo atrás da estátua e das duas cascatas)
function criarFundoChegada(matTerreno) {
  const builder = criarConstrutorMalha(false);
  const sIni = 385;
  const sFim = 415;
  const nS = 14;
  const nX = 16;
  const xMin = -24;
  const xMax = 24;

  const grade = [];
  for (let i = 0; i <= nS; i++) {
    const s = lerp(sIni, sFim, i / nS);
    const z = -s;
    const t = i / nS;
    const linha = [];
    for (let j = 0; j <= nX; j++) {
      const x = lerp(xMin, xMax, j / nX);
      const arco = 0.25 * (x * x) / 24;
      const y = -0.25 + (13.5 + arco * 0.35) * liso(t) + Math.sin(x * 0.19) * 0.95 * t;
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
        [a[0] / 5.5, a[3] / 5.5],
        [b[0] / 5.5, b[3] / 5.5],
        [c[0] / 5.5, c[3] / 5.5],
        [d[0] / 5.5, d[3] / 5.5]
      );
    }
  }

  const mesh = new THREE.Mesh(builder.construir(), matTerreno);
  mesh.receiveShadow = true;
  return mesh;
}

// ============================================================================
// Cascatas de chocolate (cada uma ancorada em um paredão sólido)
// ============================================================================
function obterDefinicoesCascatas() {
  const c52 = cx(52);
  const y52 = alturaTerreno(52, c52 - 8.2) - 0.15;
  const c118 = cx(118);
  const c104 = cx(104);
  const c249 = cx(249.5);
  const c276 = cx(276.5);
  const c332 = cx(332);
  const c384 = cx(384);
  const yChegEsq = alturaTerreno(384.5, c384 - 11.4) - 0.2;
  const yChegDir = alturaTerreno(384.5, c384 + 11.4) - 0.2;

  // Frente da queda voltada para a câmera: rot 0 olha para quem vem correndo (+z).
  // Na perseguição a câmera olha para trás, então as quedas viram para o outro lado.
  const queda = (x, s, yBase, altura, largura, rotY, sabor, recuo = 3.3) => ({
    x, s, yBase, yTopo: yBase + altura, largura, rotY, sabor,
    paredao: {
      x: x - Math.sin(rotY) * recuo, s: s + Math.cos(rotY) * recuo, y: yBase - 1.2, rotY,
      sx: Math.max(0.8, (largura + 3.2) / 10.4), sy: (altura + 2.6) / 6.6, sz: 1.0,
    },
  });
  const Y = Y_CHOCOLATE;
  const degrau = (n) => [c118 - 15.8 - Math.sin(0.72) * n, 118 + Math.cos(0.72) * n];
  const [xa, sa] = degrau(0), [xb, sb] = degrau(2.9), [xc, sc] = degrau(5.6);
  return [
    queda(c52 - 11.0, 52, y52, 10.5, 6.0, 0.62, 'leite'),
    // Principal, em três degraus
    queda(xc, sc, Y + 9.4, 6.2, 8.4, 0.72, 'leite', 3.0),
    queda(xb, sb, Y + 4.8, 5.4, 11.2, 0.72, 'leite', 2.6),
    queda(xa, sa, Y, 5.4, 14.0, 0.72, 'leite', 2.6),
    queda(c104 + 15.6, 106, Y, 11.5, 7.6, -0.66, 'caramelo'),
    // Portal de saída do rio
    queda(cx(149) - 13.2, 149, Y, 13.0, 9.0, 0.30, 'caramelo'),
    queda(cx(149) + 13.2, 149, Y, 13.0, 9.0, -0.30, 'branco'),
    // Vãos da perseguição (câmera olhando para trás)
    queda(c249 - 8.2, 249.5, Y, 11.0, 4.4, Math.PI - 0.62, 'leite'),
    queda(c249 + 8.2, 249.5, Y, 11.0, 4.4, Math.PI + 0.62, 'caramelo'),
    queda(c276 - 8.2, 276.5, Y, 11.2, 4.4, Math.PI - 0.62, 'branco'),
    queda(c276 + 8.2, 276.5, Y, 11.2, 4.4, Math.PI + 0.62, 'leite'),
    // Vão antes da praça
    queda(c332 - 9.6, 333, Y, 11.8, 5.2, 0.7, 'caramelo'),
    queda(c332 + 9.6, 333, Y, 11.8, 5.2, -0.7, 'branco'),
    // Chegada, ladeando o Gigante
    queda(c384 - 11.8, 388.2, yChegEsq, 14.0, 8.8, 0.3, 'leite', 3.4),
    queda(c384 + 11.8, 388.2, yChegDir, 14.0, 8.8, -0.3, 'leite', 3.4),
  ];
}

// ============================================================================
// Paredões em duas fileiras (1ª fileira cânion 9..14 m + 2ª fileira 25..40 m)
// ============================================================================
function criarParedaoReserva(matPenhasco) {
  const geo = new THREE.BoxGeometry(12, 7.2, 6.4, 4, 3, 2);
  geo.translate(0, 3.6, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.sin(x * 0.65 + y * 0.85) * 0.45 + Math.cos(z * 0.7 - y * 0.5) * 0.3;
    pos.setXYZ(i, x + r * 0.45, y + (y > 1 ? r * 0.55 : 0), z + r * 0.6);
  }
  geo.computeVertexNormals();
  return { partes: [{ geometry: geo, material: matPenhasco, ehFolha: false }], altura: 7.2, minY: 0 };
}

function popularParedoes(pedacos, modeloParedao, defsCascatas, modeloLonge = modeloParedao) {
  const rng = criarRng(90210);
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const esc = new THREE.Vector3();
  const eixoY = new THREE.Vector3(0, 1, 0);
  const corTmp = new THREE.Color();

  const pertoPorPedaco = pedacos.map(() => []);
  const longePorPedaco = pedacos.map(() => []);

  function pIdxDe(s) {
    return Math.max(0, Math.min(pedacos.length - 1, Math.floor((s - S_MIN) / TAM_PEDACO)));
  }

  function addInst(destino, s, x, y, rotY, sx, sy, sz, tom) {
    pos.set(x, y, -s);
    quat.setFromAxisAngle(eixoY, rotY);
    esc.set(sx, sy, sz);
    const mat4 = new THREE.Matrix4().compose(pos, quat, esc);
    destino[pIdxDe(s)].push({ mat4, cor: tom.clone() });
  }

  // 1. Paredões de suporte colados atrás de todas as cascatas (nenhuma sai do nada)
  for (let i = 0; i < defsCascatas.length; i++) {
    const p = defsCascatas[i].paredao;
    corTmp.setHSL(0.085, 0.16, 0.86 + rng() * 0.12);
    addInst(pertoPorPedaco, p.s, p.x, p.y, p.rotY, p.sx, p.sy, p.sz, corTmp);
  }

  // Paredão central atrás da estátua do gigante fechando o anfiteatro
  corTmp.setHSL(0.09, 0.14, 0.88);
  addInst(pertoPorPedaco, 394, cx(384), Y_CHOCOLATE - 0.5, 0, 1.55, 2.35, 1.3, corTmp);

  // Pontos de quebra intencional (brechas para o horizonte, cabana e clareiras dos dinos)
  function ehBrechaPrimeiraFileira(s, lado) {
    // Quebra na cabana de duendes (s=45 direita)
    if (lado === 1 && s > 37 && s < 53) return true;
    // Brechas panorâmicas no rio
    if (lado === 1 && s > 88 && s < 98) return true;
    if (lado === -1 && s > 130 && s < 142) return true;
    // Pequena brecha na floresta encantada mostrando horizonte roxo
    if (lado === 1 && s > 174 && s < 186) return true;
    // Clareiras abertas para ver os 4 dinossauros de fundo
    if (lado === -1 && s > 228 && s < 248) return true;
    if (lado === 1 && s > 252 && s < 272) return true;
    if (lado === 1 && s > 286 && s < 306) return true;
    if (lado === -1 && s > 308 && s < 328) return true;
    // Evita sobrepor exatamente o centro das cascatas já ancoradas
    if (lado === -1 && s > 98 && s < 128) return true;
    if (lado === 1 && s > 86 && s < 112) return true;
    if (s > 40 && s < 58 && lado === -1) return true;
    if (s > 243 && s < 262) return true;
    if (s > 270 && s < 290) return true;
    if (s > 322 && s < 340) return true;
    if (s > 134 && s < 156) return true;
    return false;
  }

  // 2. Primeira fileira (9 a 14 m do centro fora do rio, sobrepostos formando cânion)
  for (const lado of [-1, 1]) {
    let s = S_MIN + 4 + (lado === 1 ? 3.5 : 0);
    while (s < 388) {
      const passo = 8.4 + rng() * 2.8;
      if (!ehBrechaPrimeiraFileira(s, lado)) {
        const c = cx(s);
        const fRio = fatorRio(s);
        const fPraca = faixa(s, 345, 362);
        const pertoPortico = s > 8 && s < 20;
        const pertoPortal = s > 213 && s < 225;

        let distCentro = lerp(10.4 + rng() * 3.2, 20.5 + rng() * 3.5, fRio);
        if (fPraca > 0.01) {
          distCentro = lerp(distCentro, 15.2 + rng() * 2.8, fPraca);
        }
        if (pertoPortico || pertoPortal) {
          distCentro = Math.max(distCentro, 13.4);
        }

        const x = c + lado * distCentro;
        const yChao = alturaTerreno(s, x);
        // Face +z do paredão voltada para a trilha
        const baseRot = lado === -1 ? Math.PI * 0.5 : -Math.PI * 0.5;
        const rotY = baseRot + (rng() - 0.5) * 0.32;

        const sx = 0.88 + rng() * 0.52;
        const sy = 1.05 + rng() * 0.75; // até 1.8 (aprox. 7.5 a 13 m de altura)
        const sz = 0.85 + rng() * 0.45;

        // Afunda ligeiramente para encaixar sem frestas na encosta
        const y = Math.min(yChao - 1.4, gy(s) + 0.6);

        // Leve variação quente/musgosa por bloco
        const ehFloresta = s >= 150 && s < 218;
        corTmp.setHSL(
          ehFloresta ? 0.62 + rng() * 0.06 : 0.08 + rng() * 0.05,
          ehFloresta ? 0.14 : 0.12 + rng() * 0.08,
          0.78 + rng() * 0.22
        );
        addInst(pertoPorPedaco, s, x, y, rotY, sx, sy, sz, corTmp);
      }
      s += passo;
    }
  }

  // 3. Segunda fileira mais alta e distante (25 a 40 m do centro, azulada pela névoa)
  for (const lado of [-1, 1]) {
    let s = S_MIN + (lado === 1 ? 8 : 0);
    while (s < 406) {
      const passo = 16.5 + rng() * 6.5;
      const c = cx(s);
      const dist = 27.0 + rng() * 13.0;
      const x = c + lado * dist;
      const yChao = alturaTerreno(s, x);
      const baseRot = lado === -1 ? Math.PI * 0.5 : -Math.PI * 0.5;
      const rotY = baseRot + (rng() - 0.5) * 0.45;
      const sx = 1.55 + rng() * 0.9;
      const sy = 1.9 + rng() * 1.45;
      const sz = 1.35 + rng() * 0.7;
      corTmp.setHSL(0.55 + rng() * 0.08, 0.12, 0.82 + rng() * 0.15);
      addInst(longePorPedaco, s, x, yChao - 2.6, rotY, sx, sy, sz, corTmp);
      s += passo;
    }
  }

  // Monta os InstancedMesh por pedaço (1ª fileira com sombra, 2ª sem castShadow)
  for (let p = 0; p < pedacos.length; p++) {
    const grupo = pedacos[p].grupo;
    const listas = [
      { dados: pertoPorPedaco[p], sombra: true, recebe: true },
      { dados: longePorPedaco[p], sombra: false, recebe: false, modelo: modeloLonge },
    ];
    for (let li = 0; li < listas.length; li++) {
      const { dados, sombra, recebe, modelo = modeloParedao } = listas[li];
      if (dados.length === 0) continue;
      for (const parte of modelo.partes) {
        const inst = new THREE.InstancedMesh(parte.geometry, parte.material, dados.length);
        for (let i = 0; i < dados.length; i++) {
          inst.setMatrixAt(i, dados[i].mat4);
          inst.setColorAt(i, dados[i].cor);
        }
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.computeBoundingSphere();
        inst.castShadow = sombra;
        inst.receiveShadow = recebe;
        grupo.add(inst);
      }
    }
  }
}

// ============================================================================
// Vegetação densa (3 camadas + pedras de borda) e moldura de primeiro plano
// ============================================================================
function estaEmAreaReservada(s, x, distBorda) {
  // Pórtico de entrada em s=14
  if (s > 8 && s < 20 && distBorda < 6.0) return true;
  // Cabana de duende em s=45 à direita
  if (s > 38 && s < 52 && x > cx(s) + 5.5 && x < cx(s) + 18.5) return true;
  // Cascata da entrada em s=52 à esquerda
  if (s > 47 && s < 57 && x < cx(s) - 7.0) return true;
  // Cascatas do rio
  if (s > 108 && s < 128 && x < cx(s) - 13.0) return true;
  if (s > 99 && s < 110 && x > cx(s) + 13.0) return true;
  if (s > 138 && s < 149 && x > cx(s) + 13.0) return true;
  // Portal de costelas em s=219
  if (s > 214 && s < 224 && distBorda < 6.0) return true;
  // Buracos com cascatas na perseguição
  if (s > 246 && s < 253 && distBorda > 2.5 && distBorda < 10.0) return true;
  if (s > 273 && s < 280 && distBorda > 2.5 && distBorda < 10.0) return true;
  if (s > 328 && s < 336 && distBorda > 2.5 && distBorda < 10.5) return true;
  // Clareiras dos dinossauros de fundo
  if (Math.hypot(s - 238, x - (cx(238) - 21.0)) < 7.8) return true;
  if (Math.hypot(s - 262, x - (cx(262) + 19.5)) < 6.8) return true;
  if (Math.hypot(s - 296, x - (cx(296) + 22.0)) < 7.8) return true;
  if (Math.hypot(s - 318, x - (cx(318) - 20.0)) < 6.8) return true;
  // Praça da chegada ao redor da estátua em s=384
  if (s > 374 && Math.abs(x - cx(384)) < 12.5) return true;
  return false;
}

function popularVegetacaoEMoldura(pedacos, modelos, matCasca) {
  const rng = criarRng(20260512);
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const esc = new THREE.Vector3();
  const euler = new THREE.Euler();
  const corTmp = new THREE.Color();

  // Mapas separados por pedaço e chave "tipo|sombra" para manter castShadow só até 14 m
  const mapas = pedacos.map(() => new Map());

  function pIdxDe(s) {
    return Math.floor((s - S_MIN) / TAM_PEDACO);
  }

  function registrar(tipo, s, x, y, rx, ry, rz, sx, sy, sz, cor, sombra) {
    if (sx < 1.1 && modelos[tipo + '_l']) tipo += '_l'; // pedra pequena usa a malha leve
    const mod = modelos[tipo];
    if (!mod) return false;
    const pIdx = pIdxDe(s);
    if (pIdx < 0 || pIdx >= pedacos.length) return false;

    const chave = `${tipo}|${sombra ? 1 : 0}`;
    let lista = mapas[pIdx].get(chave);
    if (!lista) {
      lista = [];
      mapas[pIdx].set(chave, lista);
    }

    pos.set(x, y - mod.minY * sy, -s);
    euler.set(rx, ry, rz, 'YXZ');
    quat.setFromEuler(euler);
    esc.set(sx, sy, sz);
    const mat4 = new THREE.Matrix4().compose(pos, quat, esc);
    lista.push({ mat4, cor: cor.clone() });
    return true;
  }

  function addNoTerreno(tipo, s, lado, distBorda, sx, sy, sz, ry, afundar, cor, permiteSombra) {
    const c = cx(s);
    const borda = bordaInterna(s);
    const x = c + lado * (borda + distBorda);
    if (estaEmAreaReservada(s, x, distBorda)) return false;
    const y = alturaTerreno(s, x) - afundar;
    // Sombra só no que está a até 14 m da pista (a partir da borda ou centro)
    const sombra = Boolean(permiteSombra) && Math.abs(x - c) <= 14.0;
    return registrar(tipo, s, x, y, 0, ry, 0, sx, sy, sz, cor, sombra);
  }

  function corFolhaZona(s) {
    if (s >= 150 && s < 216) {
      // Floresta encantada: esmeralda frio com leve toque azulado/mágico
      corTmp.setHSL(0.38 + (rng() - 0.5) * 0.12, 0.22 + rng() * 0.16, 0.88 + rng() * 0.22);
    } else if (s >= 216 && s < 334) {
      // Território dos dinos: verde tropical quente e saturado
      corTmp.setHSL(0.24 + (rng() - 0.5) * 0.08, 0.20 + rng() * 0.14, 0.88 + rng() * 0.20);
    } else if (s >= 334) {
      // Chegada: vibrante e dourado
      corTmp.setHSL(0.26 + (rng() - 0.5) * 0.08, 0.18 + rng() * 0.14, 0.94 + rng() * 0.18);
    } else {
      // Entrada e rio: selva de chocolate ao entardecer
      corTmp.setHSL(0.27 + (rng() - 0.5) * 0.08, 0.16 + rng() * 0.14, 0.90 + rng() * 0.20);
    }
    return corTmp;
  }

  function corRocha() {
    corTmp.setHSL(0.08 + rng() * 0.05, 0.10 + rng() * 0.10, 0.80 + rng() * 0.24);
    return corTmp;
  }

  function escolher(arr) {
    return arr[Math.floor(rng() * arr.length)];
  }

  // 1. Pedras irregulares de meio-fio acompanhando as bordas dos segmentos da trilha
  const tiposRocha = ['rocha1', 'rocha2', 'rocha3'].filter((k) => modelos[k]);
  if (tiposRocha.length > 0) {
    for (let si = 0; si < SEGS.length; si++) {
      const seg = SEGS[si];
      for (const lado of [-1, 1]) {
        let s = seg.a + 1.2 + rng() * 1.6;
        while (s < seg.b - 1.0) {
          // Na zona 0..60 evita competir com os postes da cerca em w+0.5
          const emCerca = s >= 0 && s <= 60;
          const distExtra = emCerca ? 0.58 + rng() * 0.42 : 0.36 + rng() * 0.42;
          const x = cx(s) + lado * (seg.w + distExtra);
          const y = gy(s) - 0.22;
          const tipo = escolher(tiposRocha);
          const sx = 0.45 + rng() * 0.42;
          const sy = 0.28 + rng() * 0.24;
          const sz = 0.50 + rng() * 0.45;
          registrar(
            tipo,
            s,
            x,
            y,
            (rng() - 0.5) * 0.25,
            rng() * Math.PI * 2,
            (rng() - 0.5) * 0.25,
            sx,
            sy,
            sz,
            corRocha(),
            false
          );
          s += 2.6 + rng() * 2.4;
        }
      }
    }
  }

  // 2. População densa por pedaço de 30 m (espécies focadas por zona para poupar draw calls)
  for (let p = 0; p < pedacos.length; p++) {
    const s0 = pedacos[p].sMin;
    const s1 = pedacos[p].sMax;
    const sMed = (s0 + s1) * 0.5;
    const comp = s1 - s0;

    const ehEntrada = sMed < 84;
    const ehRio = sMed >= 84 && sMed < 150;
    const ehFloresta = sMed >= 150 && sMed < 215;
    const ehDino = sMed >= 215 && sMed < 334;
    const ehChegada = sMed >= 334;

    // Seleção enxuta de 2 a 3 espécies de árvore por pedaço (mantém draw calls baixos)
    let arvoresZona;
    if (ehFloresta) {
      arvoresZona = ['CherryBlossom_1', 'TwistedTree_1', 'CommonTree_1'];
    } else if (ehDino) {
      arvoresZona = ['TallThick_1', 'TwistedTree_1', 'CommonTree_5'];
    } else if (ehChegada) {
      arvoresZona = ['CherryBlossom_1', 'CommonTree_1'];
    } else if (ehRio) {
      arvoresZona = ['CommonTree_3', 'CommonTree_5'];
    } else {
      arvoresZona = ['CommonTree_1', 'CommonTree_3', 'TallThick_1'];
    }
    arvoresZona = arvoresZona.filter((k) => modelos[k]);

    // Camada 3: Árvores (troncos sempre a partir de 5,0 m da borda)
    const qtdArvores = ehRio ? 6 : 8;
    for (let i = 0; i < qtdArvores; i++) {
      if (arvoresZona.length === 0) break;
      const s = s0 + ((i + 0.15 + rng() * 0.7) / qtdArvores) * comp;
      const lado = i % 2 === 0 ? -1 : 1;
      const tipo = arvoresZona[i % arvoresZona.length];

      let dist = 5.4 + rng() * 11.5;
      let rotY = rng() * Math.PI * 2;
      let escBase = 0.85 + rng() * 0.34;

      if (tipo === 'TwistedTree_1') {
        // Copa inclinada para +X local: aponta para longe ou bem alto
        dist = 7.8 + rng() * 10.0;
        rotY = (lado === 1 ? 0 : Math.PI) + (rng() - 0.5) * 0.9;
        escBase = 0.78 + rng() * 0.25;
      } else if (tipo === 'CherryBlossom_1') {
        dist = 7.2 + rng() * 9.5;
        rotY = (lado === 1 ? -Math.PI * 0.5 : Math.PI * 0.5) + (rng() - 0.5) * 0.9;
        escBase = 0.80 + rng() * 0.24;
      } else if (tipo === 'TallThick_1') {
        dist = 6.8 + rng() * 10.5;
        escBase = 0.84 + rng() * 0.28;
      }

      addNoTerreno(tipo, s, lado, dist, escBase, escBase, escBase, rotY, 0.35, corFolhaZona(s), true);
    }

    // Camada 1 (rasteira, 0,6 m a 1,8 m da borda, altura até 0,8 m): samambaia HD, antúrio HD, grama, flores
    const qtdSamHD = ehRio ? 9 : 14;
    for (let i = 0; i < qtdSamHD; i++) {
      const s = s0 + rng() * comp;
      const lado = i % 2 === 0 ? -1 : 1;
      const dist = 0.65 + rng() * 3.2;
      const e = 0.85 + rng() * 0.55; // altura 0,43 a 0,70 m
      addNoTerreno('samambaia', s, lado, dist, e, e, e, rng() * Math.PI * 2, 0.06, corFolhaZona(s), false);
    }

    const qtdAnturio = ehChegada ? 12 : ehEntrada || ehFloresta ? 9 : 6;
    for (let i = 0; i < qtdAnturio; i++) {
      const s = s0 + rng() * comp;
      const lado = i % 2 === 0 ? -1 : 1;
      const dist = 0.65 + rng() * 2.4;
      const e = 0.82 + rng() * 0.45; // altura 0,46 a 0,71 m
      corTmp.setHSL(0.0 + rng() * 0.03, 0.08, 0.92 + rng() * 0.14);
      addNoTerreno('anturio', s, lado, dist, e, e, e, rng() * Math.PI * 2, 0.05, corTmp, false);
    }

    // Flores e grama alta do kit na faixa rasteira (1 tipo por pedaço nas flores para poupar draw calls)
    const tipoFlor = p % 2 === 0 ? 'Flower_3_Group' : 'Flower_4_Group';
    const qtdFlores = ehChegada ? 16 : ehEntrada || ehFloresta ? 11 : 6;
    for (let i = 0; i < qtdFlores; i++) {
      const s = s0 + rng() * comp;
      const lado = i % 2 === 0 ? -1 : 1;
      const dist = 0.72 + rng() * 3.0;
      const e = 0.42 + rng() * 0.24;
      corTmp.setRGB(0.95 + rng() * 0.12, 0.94 + rng() * 0.12, 0.94 + rng() * 0.12);
      addNoTerreno(tipoFlor, s, lado, dist, e, e, e, rng() * Math.PI * 2, 0.05, corTmp, false);
    }

    const qtdGrama = ehRio ? 7 : 12;
    for (let i = 0; i < qtdGrama; i++) {
      const s = s0 + rng() * comp;
      const lado = i % 2 === 0 ? -1 : 1;
      const dist = 0.65 + rng() * 2.6;
      const e = 0.48 + rng() * 0.28;
      addNoTerreno('Grass_Common_Tall', s, lado, dist, e, e, e, rng() * Math.PI * 2, 0.06, corFolhaZona(s), false);
    }

    // Camada 2 (média, a partir de 1,5 m da borda): calateia HD, Fern_1 (escala 0,25..0,33), moitas, tocos
    const qtdCalateia = ehRio ? 7 : 10;
    for (let i = 0; i < qtdCalateia; i++) {
      const s = s0 + rng() * comp;
      const lado = i % 2 === 0 ? -1 : 1;
      const dist = 1.55 + rng() * 4.5;
      const e = 0.95 + rng() * 0.55;
      addNoTerreno('calateia', s, lado, dist, e, e, e, rng() * Math.PI * 2, 0.08, corFolhaZona(s), false);
    }

    const qtdFern = ehDino ? 12 : 8;
    for (let i = 0; i < qtdFern; i++) {
      const s = s0 + rng() * comp;
      const lado = rng() < 0.5 ? -1 : 1;
      const dist = 1.65 + rng() * 5.8;
      const e = 0.24 + rng() * 0.09; // Fern_1 tem ~9 m -> escala ~0.3
      addNoTerreno('Fern_1', s, lado, dist, e, e, e, rng() * Math.PI * 2, 0.08, corFolhaZona(s), false);
    }

    const tipoMoita = ehChegada || ehEntrada ? 'Bush_Common_Flowers' : 'Bush_Common';
    const qtdMoitas = ehChegada ? 8 : ehRio ? 5 : 7;
    for (let i = 0; i < qtdMoitas; i++) {
      const s = s0 + rng() * comp;
      const lado = i % 2 === 0 ? -1 : 1;
      const dist = 1.65 + rng() * 5.5;
      const e = 0.72 + rng() * 0.42;
      addNoTerreno(tipoMoita, s, lado, dist, e, e, e, rng() * Math.PI * 2, 0.14, corFolhaZona(s), true);
    }

    // Plantas pré-históricas enormes (palmeiras e folhões) no território dos dinos
    if (ehDino) {
      for (let i = 0; i < 8; i++) {
        const s = s0 + rng() * comp;
        const lado = i % 2 === 0 ? -1 : 1;
        const tipo = i % 2 === 0 ? 'Plant_1_Big' : 'Plant_7_Big';
        const dist = tipo === 'Plant_1_Big' ? 3.2 + rng() * 8.5 : 1.7 + rng() * 5.0;
        const e = tipo === 'Plant_1_Big' ? 1.05 + rng() * 0.55 : 1.25 + rng() * 0.75;
        addNoTerreno(tipo, s, lado, dist, e, e, e, rng() * Math.PI * 2, 0.1, corFolhaZona(s), tipo === 'Plant_1_Big');
      }
    }

    // Rochas HD maiores nas encostas e tocos de árvore
    if (tiposRocha.length > 0) {
      const qtdRochas = ehDino ? 7 : 5;
      for (let i = 0; i < qtdRochas; i++) {
        const s = s0 + rng() * comp;
        const lado = i % 2 === 0 ? -1 : 1;
        const tipo = tiposRocha[(p + i) % tiposRocha.length];
        const dist = 2.2 + rng() * 8.5;
        const e = 0.9 + rng() * 1.1;
        addNoTerreno(tipo, s, lado, dist, e, e * (0.75 + rng() * 0.45), e, rng() * Math.PI * 2, 0.25, corRocha(), true);
      }
    }

    if (modelos.toco && !ehRio) {
      for (let i = 0; i < 2; i++) {
        const s = s0 + rng() * comp;
        const lado = i % 2 === 0 ? -1 : 1;
        const dist = 1.9 + rng() * 4.2;
        const e = 1.15 + rng() * 0.65;
        corTmp.setHSL(0.08, 0.14, 0.88 + rng() * 0.16);
        addNoTerreno('toco', s, lado, dist, e, e, e, rng() * Math.PI * 2, 0.08, corTmp, false);
      }
    }
  }

  // 3. Moldura de primeiro plano a cada ~25 m (galhos em arco acima de 7,5 m + folhas grandes nos cantos)
  // Regra estrita da câmera: NADA no corredor central abaixo de gy(s) + 7.2 m!
  const sMolduras = [54, 108, 176, 228, 292];
  const matCipo = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#2d5a24'),
    roughness: 0.85,
    metalness: 0.0,
  });
  const geoCipoUnit = new THREE.CylinderGeometry(0.036, 0.02, 1.0, 5);
  const ciposPorPedaco = pedacos.map(() => []);

  for (let m = 0; m < sMolduras.length; m++) {
    const s = sMolduras[m];
    const pIdx = pIdxDe(s);
    if (pIdx < 0 || pIdx >= pedacos.length) continue;

    const c = cx(s);
    const yChao = gy(s);
    const wBase = larguraTrilhaBase(s);
    const alc = wBase + 5.2;
    const yTopoArco = yChao + 8.4 + (m % 3) * 0.65; // sempre acima de 8.4 m sobre a pista

    // Galho grosso cruzando em arco alto (só fora da zona do rio largo)
    if (s < RIO.a || s > RIO.b) {
      const ladoOrigem = m % 2 === 0 ? -1 : 1;
      const curva = new THREE.CatmullRomCurve3([
        new THREE.Vector3(c + ladoOrigem * (alc + 4.0), yChao + 4.8, -s + 1.2),
        new THREE.Vector3(c + ladoOrigem * (wBase + 2.4), yChao + 7.6, -s + 0.4),
        new THREE.Vector3(c, yTopoArco, -s),
        new THREE.Vector3(c - ladoOrigem * (wBase + 2.6), yChao + 7.8, -s - 0.5),
        new THREE.Vector3(c - ladoOrigem * (alc + 3.8), yChao + 5.2, -s - 1.1),
      ]);
      const geoGalho = new THREE.TubeGeometry(curva, 14, 0.34, 6, false);
      const meshGalho = new THREE.Mesh(geoGalho, matCasca);
      meshGalho.castShadow = true;
      meshGalho.receiveShadow = true;
      pedacos[pIdx].grupo.add(meshGalho);

      // Cipós pendurados nas laterais do arco (instanciados por pedaço, sempre fora da câmera)
      for (let k = 0; k < 4; k++) {
        const u = k < 2 ? 0.14 + k * 0.08 : 0.78 + (k - 2) * 0.08;
        const pt = curva.getPoint(u);
        const compCipo = 2.0 + rng() * 1.8;
        pos.set(pt.x, pt.y - compCipo * 0.5, pt.z);
        quat.identity();
        esc.set(1, compCipo, 1);
        ciposPorPedaco[pIdx].push(new THREE.Matrix4().compose(pos, quat, esc));
      }
    }

    // Folhas grandes (Fern_1 / Plant_1_Big) emoldurando cantos superiores esquerdo e direito
    const tipoFolhaArco = modelos.Fern_1 ? 'Fern_1' : modelos.Plant_1_Big ? 'Plant_1_Big' : null;
    if (tipoFolhaArco) {
      const escArco = tipoFolhaArco === 'Fern_1' ? 0.36 : 0.95;
      for (const lado of [-1, 1]) {
        const distLat = (s >= RIO.a && s <= RIO.b ? 14.5 : wBase + 2.4) + rng() * 1.4;
        const xF = c + lado * distLat;
        const yF = yChao + 6.4 + rng() * 1.8;
        registrar(
          tipoFolhaArco,
          s + (rng() - 0.5) * 1.8,
          xF,
          yF,
          0.35 + rng() * 0.3,
          lado === 1 ? -Math.PI * 0.5 : Math.PI * 0.5,
          lado * 0.55,
          escArco,
          escArco,
          escArco,
          corFolhaZona(s),
          false
        );
      }
      // Folhagem coroando o alto do arco (acima de 8.0 m)
      if (s < RIO.a || s > RIO.b) {
        registrar(
          tipoFolhaArco,
          s,
          c + (rng() - 0.5) * 2.5,
          yTopoArco - 0.2,
          0.45,
          rng() * Math.PI * 2,
          0.15,
          escArco * 0.9,
          escArco * 0.9,
          escArco * 0.9,
          corFolhaZona(s),
          false
        );
      }
    }
  }

  // 4. Constrói os InstancedMesh finais por pedaço (incluindo cipós das molduras)
  for (let p = 0; p < pedacos.length; p++) {
    const grupo = pedacos[p].grupo;
    const listaCipos = ciposPorPedaco[p];
    if (listaCipos.length > 0) {
      const instCipo = new THREE.InstancedMesh(geoCipoUnit, matCipo, listaCipos.length);
      for (let i = 0; i < listaCipos.length; i++) {
        instCipo.setMatrixAt(i, listaCipos[i]);
      }
      instCipo.instanceMatrix.needsUpdate = true;
      instCipo.computeBoundingSphere();
      grupo.add(instCipo);
    }
    for (const [chave, lista] of mapas[p].entries()) {
      if (lista.length === 0) continue;
      const sep = chave.lastIndexOf('|');
      const tipo = chave.slice(0, sep);
      const sombra = chave.slice(sep + 1) === '1';
      const mod = modelos[tipo];
      if (!mod) continue;

      for (const parte of mod.partes) {
        const inst = new THREE.InstancedMesh(parte.geometry, parte.material, lista.length);
        for (let i = 0; i < lista.length; i++) {
          inst.setMatrixAt(i, lista[i].mat4);
          inst.setColorAt(i, lista[i].cor);
        }
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.computeBoundingSphere();
        inst.frustumCulled = true;
        inst.castShadow = sombra;
        inst.receiveShadow = !parte.ehFolha && (tipo.startsWith('rocha') || tipo === 'toco');
        grupo.add(inst);
        if (RE_MIUDO.test(tipo)) (pedacos[p].miudos ??= []).push(inst);
      }
    }
  }
}

// ============================================================================
// Dinossauros animados ao fundo (18 a 26 m, em clareiras da zona 215..334)
// ============================================================================
// Capim próprio: tufos de 6 lâminas curvas (24 triângulos), cor por zona, some junto com os miúdos
function popularCapim(pedacos, uniformsFolha) {
  const rng = criarRng(4711);
  const P = [], C = [], N = [], I = [];
  for (let l = 0; l < 6; l++) {
    const a = l * 1.05 + 0.3, r = 0.05 + 0.1 * ((l * 37 % 10) / 10), alt = 0.34 + 0.26 * ((l * 53 % 10) / 10), inc = 0.12 + 0.16 * ((l * 29 % 10) / 10);
    const ca = Math.cos(a), sa = Math.sin(a), b = P.length / 3;
    for (let j = 0; j < 3; j++) {
      const v = j / 2, larg = 0.034 * (1 - v * 0.92), av = r + inc * v * v;
      for (const q of [-1, 1]) {
        P.push(ca * av - sa * larg * q, alt * v, sa * av + ca * larg * q);
        N.push(ca * 0.25, 0.95, sa * 0.25);
        const luz = 0.34 + 0.66 * v; C.push(luz, luz, luz * 0.9);
      }
    }
    I.push(b, b + 1, b + 3, b, b + 3, b + 2, b + 2, b + 3, b + 5, b + 2, b + 5, b + 4);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  geo.setIndex(I);
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTempoVento = uniformsFolha.uTempoVento;
    sh.vertexShader = 'uniform float uTempoVento;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 pI = instanceMatrix[3].xyz;
      float vv = sin(uTempoVento * 1.9 + pI.x * 0.7 + pI.z * 0.45) + 0.4 * sin(uTempoVento * 4.3 + pI.x * 2.1);
      transformed.x += vv * 0.07 * position.y; transformed.z += vv * 0.04 * position.y;`);
  };
  const m4 = new THREE.Matrix4(), pos = new THREE.Vector3(), quat = new THREE.Quaternion(), esc = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), cor = new THREE.Color();
  for (const p of pedacos) {
    const mats = [], cores = [];
    for (let i = 0; i < 900; i++) {
      const s = p.sMin + rng() * (p.sMax - p.sMin), lado = rng() < 0.5 ? -1 : 1;
      if (fatorRio(s) > 0.02 || s > 366) continue;
      const d = 0.15 + 8.5 * Math.pow(rng(), 1.5);
      // manchas: capim cresce em touceiras, não uniforme
      if (Math.sin(s * 0.55 + lado * 2) + Math.sin(s * 0.21 + d * 0.9) < -0.75 + rng() * 0.7) continue;
      const x = cx(s) + lado * (bordaInterna(s) + d);
      const naTerra = SEGS_TERRA.some((g) => s >= g.a + 0.3 && s <= g.b - 0.3);
      if (!naTerra || estaEmAreaReservada(s, x, d)) continue;
      const e = 0.6 + rng() * 0.75;
      pos.set(x, alturaTerreno(s, x) - 0.03, -s); quat.setFromAxisAngle(Y, rng() * 6.28); esc.set(e, e * (0.8 + rng() * 0.5), e);
      mats.push(m4.compose(pos, quat, esc).clone());
      if (s > 150 && s < 216) cor.setHSL(0.42 + rng() * 0.08, 0.5, 0.34 + rng() * 0.1);
      else if (s >= 216 && s < 334) cor.setHSL(0.17 + rng() * 0.07, 0.58, 0.36 + rng() * 0.1);
      else cor.setHSL(0.23 + rng() * 0.07, 0.6, 0.36 + rng() * 0.12);
      cores.push(cor.clone());
    }
    if (!mats.length) continue;
    const inst = new THREE.InstancedMesh(geo, mat, mats.length);
    mats.forEach((m, i) => { inst.setMatrixAt(i, m); inst.setColorAt(i, cores[i]); });
    inst.computeBoundingSphere(); inst.receiveShadow = true;
    p.grupo.add(inst); (p.miudos ??= []).push(inst);
  }
}

function criarDinossaurosFundo(cena, gltfApato, gltfPara) {
  const dinos = [];

  function instanciar(gltf, alturaAlvo, s, x, rotY, faseTempo, corBase, ehCopia) {
    if (!gltf || !gltf.scene) return;
    const modelo = ehCopia ? SkeletonUtils.clone(gltf.scene) : gltf.scene;

    modelo.traverse((obj) => {
      if (!obj.isMesh) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const novos = mats.map((m) => {
        const novo = m && m.isMeshStandardMaterial
          ? m.clone()
          : new THREE.MeshStandardMaterial({
              color: m && m.color ? m.color.clone() : new THREE.Color(0xffffff),
              map: (m && m.map) || null,
              normalMap: (m && m.normalMap) || null,
            });
        // Clareia materiais muito escuros preservando contraste natural
        const lum = (novo.color.r + novo.color.g + novo.color.b) / 3;
        if (!novo.map || lum < 0.22) {
          novo.color.set(corBase).multiplyScalar(0.65 + Math.min(0.55, lum * 3.5));
        }
        novo.roughness = 0.72;
        novo.metalness = 0.04;
        novo.envMapIntensity = 0.7;
        return novo;
      });
      obj.material = Array.isArray(obj.material) ? novos : novos[0];
      obj.castShadow = false; // longe da pista (> 18 m)
      obj.receiveShadow = true;
      if (obj.isSkinnedMesh) {
        obj.frustumCulled = false;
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
      mixer.clipAction(clip).play();
      mixer.update(0.15 + faseTempo);
    }

    // Normaliza altura exata (9 m Apatosaurus, 5 m Parasaurolophus) via Box3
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
      modelo.scale.multiplyScalar(alturaAlvo / tam.y);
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

    dinos.push({ grupo, mixer, s });
  }

  instanciar(gltfApato, 9.0, 238, cx(238) - 21.0, 1.15, 0.0, 0x5b8fa8, false);
  instanciar(gltfPara, 5.0, 262, cx(262) + 19.5, -1.05, 0.7, 0x6ea650, false);
  instanciar(gltfApato, 9.0, 296, cx(296) + 22.0, -1.25, 1.5, 0x53849b, true);
  instanciar(gltfPara, 5.0, 318, cx(318) - 20.0, 1.05, 2.2, 0x7ab254, true);

  return dinos;
}

// ============================================================================
// Estátua do Gigante Semeador em s=384 sobre o pedestal (12,6 m, iluminada)
// ============================================================================
function criarEstatuaGigante(cena, gltfGigante, matPenhasco) {
  const s = 384;
  const grupo = new THREE.Group();
  // Pedestal do marcos.js tem 1 m de altura em s=384, x=cx(384)
  grupo.position.set(cx(s), gy(s) + 1.0, -s);

  if (gltfGigante && gltfGigante.scene) {
    const modelo = gltfGigante.scene;
    modelo.traverse((obj) => {
      if (!obj.isMesh) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const novos = mats.map((m) => {
        const novo = m && m.isMeshStandardMaterial
          ? m.clone()
          : new THREE.MeshStandardMaterial({
              color: m && m.color ? m.color.clone() : new THREE.Color('#e0b96a'),
              map: (m && m.map) || null,
              normalMap: (m && m.normalMap) || null,
            });
        // Realce dourado quente para a estátua parecer banhada pela luz do pôr do sol
        novo.emissive = new THREE.Color('#6b4114');
        novo.emissiveIntensity = 0.24;
        novo.roughness = Math.min(0.68, novo.roughness !== undefined ? novo.roughness : 0.62);
        novo.metalness = Math.max(0.18, novo.metalness !== undefined ? novo.metalness : 0.22);
        novo.envMapIntensity = 1.1;
        return novo;
      });
      obj.material = Array.isArray(obj.material) ? novos : novos[0];
      obj.castShadow = true;
      obj.receiveShadow = true;
    });

    // Garante base exata em y=0 preservando os 12,6 m originais e frente em +z
    modelo.updateMatrixWorld(true);
    const caixa = new THREE.Box3().setFromObject(modelo);
    if (Number.isFinite(caixa.min.y) && Math.abs(caixa.min.y) > 0.05) {
      modelo.position.y -= caixa.min.y;
    }
    grupo.add(modelo);
  } else {
    // Reserva escultural caso gigante.glb não carregue
    const matOuro = new THREE.MeshStandardMaterial({
      color: '#d8ad56',
      emissive: '#5e3b10',
      emissiveIntensity: 0.25,
      roughness: 0.55,
      metalness: 0.35,
    });
    const corpo = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.3, 8.8, 10), matPenhasco);
    corpo.position.y = 4.4;
    corpo.castShadow = true;
    grupo.add(corpo);
    const cab = new THREE.Mesh(new THREE.SphereGeometry(1.15, 12, 10), matOuro);
    cab.position.y = 9.9;
    grupo.add(cab);
    const cacau = new THREE.Mesh(new THREE.SphereGeometry(1.0, 12, 10), matOuro);
    cacau.scale.set(0.85, 1.35, 0.85);
    cacau.position.set(0, 11.7, 0.4);
    grupo.add(cacau);
  }

  // Feixe e resplendor dourado aditivo suave atrás da estátua (sem criar Light extra)
  const uniformsHalo = {
    uTempo: { value: 0 },
    uSolCor: { value: clima.sol },
    uNebCor: { value: clima.neb },
    uNebDen: { value: clima.den },
  };
  const matHalo = new THREE.ShaderMaterial({
    uniforms: uniformsHalo,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTempo;
      uniform vec3 uSolCor;
      uniform vec3 uNebCor;
      uniform float uNebDen;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      ${GLSL_NEBLINA_EXP2}
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p * vec2(1.1, 0.95));
        if (r > 1.0) discard;
        float ang = atan(p.y, p.x);
        float raios = 0.72 + 0.28 * sin(ang * 10.0 + uTempo * 0.45) * cos(ang * 6.0 - uTempo * 0.3);
        float brilho = pow(1.0 - r, 2.4) * raios;
        float pulso = 0.88 + 0.12 * sin(uTempo * 1.9);
        float alpha = brilho * 0.38 * pulso;
        float fNeb = calcNeblinaExp2(vWorldPos, uNebDen);
        vec3 cor = mix(uSolCor * vec3(1.45, 1.18, 0.72), uNebCor * 0.3, fNeb * 0.65);
        gl_FragColor = vec4(cor * alpha, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });

  const halo = new THREE.Mesh(new THREE.PlaneGeometry(16.0, 16.0), matHalo);
  halo.position.set(0, 8.8, -1.6);
  halo.renderOrder = 2;
  grupo.add(halo);

  cena.add(grupo);

  return {
    grupo,
    s,
    atualizar(t) {
      uniformsHalo.uTempo.value = t;
      uniformsHalo.uNebDen.value = clima.den;
    },
  };
}

// ============================================================================
// Silhuetas de montanhas ao fundo em 2 planos de profundidade (cor linear + fog)
// ============================================================================
function criarMontanhasDistantes(cena) {
  const pos = [];
  const dados = []; // x: altura normalizada (0 base, 1 pico), y: camada (0 perto, 1 longe)
  const idx = [];

  const camadas = [
    { raio: 138, segs: 48, yBase: -18, altMin: 24, altMax: 52, camada: 0, sem: 501 },
    { raio: 178, segs: 56, yBase: -22, altMin: 36, altMax: 78, camada: 1, sem: 709 },
  ];

  for (let c = 0; c < camadas.length; c++) {
    const cam = camadas[c];
    const rng = criarRng(cam.sem);
    const n = cam.segs;
    const baseVert = pos.length / 3;

    // Suaviza picos para silhuetas orgânicas de cordilheira tropical
    const alturas = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2;
      const fatorLado = 0.62 + 0.38 * Math.abs(Math.cos(ang));
      const serra = 0.5 + 0.5 * Math.sin(ang * 5.0 + c * 2.1) * Math.cos(ang * 3.0 - c);
      alturas[i] = lerp(cam.altMin, cam.altMax, serra * 0.65 + rng() * 0.35) * fatorLado;
    }

    for (let i = 0; i <= n; i++) {
      const iMod = i % n;
      const ang = (i / n) * Math.PI * 2;
      const x = Math.cos(ang) * cam.raio;
      const z = Math.sin(ang) * cam.raio;
      const alt = (alturas[(iMod - 1 + n) % n] + alturas[iMod] * 2 + alturas[(iMod + 1) % n]) * 0.25;

      pos.push(x, cam.yBase, z);
      dados.push(0.0, cam.camada);

      pos.push(x, alt, z);
      dados.push(1.0, cam.camada);
    }

    for (let i = 0; i < n; i++) {
      const i0 = baseVert + i * 2;
      const i1 = i0 + 2;
      idx.push(i0, i1, i1 + 1, i0, i1 + 1, i0 + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aDados', new THREE.Float32BufferAttribute(dados, 2));
  geo.setIndex(idx);

  const uniforms = {
    uSolDir: { value: SOL_DIR },
    uSolCor: { value: clima.sol },
    uAltoCor: { value: clima.alto },
    uBaixoCor: { value: clima.baixo },
    uNebCor: { value: clima.neb },
    uNebDen: { value: clima.den },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec2 aDados;
      varying float vAlt;
      varying float vCamada;
      varying vec3 vWorldPos;
      void main() {
        vAlt = aDados.x;
        vCamada = aDados.y;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSolDir;
      uniform vec3 uSolCor;
      uniform vec3 uAltoCor;
      uniform vec3 uBaixoCor;
      uniform vec3 uNebCor;
      uniform float uNebDen;
      varying float vAlt;
      varying float vCamada;
      varying vec3 vWorldPos;
      ${GLSL_NEBLINA_EXP2}
      void main() {
        vec3 dir = normalize(vWorldPos - cameraPosition);
        float contra = pow(clamp(dot(dir, uSolDir) * 0.5 + 0.5, 0.0, 1.0), 4.0);

        // Sombra fria de selva distante separada em 2 planos
        vec3 corPerto = mix(vec3(0.06, 0.14, 0.16), vec3(0.11, 0.22, 0.20), vAlt);
        vec3 corLonge = mix(uAltoCor * 0.28, uBaixoCor * 0.42, vAlt);
        vec3 cor = mix(corPerto, corLonge, vCamada * 0.65);

        // Borda quente do sol nas cristas em contraluz
        cor += uSolCor * contra * smoothstep(0.55, 1.0, vAlt) * (0.28 - vCamada * 0.08);

        // Névoa atmosférica + mistura suave da base com o horizonte
        float fNeb = calcNeblinaExp2(vWorldPos, uNebDen * (0.62 + vCamada * 0.22));
        float fBase = 1.0 - smoothstep(0.0, 0.48, vAlt);
        cor = mix(cor, uNebCor, clamp(max(fNeb, fBase * 0.85), 0.0, 0.96));

        gl_FragColor = vec4(cor, 1.0);
      }
    `,
    side: THREE.DoubleSide,
    depthWrite: true,
    toneMapped: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  cena.add(mesh);

  return {
    mesh,
    atualizar(s) {
      mesh.position.set(cx(s) * 0.22, 0, -s);
      uniforms.uNebDen.value = clima.den;
    },
  };
}

// ============================================================================
// Vida ambiente animada 100% na GPU (sem alocações por quadro)
// ============================================================================

// 1. Folhas e pólen caindo perto da câmera (1 Points)
function criarFolhasEPolen(cena) {
  const qtd = 260;
  const rng = criarRng(441122);

  const pos = new Float32Array(qtd * 3);
  const seed = new Float32Array(qtd * 4); // x: fase, y: velQueda, z: tipo (0=polen, 1=folha), w: tamanho

  for (let i = 0; i < qtd; i++) {
    pos[i * 3] = (rng() - 0.5) * 34.0;
    pos[i * 3 + 1] = rng() * 14.0;
    pos[i * 3 + 2] = (rng() - 0.5) * 46.0;

    const ehFolha = i % 2 === 0 ? 1.0 : 0.0;
    seed[i * 4] = rng() * 6.28318;
    seed[i * 4 + 1] = ehFolha > 0.5 ? 0.55 + rng() * 0.65 : 0.16 + rng() * 0.24;
    seed[i * 4 + 2] = ehFolha;
    seed[i * 4 + 3] = ehFolha > 0.5 ? 0.24 + rng() * 0.18 : 0.14 + rng() * 0.14;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));

  const centroVec = new THREE.Vector3();
  const uniforms = {
    uTempo: { value: 0 },
    uCentro: { value: centroVec },
    uSolCor: { value: clima.sol },
    uNebCor: { value: clima.neb },
    uNebDen: { value: clima.den },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTempo;
      uniform vec3 uCentro;
      varying float vTipo;
      varying float vFase;
      varying vec3 vWorldPos;

      void main() {
        vTipo = aSeed.z;
        vFase = aSeed.x + uTempo * (1.2 + aSeed.y);

        // Volume toroidal que acompanha o jogador continuamente
        vec3 box = vec3(34.0, 14.0, 46.0);
        vec3 p = position;
        p.y -= uTempo * aSeed.y;
        p.x += sin(uTempo * 0.75 + aSeed.x) * (1.1 + aSeed.z * 0.9);
        p.z += cos(uTempo * 0.62 + aSeed.x * 1.4) * (0.9 + aSeed.z * 0.7);

        vec3 rel = mod(p - uCentro + box * 0.5, box) - box * 0.5;
        vec3 wp = uCentro + rel + vec3(0.0, 5.2, -6.0);
        vWorldPos = wp;

        vec4 mv = viewMatrix * vec4(wp, 1.0);
        float dist = max(1.5, -mv.z);
        gl_PointSize = clamp((aSeed.w * 260.0) / dist, 2.0, 18.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSolCor;
      uniform vec3 uNebCor;
      uniform float uNebDen;
      varying float vTipo;
      varying float vFase;
      varying vec3 vWorldPos;
      ${GLSL_NEBLINA_EXP2}

      void main() {
        vec2 uv = gl_PointCoord * 2.0 - 1.0;
        float alpha = 0.0;
        vec3 cor = vec3(0.0);

        if (vTipo > 0.5) {
          // Folhinha caindo em rotação
          float c = cos(vFase);
          float s = sin(vFase);
          vec2 q = mat2(c, -s, s, c) * uv;
          float d = length(vec2(q.x * 1.0, q.y * 2.05));
          if (d > 1.0) discard;
          alpha = smoothstep(1.0, 0.55, d) * 0.92;
          cor = mix(vec3(0.18, 0.42, 0.09), vec3(0.68, 0.48, 0.10), 0.5 + 0.5 * sin(vFase * 0.7));
          cor *= (0.65 + 0.55 * uSolCor);
        } else {
          // Pólen luminoso macio (passa ligeiramente de 1.0 para pegar bloom sutil)
          float d = length(uv);
          if (d > 1.0) discard;
          alpha = pow(1.0 - d, 2.2) * 0.78;
          cor = uSolCor * vec3(1.35, 1.25, 0.88);
        }

        // Fade suave perto da câmera e longe
        float distCam = length(vWorldPos - cameraPosition);
        alpha *= smoothstep(2.0, 5.5, distCam) * (1.0 - smoothstep(28.0, 42.0, distCam));
        if (alpha < 0.02) discard;

        float fNeb = calcNeblinaExp2(vWorldPos, uNebDen);
        cor = mix(cor, uNebCor, fNeb * 0.75);
        gl_FragColor = vec4(cor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });

  const pontos = new THREE.Points(geo, mat);
  pontos.frustumCulled = false;
  pontos.renderOrder = 3;
  cena.add(pontos);

  return {
    atualizar(t, s) {
      uniforms.uTempo.value = t;
      uniforms.uNebDen.value = clima.den;
      centroVec.set(cx(s), gy(s), -s);
    },
  };
}

// 2. Passarinhos distantes simples (1 InstancedMesh, batida de asas e órbita na GPU)
function criarPassarinhos(cena) {
  const qtd = 16;
  const rng = criarRng(77012);

  // Geometria mínima em V (4 triângulos por pássaro)
  const geo = new THREE.BufferGeometry();
  const verts = new Float32Array([
    // Asa esquerda
    0.0, 0.0, 0.16, -0.55, 0.0, -0.08, 0.0, 0.0, -0.18,
    -0.55, 0.0, -0.08, -0.82, 0.0, -0.22, 0.0, 0.0, -0.18,
    // Asa direita
    0.0, 0.0, 0.16, 0.0, 0.0, -0.18, 0.55, 0.0, -0.08,
    0.55, 0.0, -0.08, 0.0, 0.0, -0.18, 0.82, 0.0, -0.22,
  ]);
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));

  const aOrbita = new Float32Array(qtd * 4); // x: raio, y: velAng, z: fase, w: altura
  const aDesloc = new Float32Array(qtd * 3); // x: offX, y: offZ, z: escala

  for (let i = 0; i < qtd; i++) {
    aOrbita[i * 4] = 14.0 + rng() * 20.0;
    aOrbita[i * 4 + 1] = (rng() < 0.5 ? 1 : -1) * (0.24 + rng() * 0.22);
    aOrbita[i * 4 + 2] = rng() * Math.PI * 2;
    aOrbita[i * 4 + 3] = 21.0 + rng() * 14.0;

    aDesloc[i * 3] = (rng() - 0.5) * 32.0;
    aDesloc[i * 3 + 1] = -20.0 - rng() * 55.0;
    aDesloc[i * 3 + 2] = 0.75 + rng() * 0.55;
  }

  geo.setAttribute('aOrbita', new THREE.InstancedBufferAttribute(aOrbita, 4));
  geo.setAttribute('aDesloc', new THREE.InstancedBufferAttribute(aDesloc, 3));

  const uniforms = {
    uTempo: { value: 0 },
    uCentroZ: { value: 0 },
    uNebCor: { value: clima.neb },
    uNebDen: { value: clima.den },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec4 aOrbita;
      attribute vec3 aDesloc;
      uniform float uTempo;
      uniform float uCentroZ;
      varying vec3 vWorldPos;

      void main() {
        float ang = aOrbita.z + uTempo * aOrbita.y;
        float raio = aOrbita.x;

        // Batida de asas articulada pela distância do eixo central
        vec3 p = position * aDesloc.z;
        float bate = sin(uTempo * 8.5 + aOrbita.z * 5.0) * abs(position.x) * 0.42;
        p.y += bate;

        // Direção tangente ao círculo de voo
        float sgn = aOrbita.y >= 0.0 ? 1.0 : -1.0;
        vec2 frente = normalize(vec2(-sin(ang) * sgn, cos(ang) * sgn));
        vec2 dir = vec2(frente.y, -frente.x);

        vec3 wp;
        wp.x = aDesloc.x + cos(ang) * raio + dir.x * p.x + frente.x * p.z;
        wp.y = aOrbita.w + sin(uTempo * 0.9 + aOrbita.z) * 1.4 + p.y;
        wp.z = uCentroZ + aDesloc.y + sin(ang) * raio + dir.y * p.x + frente.y * p.z;
        vWorldPos = wp;

        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uNebCor;
      uniform float uNebDen;
      varying vec3 vWorldPos;
      ${GLSL_NEBLINA_EXP2}
      void main() {
        // Silhueta escura quente contrastando com o céu do entardecer
        vec3 cor = vec3(0.07, 0.06, 0.09);
        float fNeb = calcNeblinaExp2(vWorldPos, uNebDen * 0.8);
        cor = mix(cor, uNebCor, fNeb);
        gl_FragColor = vec4(cor, 1.0);
      }
    `,
    side: THREE.DoubleSide,
    toneMapped: false,
  });

  const mesh = new THREE.InstancedMesh(geo, mat, qtd);
  for (let i = 0; i < qtd; i++) {
    mesh.setMatrixAt(i, IDENTIDADE);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  cena.add(mesh);

  return {
    atualizar(t, s) {
      uniforms.uTempo.value = t;
      uniforms.uCentroZ.value = -s;
      uniforms.uNebDen.value = clima.den;
    },
  };
}

// 3. Borboletas coloridas nas zonas floridas (1 InstancedMesh animado no shader)
function criarBorboletas(cena) {
  const qtd = 48;
  const rng = criarRng(334455);

  const geo = new THREE.BufferGeometry();
  const verts = new Float32Array([
    // Asa esquerda (superior e inferior)
    0.0, 0.0, 0.06, -0.18, 0.0, 0.14, -0.14, 0.0, -0.02,
    0.0, 0.0, 0.0, -0.14, 0.0, -0.02, -0.09, 0.0, -0.14,
    // Asa direita
    0.0, 0.0, 0.06, 0.14, 0.0, -0.02, 0.18, 0.0, 0.14,
    0.0, 0.0, 0.0, 0.09, 0.0, -0.14, 0.14, 0.0, -0.02,
  ]);
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));

  const aBase = new Float32Array(qtd * 3);
  const aCor = new Float32Array(qtd * 3);
  const aPar = new Float32Array(qtd * 4); // x: fase, y: raio, z: vel, w: escala

  const paleta = [
    new THREE.Color('#ffcc33'),
    new THREE.Color('#ff7a29'),
    new THREE.Color('#42c6ff'),
    new THREE.Color('#ff66b5'),
  ];

  // Distribui nas áreas floridas (entrada, floresta encantada e chegada)
  const faixas = [
    [4, 76],
    [152, 212],
    [338, 382],
  ];

  for (let i = 0; i < qtd; i++) {
    const f = faixas[i % faixas.length];
    const s = lerp(f[0], f[1], rng());
    const lado = i % 2 === 0 ? -1 : 1;
    const x = cx(s) + lado * (bordaInterna(s) + 0.7 + rng() * 3.6);
    const y = alturaTerreno(s, x) + 1.0 + rng() * 1.9;

    aBase[i * 3] = x;
    aBase[i * 3 + 1] = y;
    aBase[i * 3 + 2] = -s;

    const c = paleta[i % paleta.length];
    aCor[i * 3] = c.r;
    aCor[i * 3 + 1] = c.g;
    aCor[i * 3 + 2] = c.b;

    aPar[i * 4] = rng() * Math.PI * 2;
    aPar[i * 4 + 1] = 0.7 + rng() * 1.35;
    aPar[i * 4 + 2] = 0.8 + rng() * 0.9;
    aPar[i * 4 + 3] = 0.85 + rng() * 0.55;
  }

  geo.setAttribute('aBase', new THREE.InstancedBufferAttribute(aBase, 3));
  geo.setAttribute('aCor', new THREE.InstancedBufferAttribute(aCor, 3));
  geo.setAttribute('aPar', new THREE.InstancedBufferAttribute(aPar, 4));

  const uniforms = {
    uTempo: { value: 0 },
    uSolCor: { value: clima.sol },
    uNebCor: { value: clima.neb },
    uNebDen: { value: clima.den },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec3 aBase;
      attribute vec3 aCor;
      attribute vec4 aPar;
      uniform float uTempo;
      varying vec3 vCor;
      varying vec3 vWorldPos;

      void main() {
        vCor = aCor;
        float t = uTempo * aPar.z + aPar.x;

        // Batida rápida das asas girando ao redor do corpo
        float angAsa = sin(uTempo * 15.0 + aPar.x * 7.0) * 1.05;
        float sgn = position.x >= 0.0 ? 1.0 : -1.0;
        float ca = cos(angAsa);
        float sa = sin(angAsa);
        vec3 p = position * aPar.w;
        float ax = abs(p.x);
        p.x = sgn * ax * ca;
        p.y = ax * sa;

        // Trajetória em oito suave
        vec3 centro = aBase + vec3(
          sin(t) * aPar.y,
          sin(t * 2.1) * 0.45,
          cos(t * 0.85) * aPar.y
        );
        float yaw = atan(cos(t) * aPar.y, -sin(t * 0.85) * aPar.y * 0.85);
        float cy = cos(yaw);
        float sy = sin(yaw);
        vec3 rotP = vec3(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy);

        vec3 wp = centro + rotP;
        vWorldPos = wp;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSolCor;
      uniform vec3 uNebCor;
      uniform float uNebDen;
      varying vec3 vCor;
      varying vec3 vWorldPos;
      ${GLSL_NEBLINA_EXP2}
      void main() {
        vec3 cor = vCor * (0.45 + 0.65 * uSolCor);
        float fNeb = calcNeblinaExp2(vWorldPos, uNebDen);
        cor = mix(cor, uNebCor, fNeb);
        gl_FragColor = vec4(cor, 1.0);
      }
    `,
    side: THREE.DoubleSide,
    toneMapped: false,
  });

  const mesh = new THREE.InstancedMesh(geo, mat, qtd);
  for (let i = 0; i < qtd; i++) {
    mesh.setMatrixAt(i, IDENTIDADE);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  cena.add(mesh);

  return {
    atualizar(t) {
      uniforms.uTempo.value = t;
      uniforms.uNebDen.value = clima.den;
    },
  };
}

// ============================================================================
// Ponto de entrada principal: criarMundo(cena, loader, renderer)
// ============================================================================
export async function criarMundo(cena, loader, renderer) {
  const texLoader = new THREE.TextureLoader();
  const maxAniso = Math.min(
    8,
    (renderer && renderer.capabilities && renderer.capabilities.getMaxAnisotropy)
      ? renderer.capabilities.getMaxAnisotropy()
      : 4
  );

  // Uniforms compartilhados de vento e contraluz para todas as folhas
  const uniformsFolha = {
    uTempoVento: { value: 0 },
    uSolDirFolha: { value: SOL_DIR },
    uSolCorFolha: { value: clima.sol },
    uSolForcaFolha: { value: clima.fs },
  };

  // Lista dos modelos do kit usados nas zonas
  const nomesKit = [
    'CommonTree_1',
    'CommonTree_3',
    'CommonTree_5',
    'TwistedTree_1',
    'CherryBlossom_1',
    'TallThick_1',
    'Bush_Common',
    'Bush_Common_Flowers',
    'Flower_3_Group',
    'Flower_4_Group',
    'Fern_1',
    'Plant_1_Big',
    'Plant_7_Big',
    'Grass_Common_Tall',
  ];

  const nomesHD = [
    'paredao_m',
    'paredao_l',
    'rocha1',
    'rocha2',
    'rocha3',
    'rocha1_l',
    'rocha2_l',
    'rocha3_l',
    'samambaia',
    'anturio',
    'calateia',
    'toco',
  ];

  // Carregamento paralelo de todas as texturas HD e modelos (nenhuma falha derruba o jogo)
  const [
    pbrCobble,
    pbrCliff,
    pbrGround,
    pbrRock,
    gltfApato,
    gltfPara,
    gltfGigante,
    ...gltfsResto
  ] = await Promise.all([
    carregarConjuntoPBR(texLoader, 'img/hd/mossy_cobblestone', 1, 1, maxAniso, 'cobblestone'),
    carregarConjuntoPBR(texLoader, 'img/hd/cliff_side', 1, 1, maxAniso, 'cliff'),
    carregarConjuntoPBR(texLoader, 'img/hd/forest_ground_04', 1, 1, maxAniso, 'ground'),
    carregarConjuntoPBR(texLoader, 'img/hd/mossy_rock', 1, 1, maxAniso, 'rock'),
    carregarModeloSeguro(loader, 'modelos/hd/Apatosaurus.glb', 'modelos/Apatosaurus.glb'),
    carregarModeloSeguro(loader, 'modelos/hd/Parasaurolophus.glb', 'modelos/Parasaurolophus.glb'),
    carregarModeloSeguro(loader, 'modelos/hd/gigante.glb'),
    ...nomesHD.map((nome) => carregarModeloSeguro(loader, `modelos/hd/${nome}.glb`)),
    ...nomesKit.map((nome) => carregarModeloSeguro(loader, /Tree|Cherry|TallThick/.test(nome) ? `modelos/hd/arvores/${nome}.gltf` : `modelos/kit/${nome}.gltf`)),
  ]);

  const gltfsHD = gltfsResto.slice(0, nomesHD.length);
  const gltfsKit = gltfsResto.slice(nomesHD.length);

  // Materiais PBR principais
  const matPiso = criarMaterialTrilha(pbrCobble, pbrGround);
  const matPenhasco = new THREE.MeshStandardMaterial({
    map: pbrCliff.cor,
    normalMap: pbrCliff.normal,
    normalScale: new THREE.Vector2(1.25, 1.25),
    aoMap: pbrCliff.arm,
    aoMapIntensity: 0.9,
    roughnessMap: pbrCliff.arm,
    metalnessMap: pbrCliff.arm,
    roughness: 0.95,
    metalness: 0.04,
    color: new THREE.Color('#dec8aa'),
  });
  const matTerreno = criarMaterialTerreno(pbrGround, pbrRock);

  // Materiais compartilhados passados para js/marcos.js (pedra, casca, musgo)
  const texCasca = criarTexturasCasca(maxAniso);
  const matCasca = new THREE.MeshStandardMaterial({
    map: texCasca.map,
    normalMap: texCasca.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughness: 0.9,
    metalness: 0.02,
    color: new THREE.Color('#c8a888'),
  });
  const matPedraMarcos = new THREE.MeshStandardMaterial({
    map: pbrRock.cor,
    normalMap: pbrRock.normal,
    normalScale: new THREE.Vector2(1.1, 1.1),
    aoMap: pbrRock.arm,
    roughnessMap: pbrRock.arm,
    roughness: 0.92,
    metalness: 0.04,
    color: new THREE.Color('#d2c5b0'),
  });
  const matMusgoMarcos = new THREE.MeshStandardMaterial({
    map: pbrGround.cor,
    normalMap: pbrGround.normal,
    normalScale: new THREE.Vector2(0.95, 0.95),
    aoMap: pbrGround.arm,
    roughnessMap: pbrGround.arm,
    roughness: 0.94,
    metalness: 0.0,
    color: new THREE.Color('#84b856'),
  });

  // Extrai geometrias e materiais PBR prontos para InstancedMesh
  const modelos = {};
  for (let i = 0; i < nomesHD.length; i++) {
    const nome = nomesHD[i];
    const ehPlantaHD = nome === 'samambaia' || nome === 'anturio' || nome === 'calateia';
    const extraido = extrairPartesModelo(gltfsHD[i], uniformsFolha, {
      forcarFolha: ehPlantaHD,
      nuncaFolha: !ehPlantaHD,
      forcaVento: ehPlantaHD ? 1.15 : 0.0,
      forcaSss: ehPlantaHD ? 1.1 : 0.0,
    });
    if (extraido) modelos[nome] = extraido;
  }

  for (let i = 0; i < nomesKit.length; i++) {
    const nome = nomesKit[i];
    const ehPlantaToda =
      nome === 'Fern_1' ||
      nome === 'Plant_1_Big' ||
      nome === 'Plant_7_Big' ||
      nome === 'Grass_Common_Tall' ||
      nome === 'Flower_3_Group' ||
      nome === 'Flower_4_Group';
    const extraido = extrairPartesModelo(gltfsKit[i], uniformsFolha, {
      forcarFolha: ehPlantaToda,
      forcaVento: nome === 'Fern_1' ? 0.45 : ehPlantaToda ? 0.95 : 0.65,
      forcaSss: 1.0,
    });
    if (extraido) modelos[nome] = extraido;
  }

  // Malhas leves emprestam o material da versão cheia
  for (const [leve, cheia] of [['paredao_l', 'paredao_m'], ['rocha1_l', 'rocha1'], ['rocha2_l', 'rocha2'], ['rocha3_l', 'rocha3']]) {
    if (!modelos[leve] || !modelos[cheia]) { delete modelos[leve]; continue; }
    modelos[leve].partes.forEach((p) => { p.material = modelos[cheia].partes[0].material; });
  }
  const modeloParedao = modelos.paredao_m || criarParedaoReserva(matPenhasco);

  // 1. Trilha principal (topo exato em gy(s), largura w)
  const segmentosTrilha = criarTrilha(cena, matPiso, matPenhasco);

  // 2. Pedaços de ~30 m com terreno lateral fechando buracos e margens do rio
  const pedacos = [];
  for (let s0 = S_MIN; s0 < S_MAX; s0 += TAM_PEDACO) {
    const s1 = Math.min(S_MAX, s0 + TAM_PEDACO);
    const grupo = criarTerrenoPedaco(s0, s1, matTerreno, matPenhasco);
    cena.add(grupo);
    pedacos.push({ grupo, sMin: s0, sMax: s1 });
  }

  // Encosta de fundo atrás da praça de chegada
  const pedacoFundo = pedacos[pedacos.length - 1];
  pedacoFundo.grupo.add(criarFundoChegada(matTerreno));

  // 3. Rio de chocolate, névoa baixa entre paredões e cascatas (de js/liquido.js)
  const rio = criarRio();
  cena.add(rio.malha);

  const nevoa = criarNevoa();
  cena.add(nevoa.malha || nevoa);

  const defsCascatas = obterDefinicoesCascatas();
  const cascatas = [];
  for (let i = 0; i < defsCascatas.length; i++) {
    const def = defsCascatas[i];
    const casc = criarCascata({
      x: def.x,
      s: def.s,
      yTopo: def.yTopo,
      yBase: def.yBase,
      largura: def.largura,
      rotY: def.rotY,
      sabor: def.sabor,
    });
    cena.add(casc.grupo);
    cascatas.push({ grupo: casc.grupo, atualizar: casc.atualizar, s: def.s });
  }

  // 4. Paredões em duas fileiras (incluindo suporte atrás de cada cascata)
  popularParedoes(pedacos, modeloParedao, defsCascatas, modelos.paredao_l || modeloParedao);

  // 5. Vegetação densa em 3 camadas, pedras de borda e moldura de primeiro plano
  popularVegetacaoEMoldura(pedacos, modelos, matCasca);
  popularCapim(pedacos, uniformsFolha);

  // 6. Marcos autorais das zonas (de js/marcos.js)
  let marcos = null;
  const itensMarcos = [];
  try {
    marcos = criarMarcos({
      pedra: matPedraMarcos,
      casca: matCasca,
      musgo: matMusgoMarcos,
    });
    if (marcos && Array.isArray(marcos.itens)) {
      for (let i = 0; i < marcos.itens.length; i++) {
        const it = marcos.itens[i];
        if (!it || !it.objeto) continue;
        cena.add(it.objeto);
        itensMarcos.push(it);
      }
    }
  } catch (erro) {
    console.warn('Falha ao criar marcos:', erro);
  }

  // 7. Dinossauros animados ao fundo e estátua do Gigante Semeador
  const dinosFundo = criarDinossaurosFundo(cena, gltfApato, gltfPara);
  const estatua = criarEstatuaGigante(cena, gltfGigante, matPenhasco);

  // 8. Silhuetas de montanhas ao fundo e vida ambiente (folhas/pólen, passarinhos, borboletas)
  const montanhas = criarMontanhasDistantes(cena);
  const folhasPolen = criarFolhasEPolen(cena);
  const passarinhos = criarPassarinhos(cena);
  const borboletas = criarBorboletas(cena);

  // Laço de atualização: zero alocações por quadro, culling bidirecional a 110 m
  function atualizar(dt, t, sJogador) {
    const d = dt > 0 ? (dt < 0.1 ? dt : 0.1) : 0;
    const tempo = Number.isFinite(t) ? t : 0;
    const s = Number.isFinite(sJogador) ? sJogador : 0;

    // Atualiza uniforms globais das folhas (vento + força do sol)
    uniformsFolha.uTempoVento.value = tempo;
    uniformsFolha.uSolForcaFolha.value = clima.fs;

    // Visibilidade bidirecional (funciona tanto correndo para frente quanto na perseguição 222..334)
    for (let i = 0; i < pedacos.length; i++) {
      const p = pedacos[i];
      p.grupo.visible = s >= p.sMin - DIST_VISIVEL && s <= p.sMax + DIST_VISIVEL;
    }
    for (let i = 0; i < pedacos.length; i++) {
      const p = pedacos[i];
      if (!p.miudos) continue;
      const v = s >= p.sMin - DIST_MIUDO && s <= p.sMax + DIST_MIUDO;
      if (p.vMiudo !== v) { p.vMiudo = v; for (const m of p.miudos) m.visible = v; }
    }
    for (let i = 0; i < segmentosTrilha.length; i++) {
      const seg = segmentosTrilha[i];
      seg.grupo.visible = s >= seg.sMin - DIST_VISIVEL && s <= seg.sMax + DIST_VISIVEL;
    }
    for (let i = 0; i < itensMarcos.length; i++) {
      const it = itensMarcos[i];
      if (Number.isFinite(it.s)) {
        it.objeto.visible = Math.abs(s - it.s) <= DIST_VISIVEL + 25;
      }
    }

    // Rio e névoa baixa
    rio.atualizar(tempo, s);
    if (nevoa && typeof nevoa.atualizar === 'function') {
      nevoa.atualizar(tempo, s);
    }

    // Cascatas dentro do alcance visível
    for (let i = 0; i < cascatas.length; i++) {
      const casc = cascatas[i];
      const vis = Math.abs(s - casc.s) <= DIST_VISIVEL + 15;
      casc.grupo.visible = vis;
      if (vis) {
        casc.atualizar(tempo);
      }
    }

    // Marcos das zonas (vagalumes, cogumelos pulsantes, gêiseres, fontes, etc.)
    if (marcos && typeof marcos.atualizar === 'function') {
      marcos.atualizar(tempo, s);
    }

    // Dinossauros ao fundo
    for (let i = 0; i < dinosFundo.length; i++) {
      const dino = dinosFundo[i];
      const vis = Math.abs(s - dino.s) <= DIST_VISIVEL;
      dino.grupo.visible = vis;
      if (vis) {
        dino.mixer.update(d);
      }
    }

    // Estátua do Gigante Semeador
    const visEstatua = Math.abs(s - estatua.s) <= DIST_VISIVEL + 20;
    estatua.grupo.visible = visEstatua;
    if (visEstatua) {
      estatua.atualizar(tempo);
    }

    // Montanhas e vida ambiente
    montanhas.atualizar(s);
    folhasPolen.atualizar(tempo, s);
    passarinhos.atualizar(tempo, s);
    borboletas.atualizar(tempo);
  }

  // Inicializa visibilidade e uniforms antes do primeiro quadro
  atualizar(0, 0, 0);

  return { atualizar };
}
