# aylou.ch

Le site de l'Espace Aylou, en pages statiques, généré par un petit programme Rust et publié par GitHub Pages.

## Modifier le site

Les informations qui changent sont dans `content/` :

| Fichier | Contenu |
|---|---|
| `cours.toml` | Horaires et présentations des cours (page Cours **et** planning de l'accueil) |
| `dimanches.toml` | Pratiques du dimanche soir et leurs dates |
| `ateliers.toml` | Ateliers ponctuels |
| `therapies.toml` | Thérapeutes |
| `salles.toml` | Salles, tarifs, disponibilités |
| `site.toml` | Adresse, téléphone, réseaux |
| `pages.toml` | Titres et descriptions pour Google |

Les dates s'écrivent `année-mois-jour` (`2026-12-20`). Une fois passées, elles disparaissent du site d'elles-mêmes ; quand il n'en reste aucune, le site affiche « Prochaines dates bientôt annoncées ».

Les textes de l'accueil et de la page « À propos » sont dans `templates/`, les images dans `static/img/`.

Chaque modification enregistrée sur la branche `main` met le site à jour en une à deux minutes. Une erreur (fichier mal formé, lien cassé, image manquante) bloque la publication, et le site en ligne reste tel quel.

## Voir le site sur son ordinateur

    cargo run
    python3 -m http.server -d dist

## Code propre

À faire une fois, pour qui modifie le code (`uv tool install pre-commit` pour l'obtenir) :

    pre-commit install

Chaque commit met alors en forme et vérifie les fichiers modifiés : Rust (rustfmt, clippy), JavaScript et CSS (Biome), Python (Ruff). Si un outil corrige quelque chose, le commit s'arrête : ajouter la correction et recommencer.

## Mise en page

- **Accueil** : un lin animé, seul à l'arrivée, puis une présentation qui défile par-dessus, pour les personnes qui découvrent Aylou.
- **Autres pages** : pratiques et directes. Le même lin apparaît tout en haut et tout en bas ; entre les deux, rien ne bouge.
- **Texte** : trois styles seulement, définis en haut de `static/style.css` (`--grand-titre`, `--petit-titre`, `--texte`). Ne pas en ajouter d'autre.
- **Photos** : environ 1000 px de large dans `static/img/`. Pour une photo affichée en grand, ajouter une version de 2200 px sous le même nom dans `static/img/grand/` : le site choisit tout seul.

## Le lin animé

Derrière les pages, un drap de lin est simulé dans l'air et la lumière. `linen/` contient la simulation, en Rust, que `cargo run` compile pour les navigateurs (WebAssembly) ; `static/lin/` la dessine, `static/toile.js` la pose dans la page et baisse le soleil quand un texte passe devant. Elle s'adapte à la machine, et se repose quand rien ne la montre. Une image fixe la remplace pour les personnes qui préfèrent moins de mouvement, et sur les navigateurs qui ne savent pas l'afficher. Les premières peuvent l'animer quand même, avec le bouton de la brise que l'accueil leur montre à côté du gong.

Pour régler la lumière et la caméra, lancer `cargo run`, puis `python3 -m http.server` à la racine, et ouvrir `http://localhost:8000/linen/tune.html`. Les réglages retenus se copient dans `static/lin/settings.js`, puis `uv run linen/still.py` refait l'image fixe. `linen/weave.py` tisse l'image de la toile.

## Les plans

Les deux plans de la page Contact sont dessinés par un programme, à partir des vraies rues d'OpenStreetMap. Pour les changer, modifier `maps/draw.py`, où le chemin depuis la gare est écrit point par point, puis :

    uv run maps/draw.py

Les noms des lieux sont posés à la main dans `templates/contact.html`. La mention « © OpenStreetMap » est obligatoire.

## La musique

Sur l'accueil, un petit gong lance la musique (`static/gong.js`) : personne ne l'entend sans l'avoir demandé. Elle est composée et jouée par un programme, et n'appartient donc qu'à Aylou. Pour la changer, modifier `music/flute.py`, où les notes sont écrites en toutes lettres, puis :

    uv run music/flute.py static/son/flute.m4a
