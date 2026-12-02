// TMM · Mecanismes en realitat augmentada
// MindAR (reconeixement d'imatge) + three.js (model 3D i animació)

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EXERCICIS } from './exercicis.js';

const MINDAR_THREE_URL = 'https://cdn.jsdelivr.net/npm/mind-ar@1.2.5/dist/mindar-image-three.prod.js';
const MINDAR_COMPILADOR_URL = 'https://cdn.jsdelivr.net/npm/mind-ar@1.2.5/dist/mindar-image.prod.js';
const FITXER_TARGETS = 'targets.mind';
const CLAU_CACHE = 'tmm-targets:v1:' + EXERCICIS.map(e => e.marcador).join('|');

const $ = s => document.querySelector(s);

// ── Estat compartit ──────────────────────────────────────────────────────────
const S = {
  models: [],       // per exercici: { ex, gltf, clip, durada, pas, img, ra, visor }
  actiu: -1,        // índex de l'exercici en ús
  t: 0, reproduint: true, velocitat: 1,
  mode: 'menu',     // 'menu' | 'ra' | 'visor'
  visorDesDeRA: false,
  arrossegant: false,
};

// ── Utilitats ────────────────────────────────────────────────────────────────
function carregaImg(src) {
  return new Promise((ok, ko) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = () => ko(new Error("No s'ha pogut carregar " + src));
    im.src = src;
  });
}

const idb = {
  obre() {
    return new Promise((ok, ko) => {
      const r = indexedDB.open('tmm-ra', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ko(r.error);
    });
  },
  async get(k) {
    try {
      const db = await this.obre();
      return await new Promise(ok => {
        const q = db.transaction('kv').objectStore('kv').get(k);
        q.onsuccess = () => ok(q.result || null);
        q.onerror = () => ok(null);
      });
    } catch { return null; }
  },
  async set(k, v) {
    try {
      const db = await this.obre();
      await new Promise((ok, ko) => {
        const tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(v, k);
        tx.oncomplete = ok; tx.onerror = () => ko(tx.error);
      });
      return true;
    } catch { return false; }
  },
};

const fmt = t => t.toFixed(2).replace('.', ',');
const ambTempsLimit = (promesa, ms) => Promise.race([promesa, new Promise((_, ko) => setTimeout(() => ko(new Error('temps')), ms))]);
const dinsMarc = (() => { try { return window.self !== window.top; } catch { return true; } })();

// ── Càrrega dels models ──────────────────────────────────────────────────────
const loader = new GLTFLoader();

// L'exportador glTF de SolidWorks escriu malament les posicions de les dades d'animació
// (els "accessors" porten l'offset absolut i la "bufferView" un de relatiu). Aquí ho corregim
// abans de carregar el model, perquè qualsevol .glb nou de SolidWorks funcioni sense retocar-lo.
const MIDA_COMP = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const N_COMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

function reparaGLB(arrayBuffer) {
  const dv = new DataView(arrayBuffer);
  if (dv.byteLength < 20 || dv.getUint32(0, true) !== 0x46546C67) return arrayBuffer; // no és GLB
  const midaJson = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(arrayBuffer, 20, midaJson)));
  const perVista = new Map();
  (json.accessors || []).forEach(a => {
    if (a.bufferView === undefined) return;
    if (!perVista.has(a.bufferView)) perVista.set(a.bufferView, []);
    perVista.get(a.bufferView).push(a);
  });
  let canvis = 0;
  perVista.forEach((accs, vi) => {
    const v = json.bufferViews[vi];
    const surt = accs.some(a => (a.byteOffset || 0) + a.count * MIDA_COMP[a.componentType] * N_COMP[a.type] > v.byteLength);
    if (!surt) return;
    const base = Math.min(...accs.map(a => a.byteOffset || 0));
    v.byteOffset = (v.byteOffset || 0) + base;
    accs.forEach(a => { a.byteOffset = (a.byteOffset || 0) - base; });
    canvis++;
  });
  if (!canvis) return arrayBuffer;
  let nouJson = new TextEncoder().encode(JSON.stringify(json));
  const pad = (4 - (nouJson.length % 4)) % 4;
  if (pad) { const t = new Uint8Array(nouJson.length + pad).fill(0x20); t.set(nouJson); nouJson = t; }
  const resta = new Uint8Array(arrayBuffer, 20 + midaJson); // chunk binari (capçalera inclosa)
  const out = new Uint8Array(12 + 8 + nouJson.length + resta.length);
  const odv = new DataView(out.buffer);
  odv.setUint32(0, 0x46546C67, true); odv.setUint32(4, 2, true); odv.setUint32(8, out.length, true);
  odv.setUint32(12, nouJson.length, true); odv.setUint32(16, 0x4E4F534A, true);
  out.set(nouJson, 20);
  out.set(resta, 20 + nouJson.length);
  return out.buffer;
}

