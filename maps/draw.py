# /// script
# requires-python = ">=3.11"
# dependencies = ["shapely"]
# ///
"""Draws the two maps of the contact page, from the real streets of OpenStreetMap.

    uv run maps/draw.py

Writes static/img/plan-gare.svg, the walk from the station, and static/img/plan-region.svg, the lake and the motorway.
Each map has one fixed scale, and is as wide as the largest screens: the page shows its middle. The page also adds the
names, in templates/contact.html, in pixels from the centre of the map: this program prints where the landmarks are.

The data (© OpenStreetMap contributors, ODbL) is downloaded once into maps/data/; delete it to get today's streets.
"""

import json
import random
import time
import urllib.error
import urllib.parse
import urllib.request
from math import cos, hypot, radians, sin
from pathlib import Path

from shapely import Point, Polygon, box, unary_union
from shapely.geometry import LineString
from shapely.ops import linemerge, polygonize

ROOT = Path(__file__).parent.parent
HOME = (46.46819, 6.84256)
STATION = (46.46295, 6.84339)
# From the platform, along the tracks, through the passage under them, then up the rue des Moulins.
WALK = [
    (46.46308, 6.84354),
    (46.46326, 6.84340),
    (46.46342, 6.84322),
    (46.46404, 6.84214),
    (46.46414, 6.84189),
    (46.46428, 6.84208),
    (46.46448, 6.84227),
    (46.46501, 6.84267),
    (46.46522, 6.84282),
    (46.46575, 6.84335),
    (46.46675, 6.84442),
    (46.46720, 6.84367),
    (46.46741, 6.84337),
    (46.46779, 6.84302),
    (46.46815, 6.84270),
    HOME,
]

METRES = 111_200  # in a degree of latitude
EAST = cos(radians(46.466))  # how much shorter a degree of longitude is here

# The colours of static/style.css, then those of nature, muted to sit with them.
GROUND, PAPER, LINE, EARTH, BROWN = "#f1e8d9", "#fffdf9", "#c9b596", "#644f36", "#7f5524"
BUILDING, MOTORWAY = "#e2d3bb", "#d9b98a"
WATER, WAVE, PARK, VINEYARD, LEAF, TREE = "#dbe0d6", "#a9b5a8", "#e4e0c6", "#ebe4c8", "#a59b6c", "#d5d2a8"


def download(name, box, ways, relations):
    """The elements of the box, kept in maps/data/. Asks again while the server is busy."""
    path = ROOT / "maps/data" / f"{name}.json"
    if not path.exists():
        south, west, north, east = box
        query = f"[out:json][timeout:90];({''.join(f'way[{w}]({south},{west},{north},{east});' for w in ways)}"
        query += "".join(f"relation[{r}]({south},{west},{north},{east});" for r in relations) + ");out geom;"
        query += f'relation["natural"="water"]["name"~"Léman"]({south},{west},{north},{east});'
        query += f"out geom({south - 0.02},{west - 0.04},{north + 0.02},{east + 0.04});"
        request = urllib.request.Request(
            "https://overpass-api.de/api/interpreter",
            headers={"User-Agent": "static-map/1.0"},
            data=urllib.parse.urlencode({"data": query}).encode(),
        )
        for wait in (20, 40, 80, 0):
            try:
                answer = urllib.request.urlopen(request, timeout=120).read()
                break
            except urllib.error.HTTPError as error:
                if error.code not in (429, 502, 504) or not wait:
                    raise
                time.sleep(wait)
        path.parent.mkdir(exist_ok=True)
        path.write_bytes(answer)
    return json.loads(path.read_text())["elements"]


def points(element):
    return [(p["lat"], p["lon"]) for p in element.get("geometry") or [] if p]


def parts(shape):
    return getattr(shape, "geoms", [shape])


