// Petits conforts : sans JavaScript, tout le contenu reste accessible.

const borne = (x) => Math.min(1, Math.max(0, x));
const anime = document.documentElement.classList.contains('anime');

// Les phrases [data-eclaire] s'allument mot à mot pendant la lecture.
const phrases = anime ? [...document.querySelectorAll('[data-eclaire]')] : [];
phrases.forEach((phrase) => {
  const mots = phrase.textContent.split(/ +/);
  phrase.style.setProperty('--n', mots.length);
  phrase.replaceChildren(...mots.flatMap((mot, i) => {
    const span = document.createElement('span');
    span.textContent = mot;
    span.style.setProperty('--i', i);
    return i ? [' ', span] : [span];
  }));
});

// Les scènes de l'accueil avancent avec le défilement : --p va de 0 à 1.
const scenes = anime ? [...document.querySelectorAll('.scene')] : [];
const entrees = anime ? [...document.querySelectorAll('[data-entre]')] : [];
const barre = document.querySelector('.barre');
// Position mesurée sans tenir compte de l'agrandissement en cours.
const haut = (element) => { const r = element.getBoundingClientRect(); return (r.top + r.bottom - element.offsetHeight) / 2; };
let avant = scrollY;
const dessiner = () => {
  attente = 0;
  scenes.forEach((scene) => {
    const p = borne(-scene.getBoundingClientRect().top / (scene.offsetHeight - scene.firstElementChild.offsetHeight));
    scene.style.setProperty('--p', p.toFixed(4));
    scene.dataset.etape = Math.min(scene.dataset.etapes - 1, Math.floor(p * scene.dataset.etapes));
  });
  phrases.forEach((phrase) => {
    const { top, height } = phrase.getBoundingClientRect();
    phrase.style.setProperty('--p', borne((innerHeight * 0.8 - top) / (height + innerHeight * 0.3)).toFixed(4));
  });
  // --e : arrivée d'un élément dans l'écran, de 0 (tout en bas) à 1 (en haut).
  entrees.forEach((element) => {
    element.style.setProperty('--e', borne(1 - haut(element) / innerHeight).toFixed(4));
  });
  // Sur l'accueil, la barre du haut s'efface quand on descend et revient dès qu'on remonte.
  barre.classList.toggle('posee', scrollY > 30);
  if (Math.abs(scrollY - avant) > 6 || scrollY < 30) {
    barre.classList.toggle('cachee', scenes.length > 0 && scrollY > avant && scrollY > 120);
    avant = scrollY;
  }
};
let attente = 0;
const surDefilement = () => { attente ||= requestAnimationFrame(dessiner); };
addEventListener('scroll', surDefilement, { passive: true });
addEventListener('resize', surDefilement);
dessiner();

// Sur l'accueil, le reste apparaît en douceur en entrant dans l'écran.
// Les autres pages sont là pour servir vite : rien n'y bouge.
if (scenes.length) {
  const guet = new IntersectionObserver((entrees) => entrees.forEach(({ isIntersecting, target }) => {
    if (!isIntersecting) return;
    target.classList.add('vu');
    guet.unobserve(target);
  }), { rootMargin: '0px 0px -12% 0px' });
  document.querySelectorAll('.cocon>h2,.cocon>p,.phrase>a,.facons>h2,.panneau-texte,.tete>*,.semaine-jour,.final .large>*').forEach((element) => {
    if (element.getBoundingClientRect().top < innerHeight * 0.9) return;
    element.style.setProperty('--rang', [...element.parentElement.children].indexOf(element) % 4);
    element.classList.add('monte');
    guet.observe(element);
  });
}

// Les flèches font défiler les jours de cours.
document.querySelectorAll('[data-defile]').forEach((fleche) => {
  const piste = fleche.closest('section').querySelector('.semaine');
  const etat = () => {
    const reste = fleche.dataset.defile > 0 ? piste.scrollWidth - piste.clientWidth - piste.scrollLeft : piste.scrollLeft;
    fleche.disabled = reste < 8;
  };
  fleche.addEventListener('click', () => piste.scrollBy({
    left: fleche.dataset.defile * (piste.children[1].offsetLeft - piste.children[0].offsetLeft),
    behavior: anime ? 'smooth' : 'auto',
  }));
  piste.addEventListener('scroll', etat, { passive: true });
  addEventListener('resize', etat);
  etat();
});

// Le jour d'aujourd'hui est mis en avant dans les plannings.
const aujourdhui = new Intl.DateTimeFormat('fr', { weekday: 'long', timeZone: 'Europe/Zurich' }).format(new Date());
document.querySelectorAll(`[data-jour="${aujourdhui}"]`).forEach((jour) => jour.classList.add('aujourdhui'));

// Les dates passées disparaissent, à l'heure de Vevey (« sv » écrit les dates comme 2026-12-31).
const ceJour = new Intl.DateTimeFormat('sv', { timeZone: 'Europe/Zurich' }).format(new Date());
document.querySelectorAll('[data-date]').forEach((element) => { element.hidden = element.dataset.date < ceJour; });

// Thérapies : filtrer par jour.
const filtres = document.querySelectorAll('[data-filtre]');
filtres.forEach((bouton) => bouton.addEventListener('click', () => {
  filtres.forEach((b) => b.setAttribute('aria-pressed', b === bouton));
  const appliquer = () => document.querySelectorAll('[data-jours]').forEach((carte) => {
    carte.hidden = bouton.dataset.filtre !== '' && !carte.dataset.jours.split(' ').includes(bouton.dataset.filtre);
  });
  document.startViewTransition ? document.startViewTransition(appliquer) : appliquer();
}));

// Salles : « Réserver cette salle » la choisit dans le formulaire.
document.querySelectorAll('[data-salle]').forEach((lien) => lien.addEventListener('click', () => {
  document.querySelector('select[name="Salle"]').value = lien.dataset.salle;
}));