// Accepta .glb normals i, per a servidors que no serveixen .glb, el mateix fitxer en base64 (.glb.txt)
async function carregaModel(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error("No s'ha pogut carregar " + url + ' (' + r.status + ')');
  let buf;
  if (url.endsWith('.txt')) {
    const bin = atob((await r.text()).trim());
    const u8 = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) u8[k] = bin.charCodeAt(k);
    buf = u8.buffer;
  } else {
    buf = await r.arrayBuffer();
  }
  return loader.parseAsync(reparaGLB(buf), '');
}

function preparaMaterials(root) {
  const treure = [];
  root.traverse(o => {
    if (o.isCamera || o.isLight) treure.push(o);
    if (o.isMesh) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach(m => {
        if ('metalness' in m) { m.metalness = Math.min(m.metalness, 0.15); m.roughness = Math.max(m.roughness ?? 0.5, 0.45); }
        m.side = THREE.DoubleSide;
      });
    }
  });
  treure.forEach(o => o.parent && o.parent.remove(o));
}

function instancia(m) {
  const root = m.gltf.scene.clone(true);
  const mixer = new THREE.AnimationMixer(root);
  if (m.clip) mixer.clipAction(m.clip).play();
  return { root, mixer };
}

const llestos = Promise.all(EXERCICIS.map(async (ex, i) => {
  const [gltf, img] = await Promise.all([carregaModel(ex.model), carregaImg(ex.marcador)]);
  preparaMaterials(gltf.scene);
  const clip = gltf.animations[ex.animacio ?? 0] || gltf.animations[0] || null;
  const durada = clip ? clip.duration : 1;
  const nClaus = clip ? Math.max(...clip.tracks.map(t => t.times.length)) : 2;
  const m = { ex, gltf, clip, img, durada, pas: durada / Math.max(1, nClaus - 1), ra: null, visor: null };
  S.models[i] = m;
  return m;
}));

// ── Menú ─────────────────────────────────────────────────────────────────────
function pintaMenu() {
  const cont = $('#cards');
  cont.innerHTML = '';
  EXERCICIS.forEach((ex, i) => {
    const card = document.createElement('article');
    card.className = 'card';
    card.innerHTML = `<div class="thumb"><img alt=""></div><div class="body"><h3></h3><button class="btn">Veure en 3D</button></div>`;
    card.querySelector('img').src = ex.marcador;
    card.querySelector('img').alt = 'Figura de l’' + ex.titol.toLowerCase();
    card.querySelector('h3').textContent = ex.titol;
    card.querySelector('button').addEventListener('click', () => obreVisor(i, false));
    cont.appendChild(card);
  });
}

function mostra(mode) {
  S.mode = mode;
  $('#menu').classList.toggle('hidden', mode !== 'menu');
  $('#ar').classList.toggle('hidden', mode !== 'ra');
  $('#visor').classList.toggle('hidden', mode !== 'visor');
  $('#dock').classList.toggle('hidden', mode === 'menu');
  $('#btnDetach').classList.toggle('hidden', mode !== 'ra');
  $('#btnToAR').classList.toggle('hidden', !(mode === 'visor' && S.visorDesDeRA));
  actualitzaControls();
}

function avis(text) {
  const b = $('#banner');
  b.textContent = text;
  b.className = 'banner warn';
}

