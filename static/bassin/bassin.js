// Le bassin : on touche l'eau, le monde commence. Le son et la simulation vivent dans speaker.js, l'image dans picture.js.
import { Picture } from './picture.js';

const version = new URL(import.meta.url).search,
  fichier = (nom) => new URL(nom + version, import.meta.url),
  scene = document.querySelector('.bassin'),
  surface = scene.querySelector('.surface'),
  reglages = [...scene.querySelectorAll('input')],
  gong = document.querySelector('.gong');

const SENTIER = 1.145, // m, le sillon où glissent les galets ; le bassin fait 1 m de rayon
  GALET = 0.075,
  ETENDUE = 2.86, // m, tout ce qui doit tenir dans la fenêtre
  REPOS = 9000; // ms sans un geste, et il ne reste que le jardin

// --- La vue : un mètre du bassin, en pixels, et où est son milieu. Le dessin SVG des réglages suit la même mesure.
const vue = { scale: 100, middle: [0, 0] };
function mesurer() {
  const { width, height } = scene.getBoundingClientRect();
  vue.scale = Math.min(width, height) / ETENDUE;
  vue.middle = [width / 2, height / 2];
  scene.style.setProperty('--metre', `${vue.scale}px`);
}
new ResizeObserver(mesurer).observe(scene);
mesurer();

// --- Les galets : chacun règle une chose, le long d'un quart du sentier, de la gauche vers la droite.
const quart = (i) => ({ de: i % 2 ? 24 : -66, bas: i > 1 });
function place(i, valeur) {
  const { de, bas } = quart(i),
    a = ((de + 42 * valeur) * Math.PI) / 180;
  return [SENTIER * Math.sin(a), (bas ? 1 : -1) * SENTIER * Math.cos(a)];
}
function valeurEn(i, [x, y]) {
  const { de, bas } = quart(i),
    a = (Math.atan2(x, bas ? y : -y) * 180) / Math.PI;
  return Math.min(1, Math.max(0, (a - de) / 42));
}
const valeurs = () => reglages.map((r) => r.valueAsNumber);
let tenu = null; // le galet sous le doigt

// --- Le son.
const octets = fetch(fichier('pond.wasm')).then((r) => r.arrayBuffer());
let contexte,
  volume,
  parleur,
  sonne = false,
  endormir;
const dire = (...ordre) => parleur?.port.postMessage(ordre);
function regler() {
  dire('set', ...valeurs());
  scene.classList.toggle('sombre', valeurs()[3] > 0.78); // les mots s'éclairent quand le sable s'assombrit
}
regler();

let image;
try {
  image = new Picture(scene.querySelector('canvas'));
} catch (e) {
  console.info('Bassin sans image :', e.message);
}

/** Avant le premier geste, on voit le bassin tel qu'il commencera. */
octets.then(async (simulation) => {
  const { exports: rust } = (await WebAssembly.instantiate(simulation)).instance,
    bassin = rust.create(48000);
  rust.set(bassin, ...valeurs());
  if (!parleur)
    image?.move(new Float32Array(rust.memory.buffer, rust.floating(bassin), 5 * rust.floating_count()).slice());
});

async function commencer([x, y]) {
  if (navigator.audioSession) navigator.audioSession.type = 'playback'; // iPhone : un geste voulu s'entend, même en mode silencieux
  contexte = new AudioContext({ latencyHint: 'playback' }); // de l'avance, pour ne jamais hacher
  volume = contexte.createGain();
  volume.connect(contexte.destination);
  contexte.resume();
  await contexte.audioWorklet.addModule(fichier('speaker.js'));
  parleur = new AudioWorkletNode(contexte, 'speaker', {
    numberOfInputs: 0,
    outputChannelCount: [2],
    processorOptions: { simulation: await octets },
  });
  parleur.port.onmessage = ({ data }) => {
    if (!image) return;
    image.move(data.floating);
    image.water = data.water;
  };
  parleur.connect(volume);
  regler();
  dire('strike_gong');
  dire('touch', x, y);
}

function montrer(etat) {
  sonne = etat;
  document.body.classList.toggle('sonne', sonne);
  gong.setAttribute('aria-pressed', sonne);
  veiller();
}

