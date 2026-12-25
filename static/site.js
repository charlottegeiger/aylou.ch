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

const accueil = document.body.classList.contains('page-accueil');

// Sur iPhone, la page commence par un débord (style.css) : on se tient juste après,
// pour que la toile passe aussi derrière l'heure. Le défilement lui-même reste celui du téléphone.
const debord = parseFloat(getComputedStyle(document.body).paddingTop);
const sortirDuDebord = (behavior) => { if (scrollY < debord) scrollTo({ top: debord, behavior }); };
if (debord) {
  sortirDuDebord('instant');
  addEventListener('scrollend', () => sortirDuDebord('smooth'));
}

const dessiner = () => {
  attente = 0;
  phrases.forEach((phrase) => {
    const { top, height } = phrase.getBoundingClientRect();
    phrase.style.setProperty('--p', borne((innerHeight * 0.8 - top) / (height + innerHeight * 0.3)).toFixed(4));
  });
  document.body.classList.toggle('entamee', scrollY > (accueil ? innerHeight / 2 : debord + 30));
};
let attente = 0;
const surDefilement = () => { attente ||= requestAnimationFrame(dessiner); };
addEventListener('scroll', surDefilement, { passive: true });
addEventListener('resize', surDefilement);
dessiner();

// Sur l'accueil, le reste apparaît en douceur en entrant dans l'écran.
// Les autres pages sont là pour servir vite : leur contenu ne bouge pas.
if (accueil && anime) {
  const guet = new IntersectionObserver((entrees) => entrees.forEach(({ isIntersecting, target }) => {
    if (!isIntersecting) return;
    target.classList.add('vu');
    guet.unobserve(target);
  }), { rootMargin: '0px 0px -12% 0px' });
  document.querySelectorAll('main>[data-lecture]>:not([data-eclaire]),.semaine li').forEach((element) => {
    if (element.getBoundingClientRect().top < innerHeight * 0.9) return;
    element.style.setProperty('--rang', [...element.parentElement.children].indexOf(element) % 4);
    element.classList.add('monte');
    guet.observe(element);
  });
}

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