// ── Rellotge de l'animació (comú a RA i visor) ───────────────────────────────
let darrer = performance.now();
function tick() {
  const ara = performance.now();
  const dt = Math.min(0.1, (ara - darrer) / 1000);
  darrer = ara;
  const m = S.models[S.actiu];
  if (!m) return;
  if (S.reproduint && !S.arrossegant) S.t = (S.t + dt * S.velocitat) % m.durada;
  if (m.ra) m.ra.mixer.setTime(S.t);
  if (m.visor) m.visor.mixer.setTime(S.t);
  pintaTemps(m);
}

function pintaTemps(m) {
  $('#time').textContent = `t = ${fmt(S.t)} s / ${fmt(m.durada)} s`;
  if (!S.arrossegant) $('#scrub').value = String(Math.round((S.t / m.durada) * 1000));
}

function actualitzaControls() {
  const m = S.models[S.actiu];
  $('#dock').classList.toggle('off', !m);
  $('#btnPlay').setAttribute('aria-label', S.reproduint ? 'Pausa' : 'Reprodueix');
  $('#icoPlay').innerHTML = S.reproduint ? '<path d="M7 5h4v14H7zM13 5h4v14h-4z"/>' : '<path d="M7 4v16l13-8z"/>';
  if (m) pintaTemps(m);
}

function vesA(t) {
  const m = S.models[S.actiu];
  if (!m) return;
  S.t = ((t % m.durada) + m.durada) % m.durada;
  pintaTemps(m);
}

$('#btnPlay').addEventListener('click', () => { S.reproduint = !S.reproduint; actualitzaControls(); });
$('#btnPrev').addEventListener('click', () => { const m = S.models[S.actiu]; if (!m) return; S.reproduint = false; vesA(Math.round(S.t / m.pas) * m.pas - m.pas); actualitzaControls(); });
$('#btnNext').addEventListener('click', () => { const m = S.models[S.actiu]; if (!m) return; S.reproduint = false; vesA(Math.round(S.t / m.pas) * m.pas + m.pas); actualitzaControls(); });
$('#speed').addEventListener('change', e => { S.velocitat = parseFloat(e.target.value) || 1; });
const scrub = $('#scrub');
scrub.addEventListener('pointerdown', () => { S.arrossegant = true; });
scrub.addEventListener('input', () => { const m = S.models[S.actiu]; if (m) { S.t = (scrub.value / 1000) * m.durada * 0.9999; $('#time').textContent = `t = ${fmt(S.t)} s / ${fmt(m.durada)} s`; } });
const deixa = () => { S.arrossegant = false; };
scrub.addEventListener('pointerup', deixa);
scrub.addEventListener('pointercancel', deixa);
scrub.addEventListener('change', deixa);

document.addEventListener('keydown', e => {
  if (S.mode === 'menu' || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.key === ' ') { e.preventDefault(); $('#btnPlay').click(); }
  if (e.key === 'ArrowLeft') $('#btnPrev').click();
  if (e.key === 'ArrowRight') $('#btnNext').click();
});

// ── Marcadors (targets.mind) ─────────────────────────────────────────────────
async function llegeixTargetsServidor() {
  try {
    const r = await fetch(FITXER_TARGETS, { cache: 'no-cache' });
    const tipus = r.headers.get('content-type') || '';
    if (!r.ok || tipus.includes('text/html')) return null;
    const buf = await r.arrayBuffer();
    return buf.byteLength > 100 ? buf : null;
  } catch { return null; }
}

async function compilaTargets(onProgres) {
  const imgs = await Promise.all(EXERCICIS.map(e => carregaImg(e.marcador)));
  const mod = await import(MINDAR_COMPILADOR_URL);
  const Compiler = mod.Compiler || window.MINDAR?.IMAGE?.Compiler;
  if (!Compiler) throw new Error("No s'ha pogut carregar el compilador de MindAR.");
  const c = new Compiler();
  await c.compileImageTargets(imgs, p => onProgres(p));
  return await c.exportData();
}

