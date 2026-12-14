#!/usr/bin/env python3
"""smoke_test.py — opens the game in headless Chromium and plays it with REAL
keyboard events (Playwright page.keyboard), then reports console errors and
screenshots. The same driving logic powers capture_video.py (--record mode).

Usage (run from the repo root with a Python that has playwright installed):
  python3 tools/smoke_test.py --out out/shots --width 960 --height 540
  python3 tools/smoke_test.py --record out/video/frames --seconds 75

No absolute server paths live in this file; everything is relative to cwd.
"""
from __future__ import annotations

import argparse
import functools
import http.server
import json
import math
import os
import socketserver
import sys
import threading
import time

PORT = int(os.environ.get("NP_HTTP_PORT", "18462"))
STEP = 1 / 30  # keyboard control tick (real keys, coarse is fine)

# the bot's habitual ring (node grid coords), must match tools/botplayer.mjs defaults
SPACING = 400.0
HALF = 40.0
LANE = 20.0


def node_xy(i, j):
    return (HALF + i * SPACING, HALF + j * SPACING)


RING = [(3, 5), (3, 3), (6, 3), (6, 5)]  # start corner is east of the spawn


class Driver:
    """Steer-to-waypoint bot sending real key down/up events."""

    def __init__(self, page):
        self.page = page
        self.wp = 0
        self.keys = set()
        self.recover_until = 0.0
        self.stuck_t = 0.0
        self.last_progress = None
        self.hot = False       # hot laps: full throttle, drift corners, no brakes
        self.override = None   # (x, y, reach) temporary waypoint (errands)

    def targets(self):
        pts = []
        for k, (i, j) in enumerate(RING):
            pi, pj = RING[(k - 1) % len(RING)]
            x0, y0 = node_xy(pi, pj)
            x1, y1 = node_xy(i, j)
            dx, dy = x1 - x0, y1 - y0
            ln = math.hypot(dx, dy) or 1.0
            rx, ry = -dy / ln, dx / ln  # right-hand side (screen coords)
            pts.append((x1 + rx * LANE, y1 + ry * LANE))
        return pts

    def set_keys(self, want: set):
        for k in want - self.keys:
            self.page.keyboard.down(k)
        for k in list(self.keys - want):
            self.page.keyboard.up(k)
        self.keys = set(want)

    def tick(self, st, t_now):
        p = st["player"]
        if self.hot and self.override:
            # ram mode: aim straight at the override point (a traffic car's
            # live position), never brake — collisions are the goal
            tx, ty = self.override[0], self.override[1]
        elif self.override:
            tx, ty, reach = self.override
            d = math.hypot(tx - p["x"], ty - p["y"])
            speed0 = p.get("speed", 0.0)
            # brake so the car stops INSIDE the zone (physics: v²/2a + slack);
            # release below 25 px/s — holding 's' from standstill is REVERSE
            brake_dist = max(46.0, speed0 * speed0 / (2 * 560) + 36)
            if d < brake_dist:
                self.set_keys({"s"} if speed0 > 25 else set())
                return
            if d < reach + 30 and speed0 < 55:
                # inside the zone and slow: hold still for the dwell timer
                self.set_keys(set())
                return
        else:
            tx, ty = self.targets()[self.wp]
            d = math.hypot(tx - p["x"], ty - p["y"])
            if d < 120:
                self.wp = (self.wp + 1) % len(self.targets())
                tx, ty = self.targets()[self.wp]
                d = math.hypot(tx - p["x"], ty - p["y"])

        # stuck recovery: speed-based (a grinding car still creeps, so we
        # cannot use position alone)
        if p.get("speed", 0.0) < 25:
            self.stuck_t += STEP
        else:
            self.stuck_t = 0.0
        if self.stuck_t > 1.5:
            self.recover_until = t_now + 0.9
            self.stuck_t = 0.0

        if t_now < self.recover_until:
            self.set_keys({"s"})
            return

        desired = math.atan2(ty - p["y"], tx - p["x"])
        d_ang = (desired - p["h"] + math.pi) % (2 * math.pi) - math.pi
        speed = p.get("speed", 0.0)
        want = set()
        # screen coords: positive d_ang = need clockwise turn = steer right = 'd'
        if d_ang > 0.12:
            want.add("d")
        elif d_ang < -0.12:
            want.add("a")
        if self.hot:
            # hot laps: floor it, drift through corners, trade paint with traffic
            want.add("w")
            if not self.override and abs(d_ang) > 0.7 and speed > 190:
                want.add(" ")
            self.set_keys(want)
            return
        if abs(d_ang) < 0.9 or speed < 60:
            want.add("w")
        if d < 260 and speed > 200:
            want.discard("w")
            want.add("s")
        if abs(d_ang) > 1.4 and speed > 120:
            want.add("s")
            want.discard("w")
        self.set_keys(want)


