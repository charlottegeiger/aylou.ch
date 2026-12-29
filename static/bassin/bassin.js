// Le bassin : on touche l'eau, le monde commence. Le son et la simulation vivent dans speaker.js, l'image dans picture.js.
import { Picture } from './picture.js';

const fichier = (nom) => new URL(nom + new URL(import.meta.url).search, import.meta.url),
  scene = document.querySelector('.bassin'),
  toile = scene.querySelector('canvas'),
  surface = scene.querySelector('.surface'),
  reglages = [...scene.querySelectorAll('input')],
  gong = document.querySelector('.gong');

const LARGEUR = 2.62, // m, de la surface où l'on joue ; le bassin fait 1 m de rayon
  SENTIER = 1.145, // m, le sillon où glissent les galets
  GALET = 0.075, // m
  DOIGT = 26, // px, ce qu'un doigt couvre autour d'un galet
  REPOS = 9000; // ms sans un geste, et il ne reste que le jardin

// --- La vue : le style place la surface, et tout le reste se mesure sur elle.
const vue = { scale: 1, middle: [0, 0] }; // pixels par mètre, et le milieu du bassin dans l'image
function mesurer() {
  const s = surface.getBoundingClientRect(),
    t = toile.getBoundingClientRect();
  vue.scale = s.width / LARGEUR;
  vue.middle = [s.left - t.left + s.width / 2, s.top - t.top + s.height / 2];
  scene.style.setProperty('--metre', vue.scale); // pour la taille des mots
}
const mesure = new ResizeObserver(mesurer);
mesure.observe(surface);
mesure.observe(toile);
mesurer();

// --- Les galets : chacun règle une chose, le long d'un quart du sentier, de la gauche vers la droite.
const quart = (i) => ({ de: i % 2 ? 24 : -66, bas: i > 1 }); // degrés, depuis le haut ou le bas du bassin
const ETENDUE = 42;
function place(i, valeur) {
  const { de, bas } = quart(i),
    a = ((de + ETENDUE * valeur) * Math.PI) / 180;
  return [SENTIER * Math.sin(a), (bas ? 1 : -1) * SENTIER * Math.cos(a)];
}
function pousser(i, [x, y]) {
  const { de, bas } = quart(i),
    a = (Math.atan2(x, bas ? y : -y) * 180) / Math.PI;
  reglages[i].value = Math.min(1, Math.max(0, (a - de) / ETENDUE));
  regler();
}
/** Le galet qu'on prend en touchant là : celui sous le doigt, ou celui du sentier qu'on montre. */
function galetSous([x, y]) {
  const i = (x > 0) + 2 * (y > 0),
    [a, b] = place(i, valeurs()[i]);
  return Math.hypot(x, y) > 1 || Math.hypot(x - a, y - b) < Math.max(1.4 * GALET, DOIGT / vue.scale) ? i : null;
}
const valeurs = () => reglages.map((r) => r.valueAsNumber);

// --- Le son.
let contexte,
  volume,
  parleur,
  apercu,
  sonne = false,
  endormir;
const octets = fetch(fichier('pond.wasm')).then((r) => r.arrayBuffer());
const dire = (...ordre) => parleur?.port.postMessage(ordre);

function regler() {
  const v = valeurs();
  scene.classList.toggle('sombre', v[3] > 0.78); // les mots s'éclairent quand le sable s'assombrit
  if (parleur) dire('set', ...v);
  else if (apercu) image?.move(apercu(v));
}

// Avant le premier geste, on voit le bassin tel qu'il commencera.
octets
  .then((simulation) => WebAssembly.instantiate(simulation))
  .then(({ instance: { exports: rust } }) => {
    const bassin = rust.create(48000);
    apercu = (v) => {
      rust.set(bassin, ...v);
      return new Float32Array(rust.memory.buffer, rust.floating(bassin), 5 * rust.floating_count()).slice();
    };
    regler();
  });

/** Frappé avant qu'on ait touché l'eau, le gong laisse tomber la première goutte là où pointe la trotteuse. */
function trotteuse() {
  const a = (Date.now() / 60000) * 2 * Math.PI;
  return [0.5 * Math.sin(a), -0.5 * Math.cos(a)];
}

async function commencer(goutte) {
  if (navigator.audioSession) navigator.audioSession.type = 'playback'; // iPhone : un geste voulu s'entend, même en mode silencieux
  contexte = new AudioContext({ latencyHint: 'playback' }); // de l'avance, pour ne jamais hacher
  volume = contexte.createGain();
  volume.connect(contexte.destination);
  contexte.resume();
  await contexte.audioWorklet.addModule(fichier('speaker.js'));
  const simulation = await octets;
  parleur = new AudioWorkletNode(contexte, 'speaker', {
    numberOfInputs: 0,
    outputChannelCount: [2],
    processorOptions: { simulation, orders: [['set', ...valeurs()], ['strike_gong'], ['touch', ...goutte]] },
  });
  parleur.port.onmessage = ({ data: { floating, bloom, water } }) => {
    if (!image) return;
    image.move(floating);
    image.bloom = bloom;
    image.water = water;
  };
  parleur.connect(volume);
}

/** goutte : où l'on a touché l'eau, si on l'a touchée. */
function jouer(goutte) {
  clearTimeout(endormir);
  montrer(true);
  if (!contexte) {
    commencer(goutte ?? trotteuse()).catch((e) => {
      console.info('Bassin muet :', e.message);
      contexte?.close();
      contexte = undefined;
      montrer(false);
    });
    return;
  }
  contexte.resume();
  volume.gain.cancelScheduledValues(0);
  volume.gain.setTargetAtTime(1, contexte.currentTime, 0.2);
  if (goutte) dire('touch', ...goutte);
}