class Map:
    """A drawing in pixels whose origin is the centre of the map, of `scale` metres per pixel."""

    def __init__(self, elements, centre, scale, width, height):
        self.elements, self.centre, self.scale, self.width, self.height = elements, centre, scale, width, height
        self.view = box(-width / 2, -height / 2, width / 2, height / 2)
        self.random = random.Random(4)
        self.drawn = []
        self.draw(self.outline([self.view]), fill=GROUND)

    def place(self, point):
        x = (point[1] - self.centre[1]) * METRES * EAST / self.scale
        y = (self.centre[0] - point[0]) * METRES / self.scale
        # The hand trembles a little, and the same way for all that touches.
        return (x + 1.3 * sin(y / 19) + 0.7 * sin(x / 11 + y / 23), y + 1.3 * sin(x / 23) + 0.7 * sin(y / 13 - x / 17))

    def draw(self, path, **attributes):
        if path:
            listed = " ".join(f'{name.replace("_", "-")}="{value}"' for name, value in attributes.items())
            self.drawn.append(f'<path d="{path}" {listed}/>')

    def stroke(self, path, colour, width, **attributes):
        self.draw(path, fill="none", stroke=colour, stroke_width=width, **attributes)

    def curve(self, line, tolerance=0.8, closed=False):
        """A smooth path through the points that matter, in tenths of a pixel relative to the last one."""
        p = [(round(x * 10), round(y * 10)) for x, y in line.simplify(tolerance).coords]
        if closed:
            p = p[:-1]
        n, bend = len(p), 0.10 if closed else 0.14
        at = (lambda i: p[i % n]) if closed else (lambda i: p[min(max(i, 0), n - 1)])
        path = f"M{p[0][0] / 10:g} {p[0][1] / 10:g}"
        for i in range(n if closed else n - 1):
            before, a, b, after = at(i - 1), at(i), at(i + 1), at(i + 2)
            control = [(b[k] - before[k]) * bend for k in (0, 1)] + [
                b[k] - a[k] - (after[k] - a[k]) * bend for k in (0, 1)
            ]
            path += "c" + " ".join("%g" % (round(v) / 10) for v in (*control, b[0] - a[0], b[1] - a[1]))
        return (path + ("z" if closed else "")).replace(" -", "-")

    def lines(self, key, values, tolerance=0.8, shortest=0):
        found = [
            LineString([self.place(p) for p in points(e)])
            for e in self.elements
            if e["type"] == "way" and e["tags"].get(key) in values.split("|") and "service" not in e["tags"]
        ]
        merged = linemerge(found) if len(found) > 1 else found[0]
        return "".join(
            self.curve(line, tolerance)
            for line in parts(merged.intersection(self.view.buffer(20)))
            if line.length > shortest
        )

    def areas(self, key, values=None):
        found = []
        for e in self.elements:
            value = e["tags"].get(key)
            if value is None or values and value not in values.split("|"):
                continue
            rings = [points(e)] if e["type"] == "way" else [points(m) for m in e["members"] if m["role"] == "outer"]
            found += polygonize(unary_union([LineString([self.place(p) for p in r]) for r in rings if len(r) > 1]))
        return unary_union([p.buffer(0) for p in found]).intersection(self.view.buffer(20))

    def lake(self):
        """The part of the view on the lake's side of its shore."""
        shore = [
            LineString([self.place(p) for p in points(m)])
            for e in self.elements
            if e["tags"].get("natural") == "water"
            for m in e.get("members", [])
            if m["role"] == "outer" and len(points(m)) > 1
        ]
        around = self.view.buffer(30, join_style="mitre")
        offshore = Point(self.place((46.4560, 6.8270)))
        offshore = Point(max(offshore.x, around.bounds[0] + 1), min(offshore.y, around.bounds[3] - 1))
        cut = polygonize(unary_union([line.intersection(around) for line in shore] + [around.exterior]))
        return next(p for p in cut if p.contains(offshore))

    def outline(self, shapes, tolerance=0.8, smallest=6):
        return "".join(
            self.curve(ring, tolerance, closed=True)
            for shape in shapes
            for p in parts(shape)
            if p.geom_type == "Polygon"
            for ring in (p.exterior, *p.interiors)
            if Polygon(ring).area > smallest
        )

    def streets(self, *kinds, edge=1.5):
        """Pale streets, whose edges never cross another street."""
        for grown, colour in ((edge, LINE), (0, PAPER)):
            for path, width in kinds:
                self.stroke(path, colour, width + grown, stroke_linecap="round", stroke_linejoin="round")

    def rails(self, width, spacing):
        path = self.lines("railway", "rail", 0.5, 12)
        self.stroke(path, EARTH, width, opacity=0.75)
        self.stroke(path, EARTH, round(width * 4.6, 1), stroke_dasharray=f"1.1 {spacing}", opacity=0.6)

    def trees(self, wood, spacing, avoid=Polygon()):
        path, y = "", -self.height / 2
        while y < self.height / 2 + 10:
            x = -self.width / 2 + self.random.uniform(0, spacing)
            while x < self.width / 2 + 10:
                at = Point(
                    x + self.random.uniform(-0.28, 0.28) * spacing, y + self.random.uniform(-0.28, 0.28) * spacing
                )
                if wood.contains(at) and not avoid.contains(at):
                    path += f"M{at.x:.1f} {at.y + 3.4:.1f}v3.2m-3.6-5c-1.6-3.4 1-6.6 3.8-6.4c3 .1 5 3.4 3.4 6.3c-1.6 2.2-5.6 2.2-7.2 .1z"
                x += spacing
            y += spacing * 0.8
        self.draw(path, fill=TREE, stroke=LEAF, stroke_width=0.95, stroke_linecap="round")

    def rows(self, vineyard, spacing=5.2, slope=-0.35):
        path, far = "", self.width + self.height
        across, along = (-sin(slope), cos(slope)), (cos(slope), sin(slope))
        for k in range(int(-far / spacing), int(far / spacing)):
            x, y = across[0] * k * spacing, across[1] * k * spacing
            row = LineString([(x - along[0] * far, y - along[1] * far), (x + along[0] * far, y + along[1] * far)])
            for line in parts(row.intersection(vineyard)):
                if line.length > 5:
                    (a, b), (c, d) = line.coords
                    path += f"M{a:.1f} {b:.1f}l{c - a:.1f} {d - b:.1f}"
        self.stroke(path, LEAF, 1.1, stroke_dasharray="4 2.4", stroke_linecap="round")

    def waves(self, water, spacing=19):
        path, y = "", -self.height / 2 + spacing / 2
        while y < self.height / 2:
            x = -self.width / 2 - self.random.uniform(0, 60)
            while x < self.width / 2:
                crests = self.random.choice((2, 3, 3, 4))
                if water.contains(LineString([(x, y), (x + crests * 13, y)])):
                    path += f"M{x:.0f} {y + self.random.uniform(-2, 2):.1f}" + "q3.2-3.4 6.5 0t6.5 0" * crests
                x += crests * 13 + self.random.uniform(34, 86)
            y += spacing
        self.stroke(path, WAVE, 1.1, stroke_linecap="round")

    def water(self, spacing=19):
        lake = self.lake()
        self.draw(self.outline([lake], 1), fill=WATER, stroke=WAVE, stroke_width=1.6, stroke_linejoin="round")
        self.stroke(self.outline([lake.buffer(-5)], 1.6), WAVE, 0.8, opacity=0.7)
        self.waves(lake.buffer(-6), spacing)

    def dot(self, point, radius, fill, stroke, width):
        x, y = self.place(point)
        self.drawn.append(
            f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{radius}" fill="{fill}" stroke="{stroke}" stroke-width="{width}"/>'
        )

    def save(self, name, **landmarks):
        w, h = self.width, self.height
        svg = (
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="{-w / 2:g} {-h / 2:g} {w} {h}">'
        )
        svg += "<!-- maps/draw.py, © OpenStreetMap contributors, ODbL -->" + "".join(self.drawn) + "</svg>\n"
        (ROOT / "static/img" / name).write_text(svg)
        print(
            f"{name}: {len(svg) // 1000} kB", {k: tuple(round(v) for v in self.place(p)) for k, p in landmarks.items()}
        )


