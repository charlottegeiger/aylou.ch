# /// script
# requires-python = ">=3.11"
# dependencies = ["playwright"]
# ///
"""Films the linen in Chrome, frame by frame, into a silent MP4.

    uv run film.py out.mp4 --seconds 600
"""
import argparse
import functools
import http.server
import subprocess
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

arguments = argparse.ArgumentParser(description=__doc__)
arguments.add_argument("output", type=Path)
arguments.add_argument("--seconds", type=int, default=600)
arguments.add_argument("--warmup", type=float, default=20, help="simulated seconds before the first frame")
arguments.add_argument("--mbps", type=float, default=30)
arguments.add_argument("--size", default="3840x2160")
a = arguments.parse_args()
stream = a.output.with_suffix(".h264")
width, height = map(int, a.size.split("x"))


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        with stream.open("ab") as f:
            f.write(self.rfile.read(int(self.headers["Content-Length"])))
        self.send_response(204)
        self.end_headers()


stream.unlink(missing_ok=True)
http.server.ThreadingHTTPServer.request_queue_size = 64
server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=Path(__file__).parent))
threading.Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome", args=["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"])
    page = browser.new_page(viewport={"width": width, "height": height}, device_scale_factor=1)
    page.on("pageerror", lambda e: print("error:", e, flush=True))
    page.goto(f"http://127.0.0.1:{server.server_port}/film.html?seconds={a.seconds}&warmup={a.warmup}&mbps={a.mbps}")
    while not (title := page.title()).startswith(("done", "failed")):
        print(title, flush=True)
        page.wait_for_timeout(min(15000, 1000 * a.seconds))
    browser.close()
if title != "done":
    raise SystemExit(title)
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-r", "30", "-i", stream, "-c", "copy", "-movflags", "+faststart", a.output], check=True)
stream.unlink()
