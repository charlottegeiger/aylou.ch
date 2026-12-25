// L'accueil : le lin vit derrière la page, et le soleil baisse quand un texte passe devant.
import { hand } from './lin/hand.js';
import { play } from './lin/scene.js';
import { SETTINGS } from './lin/settings.js';

const PENOMBRE = 0.12; // soleil pendant la lecture ; SETTINGS.beam est le plein soleil
const VITESSE = 6;     // par seconde : la lumière baisse en une demi-seconde environ

const toile = document.querySelector('.toile'), lectures = document.querySelectorAll('[data-lecture]');
const reglages = { ...SETTINGS };

// 0 : aucun texte à l'écran, 1 : on lit. Tout dépend de la place que les textes prennent dans la fenêtre.
let lecture = 0;
const mesurer = () => {
  const visible = Math.max(...[...lectures].map((e) => { const r = e.getBoundingClientRect(); return Math.min(r.bottom, innerHeight) - Math.max(r.top, 0); }));
  const x = Math.min(1, Math.max(0, visible / (0.15 * innerHeight))); lecture = x * x * (3 - 2 * x);
};
addEventListener('scroll', mesurer, { passive: true }); addEventListener('resize', mesurer); mesurer();
const soleil = (_, dt) => { reglages.beam += (1 - Math.exp(-VITESSE * dt)) * (SETTINGS.beam * (PENOMBRE / SETTINGS.beam) ** lecture - reglages.beam); };

// L'image fixe suffit à qui préfère moins de mouvement ou économise ses données, et aux navigateurs sans WebGL2.
if (!matchMedia('(prefers-reduced-motion:reduce)').matches && !navigator.connection?.saveData) {
  const canvas = toile.querySelector('canvas');
  play(canvas, reglages, [hand(canvas, reglages), soleil], () => toile.classList.add('vivante')).catch((e) => console.info('Lin immobile :', e.message));
}