def station_map():
    near = "highway", "residential|living_street|unclassified|pedestrian"
    main = "highway", "primary|secondary|tertiary"
    elements = download(
        "station",
        (46.4600, 6.8235, 46.4715, 6.8620),
        [
            f'"highway"~"^({near[1]}|{main[1]})$"',
            '"building"',
            '"leisure"~"^(park|garden)$"',
            '"landuse"~"^(vineyard|forest)$"',
            '"waterway"="river"',
            '"railway"="rail"',
        ],
        [],
    )
    m = Map(elements, (46.46577, 6.84275), 1.86, 1400, 480)
    parks = unary_union([m.areas("leisure", "park|garden"), m.areas("landuse", "vineyard|forest")])
    buildings = m.areas("building")
    m.draw(m.outline([parks]), fill=PARK)
    m.water()
    river = m.lines("waterway", "river")
    m.stroke(river, WAVE, 8.5, stroke_linecap="round")
    m.stroke(river, WATER, 6.5, stroke_linecap="round")
    m.draw(m.outline([buildings], 0.6), fill=BUILDING, stroke=LINE, stroke_width=0.7, stroke_linejoin="round")
    m.streets((m.lines(*near), 6), (m.lines(*main), 10))
    m.trees(parks, 17, avoid=buildings.buffer(4))
    walk = m.curve(LineString([m.place(p) for p in WALK]), 0.5)
    m.stroke(walk, GROUND, 8, stroke_linecap="round", opacity=0.85)
    m.rails(1.2, 5)
    m.stroke(walk, BROWN, 4.2, stroke_linecap="round", stroke_dasharray=".1 8.6")
    m.draw(
        m.outline(
            [p for p in parts(m.areas("building", "train_station")) if p.distance(Point(m.place(STATION))) < 25], 0.4
        ),
        fill=EARTH,
    )
    m.dot(WALK[0], 5.5, PAPER, EARTH, 2.6)
    m.dot(HOME, 8.5, BROWN, PAPER, 3)
    m.save("plan-gare.svg", home=HOME, station=STATION, passage=WALK[4], moulins=WALK[9])
    length = sum(hypot((a[0] - b[0]) * METRES, (a[1] - b[1]) * METRES * EAST) for a, b in zip(WALK, WALK[1:]))
    print(f"walk: {length:.0f} m, {length / 80:.1f} minutes")


