# Aylou, le mélange

Un site d'essai pour l'Espace Aylou : l'allure de l'ancien site, avec les améliorations du nouveau. Le site officiel est [aylou.ch](https://aylou.ch), dans [son propre dépôt](https://github.com/charlottegeiger/aylou.ch) ; rien de ce qui change ici ne le touche.

- `static/mix.css` : tout ce qui fait l'allure de l'ancien site.
- `static/bandeau.js` : le tissu du haut. `VITESSE` et `AMPLEUR` règlent son mouvement.
- `templates/maison.html` : l'accueil.
- `content/` : les horaires, les textes et les tarifs.

Google est prié de ne pas montrer ce site. Ses formulaires écrivent vraiment à Aylou, avec « (site d'essai) » dans l'objet.

    cargo run
    python3 -m http.server -d dist
