// Petits conforts : sans JavaScript, tout le contenu reste accessible.

// La barre du haut devient claire dès qu'on descend.
const barre = document.querySelector('.barre');
const surDefilement = () => barre.classList.toggle('posee', scrollY > 30);
addEventListener('scroll', surDefilement, { passive: true });
surDefilement();

// Le jour d'aujourd'hui est mis en avant dans les plannings.
const aujourdhui = new Intl.DateTimeFormat('fr', { weekday: 'long', timeZone: 'Europe/Zurich' }).format(new Date());
document.querySelectorAll(`[data-jour="${aujourdhui}"]`).forEach((jour) => jour.classList.add('aujourdhui'));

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
