# Espace Aylou

![Un drap de lin dans un rayon de soleil](static/img/lin-large.webp)

Le site d'un lieu de thérapies, de cours et d'ateliers à Vevey.

Derrière les pages, un drap de lin flotte dans la lumière. Ce n'est pas une vidéo : le tissu, l'air et la poussière sont simulés en direct, et le drap ne refait jamais deux fois le même mouvement. Touchez le gong, une flûte se met à jouer. Et pour qui cherche juste un horaire, tout est à deux clics.

## Changer un texte, un horaire, une date

Tout est dans [`content/`](content), un fichier par sujet : cours, ateliers, dimanches, thérapies, salles, adresse. Une modification enregistrée sur `main` est en ligne en une à deux minutes. Une erreur ne casse rien : le site reste comme il était.

Les dates s'écrivent `2026-12-20`, et disparaissent toutes seules une fois passées.

Les textes de l'accueil et de la page À propos sont dans [`templates/`](templates), les photos dans [`static/img/`](static/img) : environ 1000 px de large, plus une version de 2200 px du même nom dans `grand/` pour celles qu'on affiche en grand.

## Voir le site chez soi

Avec [Rust](https://rustup.rs) et Python :

    cargo run
    python3 -m http.server -d dist

Puis ouvrir <http://localhost:8000>.

## Dans les coulisses

Le lin, la musique et les plans sont faits maison, chacun par un petit programme (lancé avec [uv](https://docs.astral.sh/uv/) pour ceux en Python).

| | | Pour le refaire |
|---|---|---|
| **Le lin** | [`linen/`](linen) le simule en Rust, [`static/lin/`](static/lin) le dessine | `cargo run` |
| **Le bassin** | [`pond/`](pond) simule l'eau, les bols et leur son en Rust, [`static/bassin/`](static/bassin) le dessine | `cargo run` |
| **La lumière** | Des curseurs, dans `linen/tune.html` ; les réglages vont dans `static/lin/settings.js` | `uv run linen/still.py` refait l'image fixe |
| **La toile** | Tissée fil par fil | `uv run linen/weave.py` |
| **La flûte** | Composée note par note dans [`music/`](music) | `uv run music/flute.py static/son/flute.m4a` |
| **Les plans** | Dessinés dans [`maps/`](maps) d'après OpenStreetMap, dont la mention est obligatoire | `uv run maps/draw.py` |

Les curseurs s'ouvrent avec `python3 -m http.server` à la racine, sur <http://localhost:8000/linen/tune.html>.

Avant de toucher au code, lancer une fois `pre-commit install` : chaque commit sera mis en forme et vérifié. Les idées qui guident le design sont dans [`AGENTS.md`](AGENTS.md).