def region_map():
    elements = download(
        "region",
        (46.436, 6.770, 46.496, 6.924),
        [
            '"highway"~"^(motorway|motorway_link|primary|secondary|tertiary)$"',
            '"railway"~"^(rail|funicular)$"',
            '"waterway"="river"',
            '"landuse"~"^(vineyard|forest)$"',
            '"natural"="wood"',
        ],
        ['"landuse"~"^(vineyard|forest)$"'],
    )
    m = Map(elements, (46.4652, 6.8468), 8.7, 1160, 480)
    vineyard = m.areas("landuse", "vineyard").buffer(1.2).buffer(-1.2)
    forest = unary_union([m.areas("landuse", "forest"), m.areas("natural", "wood")]).buffer(2).buffer(-2)
    m.draw(m.outline([vineyard], 1.2, 60), fill=VINEYARD)
    m.rows(vineyard.buffer(-1))
    m.trees(forest, 12)
    m.water()
    m.stroke(m.lines("waterway", "river", 1), WAVE, 1.8, stroke_linecap="round")
    m.streets((m.lines("highway", "secondary|tertiary", 1, 16), 2.4), (m.lines("highway", "primary", 1), 3.8), edge=1.3)
    motorway = m.lines("highway", "motorway", 1)
    m.stroke(motorway, EARTH, 6.4, stroke_linecap="round", stroke_linejoin="round")
    m.stroke(motorway, MOTORWAY, 4, stroke_linecap="round")
    m.rails(0.9, 3.6)
    m.stroke(m.lines("railway", "funicular"), EARTH, 1.1, stroke_dasharray="3 2.4")
    m.dot(STATION, 4.5, PAPER, EARTH, 2.2)
    m.dot(HOME, 6.5, BROWN, PAPER, 2.5)
    m.save(
        "plan-region.svg",
        home=HOME,
        station=STATION,
        exit=(46.4752, 6.8625),
        chaplin=(46.4758, 6.8522),
        chardonne=(46.4771, 6.8271),
        la_tour_de_peilz=(46.4538, 6.8569),
    )


if __name__ == "__main__":
    station_map()
    region_map()
