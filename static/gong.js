// Le gong de l'accueil : on le frappe, il sonne et la musique commence ; on le touche encore, elle s'éloigne.
const FONDU = 1.5; // s, pour s'éteindre

const gongs = document.querySelectorAll('.gong');
const musique = new Audio(new URL('./son/flute.m4a', import.meta.url));
musique.preload = 'none';
musique.loop = true;
let sonne = false,
  contexte,
  volume,
  fin;

function frapper() {
  if (!contexte) {
    if (navigator.audioSession) navigator.audioSession.type = 'playback'; // iPhone : un geste voulu s'entend, même en mode silencieux
    contexte = new AudioContext();
    volume = contexte.createGain(); // et là, seul un volume de ce genre sait baisser doucement
    contexte.createMediaElementSource(musique).connect(volume).connect(contexte.destination);
  }
  contexte.resume();
  clearTimeout(fin);
  volume.gain.cancelScheduledValues(0);
  volume.gain.value = 1;
  musique.currentTime = 0;
  musique.play().catch((e) => {
    console.info('Musique :', e.message);
    montrer(false);
  });
}

function etouffer() {
  volume.gain.setTargetAtTime(0, contexte.currentTime, FONDU / 5);
  fin = setTimeout(() => musique.pause(), FONDU * 1000);
}

function montrer(etat) {
  sonne = etat;
  document.body.classList.toggle('sonne', sonne);
  gongs.forEach((gong) => gong.setAttribute('aria-pressed', sonne));
}

gongs.forEach((gong) => {
  gong.addEventListener(
    'pointerenter',
    () => {
      musique.preload = 'auto';
    },
    { once: true },
  ); // pour sonner sans attendre
  gong.addEventListener('click', () => {
    montrer(!sonne);
    sonne ? frapper() : etouffer();
  });
});

// Pas de musique qui continue derrière un autre onglet ou un téléphone verrouillé.
document.addEventListener('visibilitychange', () => {
  if (!sonne) return;
  if (document.hidden) musique.pause();
  else {
    contexte.resume();
    musique.play().catch(() => montrer(false));
  }
});