// Retorna una URL blob amb els marcadors, o null si la pàgina es recarregarà.
async function obteTargets() {
  const servidor = await llegeixTargetsServidor();
  if (servidor) return URL.createObjectURL(new Blob([servidor]));
  const cache = await idb.get(CLAU_CACHE);
  if (cache) return URL.createObjectURL(new Blob([cache]));

  missatgeRA('Preparant el reconeixement de les figures. Només passa el primer cop i triga uns segons…', true);
  const dades = await compilaTargets(p => { $('#arBar i').style.width = Math.round(p) + '%'; });
  const desat = await idb.set(CLAU_CACHE, dades);
  if (desat) {
    // Recarreguem per començar amb el motor de RA net.
    try { sessionStorage.setItem('tmm-llest', '1'); } catch { /* res */ }
    location.reload();
    return null;
  }
  amagaMissatgeRA();
  return URL.createObjectURL(new Blob([dades]));
}

// ── Realitat augmentada ──────────────────────────────────────────────────────
let mindar = null;
let raEnMarxa = false;

function estatRA(text, ok = false) {
  const p = $('#arStatus');
  p.textContent = text;
  p.classList.toggle('ok', ok);
}
function missatgeRA(text, ambBarra = false, ambBoto = false) {
  $('#arMsg').classList.remove('hidden');
  $('#arMsgText').textContent = text;
  $('#arBar').classList.toggle('hidden', !ambBarra);
  $('#arMsgBtn').classList.toggle('hidden', !ambBoto);
}
function amagaMissatgeRA() { $('#arMsg').classList.add('hidden'); }

async function provaCamera() {
  if (location.protocol === 'file:') return "Has obert el fitxer directament i el navegador no deixa fer servir la càmera. Obre la pàgina amb un servidor (python -m http.server 8000 → http://localhost:8000) o publica-la amb https.";
  if (!window.isSecureContext) return 'La càmera només funciona en pàgines https:// (o a localhost).';
  if (!navigator.mediaDevices?.getUserMedia) {
    return dinsMarc
      ? "Aquesta vista prèvia no té accés a la càmera. Obre la pàgina publicada (o en local) directament al navegador."
      : "Aquest navegador no dona accés a la càmera.";
  }
  try {
    const s = await ambTempsLimit(navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }), 15000);
    s.getTracks().forEach(t => t.stop());
    return null;
  } catch (e) {
    if (dinsMarc) return "Aquesta vista prèvia no té accés a la càmera. Obre la pàgina publicada (o en local) directament al navegador. Mentrestant, pots provar el botó «Veure en 3D».";
    if (e?.message === 'temps') return "La càmera no respon. Comprova que cap altra aplicació no l'estigui fent servir i torna-ho a provar.";
    if (e?.name === 'NotAllowedError') return "No hi ha permís per fer servir la càmera. Activa'l a la configuració del navegador (icona del cadenat, al costat de l'adreça) i torna-ho a provar.";
    if (e?.name === 'NotFoundError') return "No s'ha trobat cap càmera en aquest dispositiu.";
    return "No s'ha pogut obrir la càmera: " + (e?.message || e);
  }
}

async function obreRA() {
  mostra('ra');
  amagaMissatgeRA();
  $('#frame').style.opacity = 1;
  estatRA('Iniciant la càmera…');

  const error = await provaCamera();
  if (error) { estatRA('Càmera no disponible'); missatgeRA(error, false, true); return; }

  try {
    estatRA('Carregant…');
    await llestos;
    if (!mindar) {
      const src = await obteTargets();
      if (!src) return;
      const { MindARThree } = await import(MINDAR_THREE_URL);
      mindar = new MindARThree({
        container: $('#arStage'),
        imageTargetSrc: src,
        maxTrack: 1,
        uiLoading: 'no', uiScanning: 'no', uiError: 'no',
        filterMinCF: 0.0001, filterBeta: 0.001, // menys tremolor
      });
      const { scene } = mindar;
      scene.add(new THREE.HemisphereLight(0xffffff, 0x707070, 2.4));
      const llum = new THREE.DirectionalLight(0xffffff, 1.6);
      llum.position.set(0.5, 1, 2);
      scene.add(llum);

      S.models.forEach((m, i) => {
        const anchor = mindar.addAnchor(i);
        m.ra = instancia(m);
        const g = new THREE.Group();
        const W = m.img.naturalWidth, H = m.img.naturalHeight;
        const [px, py] = m.ex.origenPx || [W / 2, H / 2];
        // Coordenades MindAR: imatge d'amplada 1, centrada a l'origen, Y cap amunt.
        g.position.set((px - W / 2) / W, (H / 2 - py) / W, m.ex.elevacio ?? 0.003);
        g.scale.setScalar((m.ex.pxPerMetre || W) / W);
        g.rotation.z = THREE.MathUtils.degToRad(m.ex.girGraus || 0);
        g.add(m.ra.root);
        anchor.group.add(g);
        anchor.onTargetFound = () => trobat(i);
        anchor.onTargetLost = () => perdut(i);
      });
    }
    await mindar.start();
    raEnMarxa = true;
    estatRA("Apunta a la figura d'un exercici");
    darrer = performance.now();
    mindar.renderer.setAnimationLoop(() => { tick(); mindar.renderer.render(mindar.scene, mindar.camera); });
  } catch (e) {
    console.error(e);
    estatRA('Error');
    missatgeRA("No s'ha pogut iniciar la realitat augmentada: " + (e?.message || e) + '. Comprova la connexió a internet i torna-ho a provar.', false, true);
  }
}