function jouer(point = [0.1, 0.05]) {
  clearTimeout(endormir);
  montrer(true);
  if (!contexte) {
    commencer(point).catch((e) => {
      console.info('Bassin muet :', e.message);
      montrer(false);
    });
    return;
  }
  contexte.resume();
  volume.gain.cancelScheduledValues(0);
  volume.gain.setTargetAtTime(1, contexte.currentTime, 0.2);
}

function taire() {
  montrer(false);
  volume?.gain.setTargetAtTime(0, contexte.currentTime, 0.5);
  endormir = setTimeout(() => contexte.suspend(), 3000);
}
gong.addEventListener('click', () => (sonne ? taire() : jouer()));

// --- Pendant une séance, l'écran reste allumé tant que la musique joue et que la page est visible.
let veille;
async function veiller() {
  if (sonne && !document.hidden) veille ??= await navigator.wakeLock?.request('screen').catch(() => null);
  else {
    veille?.release();
    veille = null;
  }
}
document.addEventListener('visibilitychange', () => {
  veille = null; // le navigateur l'a rendue en cachant la page
  veiller();
  if (sonne && !document.hidden) contexte?.resume(); // un appel, par exemple, a pu couper le son
});

// --- Les gestes : pousser un galet, toucher un bol ou la fleur, remuer l'eau.
const sous = ({ clientX, clientY }) => {
  const { left, top } = scene.getBoundingClientRect();
  return [(clientX - left - vue.middle[0]) / vue.scale, (clientY - top - vue.middle[1]) / vue.scale];
};
let doigt = null;
surface.addEventListener('pointerdown', (e) => {
  const p = sous(e),
    portee = Math.max(0.11, 26 / vue.scale),
    galets = valeurs().map((v, i) => Math.hypot(...place(i, v).map((c, k) => c - p[k]))),
    i = galets.indexOf(Math.min(...galets));
  surface.setPointerCapture(e.pointerId);
  if (galets[i] < portee) tenu = i;
  else if (Math.hypot(...p) < 1) {
    doigt = { p, t: e.timeStamp };
    image?.splash(...p);
    if (sonne) dire('touch', ...p);
  }
});
surface.addEventListener('pointermove', (e) => {
  const p = sous(e);
  if (tenu !== null) {
    reglages[tenu].value = valeurEn(tenu, p);
    regler();
  } else if (doigt && e.timeStamp > doigt.t) {
    const s = (e.timeStamp - doigt.t) / 1000;
    if (Math.hypot(...p) < 1) {
      dire('stir', ...p, (p[0] - doigt.p[0]) / s, (p[1] - doigt.p[1]) / s);
      image?.splash(...p, Math.min(0.004, 0.03 * Math.hypot(p[0] - doigt.p[0], p[1] - doigt.p[1])));
    }
    doigt = { p, t: e.timeStamp };
  }
});
// Safari ne laisse un son commencer qu'au moment où le doigt se lève.
surface.addEventListener('pointerup', () => {
  if (doigt && !sonne) jouer(doigt.p);
});
for (const fin of ['pointerup', 'pointercancel'])
  surface.addEventListener(fin, () => {
    tenu = doigt = null;
  });
for (const reglage of reglages) reglage.addEventListener('input', regler);

// --- Au repos, les mots s'effacent.
let sommeil;
function reveiller() {
  document.body.classList.remove('repos');
  clearTimeout(sommeil);
  sommeil = setTimeout(() => document.body.classList.toggle('repos', sonne), REPOS);
}
for (const geste of ['pointerdown', 'pointermove', 'keydown', 'scroll'])
  addEventListener(geste, reveiller, { passive: true });

// --- L'image, tant qu'on la voit.
let visible = true,
  avant = performance.now();
new IntersectionObserver(([{ isIntersecting }]) => {
  visible = isIntersecting;
}).observe(scene);
requestAnimationFrame(function dessiner(t) {
  requestAnimationFrame(dessiner);
  const dt = Math.max(0, t - avant) / 1000;
  avant = t;
  if (!image || !visible) return;
  const galets = valeurs().map((v, i) => [
    ...place(i, v),
    GALET,
    tenu === i || reglages[i].matches(':focus-visible') ? 1 : 0,
  ]);
  image.render(vue, galets, valeurs()[3], dt);
});
