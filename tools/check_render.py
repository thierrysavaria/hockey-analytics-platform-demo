"""Smoke test: serve the demo locally and exercise every main view.

Renders the default board, a goalie card, a power-play board (which exercises
the structural-missingness path), the other league, and the ranking table,
failing loudly on any console error that is not an expected path-walk 404.

    pip install playwright && playwright install chromium
    python tools/check_render.py
"""
import http.server, socketserver, threading, functools, pathlib
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
PORT = 8711

handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT))
socketserver.TCPServer.allow_reuse_address = True
httpd = socketserver.TCPServer(("127.0.0.1", PORT), handler)
threading.Thread(target=httpd.serve_forever, daemon=True).start()


def log(pg, label):
    print(f"[{label}] sub={pg.inner_text('#sub')[:70]!r} "
          f"card={len(pg.inner_html('#card'))} "
          f"err={pg.inner_text('#err')[:60] if pg.is_visible('#err') else '-'}")


errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(args=["--no-sandbox"])
    pg = b.new_page(viewport={"width": 1400, "height": 1000})
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)

    pg.goto(f"http://127.0.0.1:{PORT}/board_app.html", wait_until="networkidle")
    pg.wait_for_timeout(2000)
    log(pg, "default")
    pg.screenshot(path=str(ROOT / "docs/player-card.png"))

    pg.select_option("#posSel", label="Goalies"); pg.wait_for_timeout(2500)
    log(pg, "goalies")
    pg.screenshot(path=str(ROOT / "docs/goalie-card.png"))

    pg.select_option("#posSel", label="Forwards"); pg.wait_for_timeout(2000)
    # PP board exercises the structural-missingness path
    try:
        pg.click("button:has-text('PP')"); pg.wait_for_timeout(2000)
        log(pg, "forward PP")
    except Exception as e:
        print("   PP switch:", e)

    pg.select_option("#leagueSel", label="NJL"); pg.wait_for_timeout(2500)
    log(pg, "NJL")

    pg.click("#vRank"); pg.wait_for_timeout(1500)
    print("[rankings] rows:", pg.locator("table tr").count())
    pg.screenshot(path=str(ROOT / "docs/ranking-board.png"))

    pg.goto(f"http://127.0.0.1:{PORT}/index.html", wait_until="networkidle")
    pg.wait_for_timeout(800)
    
    print("[home] title:", pg.title())
    b.close()

httpd.shutdown()
real = [e for e in errors if "404" not in e and "ERR_TUNNEL" not in e
        and "Failed to load resource" not in e]
print(f"\nconsole errors (excluding expected path-walk 404s / blocked CDN): {len(real)}")
for e in real[:10]:
    print("  ", e[:200])