function trobat(i) {
  if (S.actiu !== i) { S.actiu = i; S.t = 0; S.reproduint = true; }
  estatRA(EXERCICIS[i].titol, true);
  $('#frame').style.opacity = 0;
  actualitzaControls();
}
function perdut() {
  estatRA("Apunta a la figura de l'exercici");
  $('#frame').style.opacity = 1;
}

function aturaRA() {
  if (mindar && raEnMarxa) {
    mindar.renderer.setAnimationLoop(null);
    try { mindar.stop(); } catch (e) { console.warn(e); }
  }
  raEnMarxa = false;
}

$('#btnAR').addEventListener('click', obreRA);
$('#arBack').addEventListener('click', () => { aturaRA(); mostra('menu'); });
$('#arMsgBtn').addEventListener('click', () => { aturaRA(); mostra('menu'); });
$('#btnDetach').addEventListener('click', () => { if (S.actiu >= 0) { aturaRA(); obreVisor(S.actiu, true); } });
$('#btnToAR').addEventListener('click', () => { tancaVisor(); obreRA(); });

// ── Visor 3D ─────────────────────────────────────────────────────────────────
const V = { renderer: null, scene: null, camera: null, controls: null, quadricula: null, actual: null, caixa: null, ambQuadricula: true };

function iniciaVisor() {
  if (V.renderer) return;
  const canvas = $('#visorCanvas');
  V.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  V.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  V.scene = new THREE.Scene();
  V.camera = new THREE.PerspectiveCamera(35, 1, 0.001, 20);
  V.controls = new OrbitControls(V.camera, canvas);
  V.controls.enableDamping = true;
  V.controls.dampingFactor = 0.08;
  V.controls.screenSpacePanning = true;
  V.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f96, 2.2));
  const l1 = new THREE.DirectionalLight(0xffffff, 1.8); l1.position.set(0.6, 0.8, 1.5); V.scene.add(l1);
  const l2 = new THREE.DirectionalLight(0xffffff, 0.6); l2.position.set(-1, -0.5, -1); V.scene.add(l2);
  const ro = new ResizeObserver(redimensiona);
  ro.observe(canvas);
}

function redimensiona() {
  const c = $('#visorCanvas');
  const w = c.clientWidth, h = c.clientHeight;
  if (!w || !h) return;
  V.renderer.setSize(w, h, false);
  V.camera.aspect = w / h;
  V.camera.updateProjectionMatrix();
}

// Caixa que envolta tot el recorregut del mecanisme
function caixaRecorregut(m) {
  const caixa = new THREE.Box3();
  const n = 12;
  for (let k = 0; k <= n; k++) {
    m.visor.mixer.setTime((k / n) * m.durada * 0.9999);
    m.visor.root.updateMatrixWorld(true);
    caixa.union(new THREE.Box3().setFromObject(m.visor.root));
  }
  m.visor.mixer.setTime(S.t);
  return caixa;
}