function taire() {
  montrer(false);
  volume.gain.setTargetAtTime(0, contexte.currentTime, 0.5);
  endormir = setTimeout(() => contexte.suspend(), 3000);
}

function montrer(etat) {
  sonne = etat;
  document.body.classList.toggle('sonne', sonne);
  gong.setAttribute('aria-pressed', sonne);
  veiller();
}
gong.addEventListener('click', () => (sonne ? taire() : jouer()));

// --- Pendant une séance, l'écran reste allumé tant que la musique joue et que la page est visible.
let veille = Promise.resolve(); // le verrou qu'on tient, s'il y en a un
function veiller() {
  veille = veille.then((verrou) => {
    if (!sonne || document.hidden) return verrou?.release();
    if (verrou && !verrou.released) return verrou;
    return navigator.wakeLock?.request('screen').catch((e) => console.info('Veille :', e.message));
  });
}
document.addEventListener('visibilitychange', () => {
  veiller();
  if (sonne && !document.hidden) contexte?.resume(); // un appel, par exemple, a pu couper le son
});

// --- Les gestes : pousser un galet, toucher un bol ou la fleur, remuer l'eau. Chaque doigt fait le sien.
const doigts = new Map(); // pour chacun, le galet qu'il tient, ou bien où il était dans l'eau, et quand
let survol = null; // le galet sous la souris
const sous = ({ clientX, clientY }) => {
  const { left, top } = toile.getBoundingClientRect();
  return [(clientX - left - vue.middle[0]) / vue.scale, (clientY - top - vue.middle[1]) / vue.scale];
};
surface.addEventListener('pointerdown', (e) => {
  const p = sous(e),
    galet = galetSous(p);
  surface.setPointerCapture(e.pointerId);
  doigts.set(e.pointerId, { galet, p, t: e.timeStamp });
  if (galet !== null) pousser(galet, p);
  else {
    image?.splash(...p);
    if (sonne) dire('touch', ...p);
  }
});
surface.addEventListener('pointermove', (e) => {
  const p = sous(e),
    doigt = doigts.get(e.pointerId);
  if (!doigt) {
    survol = galetSous(p);
    surface.classList.toggle('prend', survol !== null);
  } else if (doigt.galet !== null) pousser(doigt.galet, p);
  else if (e.timeStamp > doigt.t) {
    const s = (e.timeStamp - doigt.t) / 1000,
      chemin = p.map((x, k) => x - doigt.p[k]);
    if (Math.hypot(...p) < 1) {
      dire('stir', ...p, ...chemin.map((x) => x / s));
      image?.splash(...p, Math.min(0.0015, 0.012 * Math.hypot(...chemin)));
    }
    Object.assign(doigt, { p, t: e.timeStamp });
  }
});
surface.addEventListener('pointerleave', () => {
  survol = null;
});
surface.addEventListener('pointerup', ({ pointerId }) => {
  // Safari ne laisse un son commencer qu'au moment où le doigt se lève.
  const doigt = doigts.get(pointerId);
  if (doigt?.galet === null && !sonne) jouer(doigt.p);
  doigts.delete(pointerId);
});
surface.addEventListener('pointercancel', ({ pointerId }) => doigts.delete(pointerId));
for (const reglage of reglages) reglage.addEventListener('input', regler);
scene.querySelector('.fleur').addEventListener('click', () => dire('touch', ...(image?.flower ?? [])));

// --- Au repos, les mots s'effacent.
let repos = false,
  sommeil;
function reposer(etat) {
  repos = etat;
  document.body.classList.toggle('repos', repos);
}
function reveiller() {
  reposer(false);
  clearTimeout(sommeil);
  sommeil = setTimeout(() => reposer(sonne), REPOS);
}
for (const geste of ['pointerdown', 'pointermove', 'keydown', 'scroll'])
  addEventListener(geste, reveiller, { passive: true });

// --- L'image, tant qu'on la voit ; au repos, une fois sur deux, pour ménager l'appareil.
let image,
  visible = true,
  avant = performance.now(),
  tour = 0;
function peindre() {
  try {
    image = new Picture(toile);
    regler();
  } catch (e) {
    console.info('Bassin sans image :', e.message);
    image = undefined;
    scene.classList.add('aveugle'); // les réglages se montrent sous leur forme ordinaire
  }
}
peindre();
// Une carte graphique peut perdre l'image au milieu d'une séance : on la refait.
toile.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  image = undefined;
});
toile.addEventListener('webglcontextrestored', peindre);

new IntersectionObserver(([{ isIntersecting }]) => {
  visible = isIntersecting;
}).observe(toile);
requestAnimationFrame(function dessiner(t) {
  requestAnimationFrame(dessiner);
  if (!image || !visible || (repos && tour++ % 2)) return;
  const tenus = [survol, ...[...doigts.values()].map(({ galet }) => galet)],
    v = valeurs(),
    galets = v.map((valeur, i) => [
      ...place(i, valeur),
      GALET,
      tenus.includes(i) || reglages[i].matches(':focus-visible') ? 1 : 0,
    ]);
  image.render(vue, galets, v[3], Math.max(0, t - avant) / 1000);
  avant = t;
  document.body.style.backgroundColor = image.sand; // Safari en teinte le haut de l'écran, derrière l'heure
  scene.classList.add('vivant');
});
