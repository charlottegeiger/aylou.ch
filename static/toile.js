// Le lin vit derrière la page, et le soleil baisse quand un texte passe devant.
import { hand } from './lin/hand.js';
import { play } from './lin/scene.js';
import { SETTINGS } from './lin/settings.js';

const PENOMBRE = 0.12; // soleil pendant la lecture ; SETTINGS.beam est le plein soleil
const VITESSE = 6; // par seconde : la lumière baisse en une demi-seconde environ

const toile = document.querySelector('.toile'),
  papier = document.querySelector('.papier'),
  lectures = document.querySelectorAll('[data-lecture]');
const reglages = { ...SETTINGS };

// lecture, 0 : aucun texte à l'écran, 1 : on lit. Tout dépend de la place que les textes prennent dans la fenêtre.
// cache : le papier couvre toute la fenêtre, et le lin se repose.
let lecture = 0,
  cache = false;
const mesurer = () => {
  const visible = Math.max(
    ...[...lectures].map((e) => {
      const r = e.getBoundingClientRect();
      return Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
    }),
  );
  const x = Math.min(1, Math.max(0, visible / (0.15 * innerHeight)));
  lecture = x * x * (3 - 2 * x);
  const r = papier?.getBoundingClientRect(),
    couvre = (marge) => !!r && r.top <= -marge && r.bottom >= innerHeight + marge;
  cache = couvre(0);
  document.body.classList.toggle('couverte', couvre(innerHeight / 3)); // la marge laisse au fond le temps de changer avant d'être vu
};
addEventListener('scroll', mesurer, { passive: true });
addEventListener('resize', mesurer);
new ResizeObserver(mesurer).observe(document.body);
mesurer();
const soleil = ({ dt }) => {
  reglages.beam +=
    (1 - Math.exp((-VITESSE * dt) / reglages.speed)) *
    (SETTINGS.beam * (PENOMBRE / SETTINGS.beam) ** lecture - reglages.beam);
};

// L'image fixe suffit à qui préfère moins de mouvement ou économise ses données, et aux navigateurs sans WebGL2.
// Sur l'accueil, la brise anime quand même le lin pour qui le demande ; le choix vaut pour les autres pages et les prochaines visites.
const canvas = toile.querySelector('canvas'),
  brise = document.querySelector('.brise');
const calme = matchMedia('(prefers-reduced-motion:reduce)');
const memoire = (() => {
  try {
    localStorage.getItem('brise');
    return localStorage;
  } catch {
    return {};
  }
})(); // certains navigateurs la refusent
let vivant = false,
  tendu = false;

function souffler() {
  const sobre = calme.matches || !!navigator.connection?.saveData;
  vivant = !sobre || memoire.brise === 'oui';
  if (brise) {
    brise.hidden = !sobre;
    brise.setAttribute('aria-pressed', vivant);
  }
  if (!vivant) toile.classList.remove('vivante');
  if (!vivant || tendu) return;
  tendu = true;
  play(
    canvas,
    reglages,
    [hand(canvas, reglages), soleil],
    () => toile.classList.add('vivante'),
    () => vivant && !cache,
  ).catch((e) => {
    console.info('Lin immobile :', e.message);
    brise?.remove();
  });
}
brise?.addEventListener('click', () => {
  memoire.brise = vivant ? 'non' : 'oui';
  souffler();
});
calme.addEventListener('change', souffler);
souffler();