function vistaFrontal() {
  if (!V.caixa) return;
  const c = V.caixa.getCenter(new THREE.Vector3());
  const s = V.caixa.getSize(new THREE.Vector3());
  const tv = Math.tan(THREE.MathUtils.degToRad(V.camera.fov / 2));
  const th = tv * V.camera.aspect;
  // Marge extra en vertical per als controls de la part de baix
  const dist = Math.max((s.x / 2) / th * 1.15, (s.y / 2) / tv * 1.6, 0.05) + s.z;
  V.controls.target.copy(c);
  V.camera.position.set(c.x, c.y, c.z + dist);
  V.camera.near = dist / 100; V.camera.far = dist * 100;
  V.camera.updateProjectionMatrix();
  V.controls.update();
}

function posaQuadricula() {
  if (V.quadricula) { V.scene.remove(V.quadricula); V.quadricula.geometry.dispose(); }
  const s = V.caixa.getSize(new THREE.Vector3());
  const c = V.caixa.getCenter(new THREE.Vector3());
  const costat = Math.ceil((Math.max(s.x, s.y) * 1.5) / 0.02) * 0.02; // múltiple de 20 mm
  const fosc = matchMedia('(prefers-color-scheme: dark)').matches && document.documentElement.dataset.theme !== 'light';
  V.quadricula = new THREE.GridHelper(costat, Math.round(costat / 0.01), fosc ? 0x46505a : 0xb8c0c8, fosc ? 0x2a3036 : 0xdde2e7);
  V.quadricula.rotation.x = Math.PI / 2;
  V.quadricula.position.set(Math.round(c.x / 0.01) * 0.01, Math.round(c.y / 0.01) * 0.01, V.caixa.min.z - 0.002);
  V.quadricula.visible = V.ambQuadricula;
  V.scene.add(V.quadricula);
}

async function obreVisor(i, desDeRA) {
  try { await llestos; } catch (e) { avis("No s'han pogut carregar els models: " + (e?.message || e)); return; }
  const m = S.models[i];
  if (!m) return;
  iniciaVisor();
  if (S.actiu !== i) { S.actiu = i; S.t = 0; S.reproduint = true; }
  S.visorDesDeRA = desDeRA;
  if (!m.visor) m.visor = instancia(m);
  if (V.actual) V.scene.remove(V.actual);
  V.actual = m.visor.root;
  V.scene.add(V.actual);
  $('#visorTitle').textContent = m.ex.titol;
  mostra('visor');
  redimensiona();
  V.caixa = caixaRecorregut(m);
  posaQuadricula();
  vistaFrontal();
  darrer = performance.now();
  V.renderer.setAnimationLoop(() => { tick(); V.controls.update(); V.renderer.render(V.scene, V.camera); });
}

function tancaVisor() {
  if (V.renderer) V.renderer.setAnimationLoop(null);
}

$('#visorBack').addEventListener('click', () => {
  tancaVisor();
  if (S.visorDesDeRA) obreRA(); else mostra('menu');
});
$('#btnFront').addEventListener('click', vistaFrontal);
$('#btnGrid').addEventListener('click', e => {
  V.ambQuadricula = !V.ambQuadricula;
  if (V.quadricula) V.quadricula.visible = V.ambQuadricula;
  e.currentTarget.setAttribute('aria-pressed', String(V.ambQuadricula));
});

// ── Inici ────────────────────────────────────────────────────────────────────
pintaMenu();
mostra('menu');
llestos.catch(e => {
  console.error(e);
  avis("No s'han pogut carregar els models: " + (e?.message || e));
});
if (dinsMarc) {
  const b = $('#banner');
  b.textContent = "Vista prèvia: aquí la càmera està bloquejada. Prova «Veure en 3D»; per a la càmera, obre la pàgina publicada o en local.";
  b.classList.remove('hidden');
}
try {
  if (sessionStorage.getItem('tmm-llest')) {
    sessionStorage.removeItem('tmm-llest');
    const b = $('#banner');
    b.textContent = 'Reconeixement preparat. Torna a prémer «Obre la càmera».';
    b.className = 'banner';
  }
} catch { /* sense sessionStorage */ }