def serve_forever(port):
    handler = functools.partial(http.server.SimpleHTTPRequestHandler)
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("127.0.0.1", port), handler) as httpd:
        httpd.serve_forever()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="out/shots")
    ap.add_argument("--width", type=int, default=960)
    ap.add_argument("--height", type=int, default=540)
    ap.add_argument("--seconds", type=float, default=22.0)
    ap.add_argument("--record", default=None, help="also write numbered PNG frames every N ms")
    ap.add_argument("--frame-ms", type=int, default=66)
    ap.add_argument("--seed", default="20261213")
    ap.add_argument("--page", default="index.html")
    args = ap.parse_args()

    os.makedirs(args.out, exist_ok=True)
    threading.Thread(target=serve_forever, args=(PORT,), daemon=True).start()

    from playwright.sync_api import sync_playwright

    errors: list[str] = []
    pageerrors: list[str] = []
    frames_meta: list[dict] = []

    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=["--disable-dev-shm-usage", "--force-color-profile=srgb"])
        page = browser.new_page(viewport={"width": args.width, "height": args.height},
                                device_scale_factor=1)
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: pageerrors.append(str(e)))

        page.goto(f"http://127.0.0.1:{PORT}/{args.page}?seed={args.seed}")
        page.wait_for_timeout(1500)
        page.screenshot(path=os.path.join(args.out, "01_title.png"))

        # start via the real keyboard path (Enter triggers startGame)
        page.keyboard.press("Enter")
        page.wait_for_timeout(400)

        driver = Driver(page)
        shots_at = {4.0: "02_early_drive", 8.0: "03_cornering",
                    12.0: "04_panel_visible", 16.0: "05_heat_chase", 20.0: "06_late_run"}
        record_every = args.frame_ms / 1000.0
        next_frame_t = 0.0
        frame_idx = 0
        t0 = time.time()
        fps_samples = []
        while time.time() - t0 < args.seconds:
            tick_start = time.time()
            st = page.evaluate("""() => {
                const g = window.__NP.game;
                return {
                  player: {x: g.player.x, y: g.player.y, h: g.player.h,
                           vx: g.player.vx, vy: g.player.vy, speed: g.player.speed},
                  state: window.__NP.state,
                  heat: g.heat, cash: g.cash,
                  conf: g.learner.confidence(),
                  police: g.police.length,
                  mission: g.mission ? g.mission.kind : null,
                  inputCtl: {...window.__NP.input.controls},
                };
            }""")
            driver.tick(st, time.time() - t0)
            if st["state"] == "busted":
                page.keyboard.press("Enter")  # run again
            t_rel = time.time() - t0
            for at, name in list(shots_at.items()):
                if t_rel >= at:
                    page.screenshot(path=os.path.join(args.out, f"{name}.png"))
                    del shots_at[at]
            if args.record and t_rel >= next_frame_t:
                frame_idx += 1
                fp = os.path.join(args.out, f"f{frame_idx:05d}.png")
                page.screenshot(path=fp)
                frames_meta.append({"file": os.path.basename(fp), "t": round(t_rel, 3)})
                next_frame_t = t_rel + record_every
            # fps probe once at ~10 s
            if 9.0 < t_rel < 9.4 and not fps_samples:
                fps_samples.append(page.evaluate(
                    """() => new Promise(res => { let n=0; const t0=performance.now();
                       function f(){ n++; if (performance.now()-t0>=1000) res(n); else requestAnimationFrame(f); }
                       requestAnimationFrame(f); })"""))
            wait = STEP - (time.time() - tick_start)
            if wait > 0:
                time.sleep(wait)

        driver.set_keys(set())
        final_state = page.evaluate("""() => ({state: window.__NP.state, cash: window.__NP.game.cash,
            conf: window.__NP.game.learner.confidence(), heat: window.__NP.game.heat,
            police: window.__NP.game.police.length,
            missions: window.__NP.game.stats.missionsDone,
            distance: window.__NP.game.stats.distance,
            keysHeld: Object.keys(window.__NP.input.keys).filter(k => window.__NP.input.keys[k])})""")
        browser.close()

    report = {
        "consoleErrors": errors[:20],
        "consoleErrorCount": len(errors),
        "pageErrors": pageerrors,
        "fpsSample": fps_samples,
        "finalState": final_state,
        "lastControls": st.get("inputCtl") if "st" in dir() else None,
        "viewport": [args.width, args.height],
        "seed": args.seed,
        "page": args.page,
        "recordedFrames": len(frames_meta) if args.record else 0,
    }
    if args.record:
        with open(os.path.join(args.out, "frames.json"), "w", encoding="utf-8") as f:
            json.dump(frames_meta, f)
    with open(os.path.join(args.out, "smoke_report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)
    print(json.dumps(report, indent=2))
    return 1 if (errors or pageerrors) else 0


if __name__ == "__main__":
    raise SystemExit(main())
