# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "playwright"]
# ///
"""Photographs the first moment of the scene of the site into static/img/lin-*.webp: what the home page shows before the
scene starts, or instead of it.  Run: uv run cloth/still.py  (it drives the Chrome of this computer)"""

import base64
import functools
import http.server
import io
import threading
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

STATIC = Path(__file__).parent.parent / "static"
SIZES = {"large": (1980, 900), "haut": (830, 1800)}  # the scene keeps its height in wide windows, its width in tall ones
RENDER = """async ([width, height]) => {
  const load = (name) => import(`/lin/${name}.js`);
  const [{ LIGHT, World }, { SETTINGS }, { Grains }, { Renderer, loadWeave }, { LEVELS }, { WARM_UP }] =
    await Promise.all(['world', 'settings', 'grains', 'renderer', 'pace', 'scene'].map(load));
  document.body.innerHTML = '<canvas></canvas>';
  const canvas = document.querySelector('canvas'); canvas.style = `display:block;width:${width}px;height:${height}px`;
  const settings = { ...SETTINGS, film: 0, dust: 0 }, dust = new Grains(1), world = new World(settings, LIGHT, dust);
  const renderer = new Renderer(canvas, world.cloth, await loadWeave());
  for (let i = 0; i < WARM_UP; i++) world.step(settings);
  renderer.set({ ...LEVELS[2], pixels: 1e8 }); renderer.render(world.cloth.texture(), dust, 0, settings, 0);
  return canvas.toDataURL('image/png');
}"""


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=STATIC))
threading.Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="chrome", args=["--enable-gpu", "--ignore-gpu-blocklist"])
    for name, (width, height) in SIZES.items():
        page = browser.new_page(viewport={"width": width, "height": height})
        page.goto(f"http://127.0.0.1:{server.server_port}/style.css")
        png = base64.b64decode(page.evaluate(RENDER, [width, height]).split(",")[1])
        Image.open(io.BytesIO(png)).convert("RGB").save(STATIC / f"img/lin-{name}.webp", quality=72, method=6)
    browser.close()
