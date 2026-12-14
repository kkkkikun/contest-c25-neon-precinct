#!/usr/bin/env python3
"""capture_video.py — records REAL gameplay for the demo video.

Everything on screen is the real game driven by real key events:
  * fresh session (learner empty)  -> segment A  "the AI knows nothing yet"
  * several warm-up laps (same bot habit) -> the learner genuinely trains
  * after learning                 -> segment B  "the AI predicts your routes"
Video: Playwright context recording (Chromium screencast) -> gameplay.webm,
cut into segments later with ffmpeg. The sim event log + speed/siren samples
are saved for the offline audio track.

Usage (repo root, playwright-enabled python):
  python3 tools/capture_video.py --out out/video --width 1920 --height 1080
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from smoke_test import Driver, serve_forever, PORT  # noqa: E402


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="out/video")
    ap.add_argument("--width", type=int, default=1920)
    ap.add_argument("--height", type=int, default=1080)
    ap.add_argument("--seed", default="20261213")
    ap.add_argument("--page", default="index.html")
    ap.add_argument("--fresh", type=float, default=28.0, help="segment A seconds")
    ap.add_argument("--warm", type=float, default=42.0, help="warm-up seconds (not in final cut)")
    ap.add_argument("--after", type=float, default=44.0, help="segment B seconds")
    args = ap.parse_args()

    os.makedirs(args.out, exist_ok=True)
    import threading
    threading.Thread(target=serve_forever, args=(PORT,), daemon=True).start()

    from playwright.sync_api import sync_playwright

    samples: list[dict] = []
    markers: list[dict] = []
    pageerrors: list[str] = []
    t0 = time.time()

    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=["--disable-dev-shm-usage", "--force-color-profile=srgb"])
        context = browser.new_context(
            viewport={"width": args.width, "height": args.height},
            device_scale_factor=1,
            record_video_dir=args.out,
            record_video_size={"width": args.width, "height": args.height},
        )
        page = context.new_page()
        page.on("pageerror", lambda e: pageerrors.append(str(e)))

        page.goto(f"http://127.0.0.1:{PORT}/{args.page}?seed={args.seed}")
        page.wait_for_timeout(1500)
        t_start = time.time() - t0
        page.keyboard.press("Enter")  # start the run (real key)
        t_fresh_begin = time.time() - t0
        page.wait_for_timeout(250)

        driver = Driver(page)

        def drive(seconds: float, label: str):
            tend = time.time() + seconds
            while time.time() < tend:
                tick = time.time()
                st = page.evaluate("""() => {
                    const g = window.__NP.game;
                    let siren = 0;
                    for (const pc of g.police) if (pc.siren) {
                        const d = Math.hypot(pc.x - g.player.x, pc.y - g.player.y);
                        siren = Math.max(siren, 1 - d / 700);
                    }
                    return {
                      player: {x: g.player.x, y: g.player.y, h: g.player.h, speed: g.player.speed},
                      state: window.__NP.state, heat: g.heat, cash: g.cash,
                      conf: g.learner.confidence(), police: g.police.length, siren,
                      drift: Math.abs(g.player.vlat) > 110 && g.player.speed > 110,
                    };
                }""")
                t_rel = time.time() - t0
                driver.tick(st, t_rel)
                samples.append({"t": round(t_rel, 3), "speed": round(st["player"]["speed"], 1),
                                "siren": round(st["siren"], 3), "drift": bool(st["drift"]),
                                "conf": round(st["conf"], 3), "heat": round(st["heat"], 2),
                                "police": st["police"], "seg": label})
                if st["state"] == "busted":
                    page.keyboard.press("Enter")
                wait = 1 / 30 - (time.time() - tick)
                if wait > 0:
                    time.sleep(wait)

        markers.append({"label": "fresh_begin", "t": t_fresh_begin})

        # ---- segment A: attempt a real contract (pickup -> dropoff) ----
        def mission_state():
            return page.evaluate("""() => {
                const g = window.__NP.game;
                const m = g.mission;
                const t = g.missionTargetPos();
                return {kind: m && m.kind, phase: m && m.phase,
                        done: m && m.done, failed: m && m.failed, target: t,
                        cash: g.cash};
            }""")

        errand_deadline = time.time() + min(args.fresh, 30.0)
        phase_seen = 0
        while time.time() < errand_deadline:
            tick = time.time()
            st = page.evaluate("""() => {
                const g = window.__NP.game;
                const t = g.missionTargetPos();
                let siren = 0;
                return {player: {x: g.player.x, y: g.player.y, h: g.player.h, speed: g.player.speed},
                        state: window.__NP.state, siren,
                        conf: g.learner.confidence(), heat: g.heat, cash: g.cash, police: g.police.length};
            }""")
            ms = mission_state()
            t_rel = time.time() - t0
            if ms["kind"] == "checkpoint":
                driver.override = None  # just drive the ring; gates may complete en route
            if ms["kind"] == "checkpoint" or ms["done"] or ms["failed"]:
                driver.override = None
                driver.tick(st, t_rel)
            elif ms["phase"] == 0 and ms["target"]:
                driver.override = (ms["target"]["x"], ms["target"]["y"], 46)
                driver.tick(st, t_rel)
                phase_seen = 0
            elif ms["phase"] == 1 and ms["target"]:
                driver.override = (ms["target"]["x"], ms["target"]["y"], 40)
                driver.tick(st, t_rel)
                phase_seen = 1
            else:
                driver.override = None
                driver.tick(st, t_rel)
            samples.append({"t": round(t_rel, 3), "speed": round(st["player"]["speed"], 1),
                            "siren": 0.0, "drift": False, "conf": round(st["conf"], 3),
                            "heat": round(st["heat"], 2), "police": st["police"], "seg": "fresh"})
            if st["state"] == "busted":
                page.keyboard.press("Enter")
            wait = 1 / 30 - (time.time() - tick)
            if wait > 0:
                time.sleep(wait)
        driver.override = None
        markers.append({"label": "errand_end", "t": time.time() - t0,
                        "cash": ms.get("cash"), "phase": phase_seen})

        # ---- raise heat with REAL crimes: hot ring laps; when a pedestrian is
        # within reach (roadside/corner), home onto them for the +1.0 hit ----
        def crime_mode(seconds: float, goal_heat: float, seg: str = "hot"):
            driver.hot = True
            deadline = time.time() + seconds
            st = None
            while time.time() < deadline:
                tick = time.time()
                st = page.evaluate("""() => {
                    const g = window.__NP.game;
                    let best = null, bd = 1e9;
                    for (const p of g.peds) {
                        const d = Math.hypot(p.x - g.player.x, p.y - g.player.y);
                        if (d < bd) { bd = d; best = {x: p.x, y: p.y, d}; }
                    }
                    const near = best && best.d < 150 ? best : null;
                    return {player: {x: g.player.x, y: g.player.y, h: g.player.h, speed: g.player.speed},
                            state: window.__NP.state, heat: g.heat,
                            conf: g.learner.confidence(), police: g.police.length, ntarget: near};
                }""")
                t_rel = time.time() - t0
                driver.override = (st["ntarget"]["x"], st["ntarget"]["y"]) if st["ntarget"] else None
                driver.tick(st, t_rel)
                samples.append({"t": round(t_rel, 3), "speed": round(st["player"]["speed"], 1),
                                "siren": 0.0, "drift": True, "conf": round(st["conf"], 3),
                                "heat": round(st["heat"], 2), "police": st["police"], "seg": seg})
                if st["state"] == "busted":
                    page.keyboard.press("Enter")
                if st["heat"] >= goal_heat:
                    break
                wait = 1 / 30 - (time.time() - tick)
                if wait > 0:
                    time.sleep(wait)
            driver.hot = False
            driver.override = None
            return st["heat"] if st else 0.0

        heat_after_hot = crime_mode(38.0, 1.15)
        markers.append({"label": "hot_end", "t": time.time() - t0, "heat": heat_after_hot})

        # ---- warm laps: chasers on your tail while the model keeps training ----
        remaining_warm = max(4.0, args.warm - (time.time() - (t0 + args.fresh + 40.0)))
        markers.append({"label": "warm_begin", "t": time.time() - t0})
        drive(remaining_warm, "warm")

        # ---- segment B: the learned chief hunts you; keep the chase alive ----
        markers.append({"label": "after_begin", "t": time.time() - t0})
        tend_after = time.time() + args.after
        while time.time() < tend_after:
            h = page.evaluate("""() => ({heat: window.__NP.game.heat,
                                        state: window.__NP.state})""")
            if h["state"] == "busted":
                page.keyboard.press("Enter")  # new run, same learner memory
            if h["heat"] < 1.05:
                # back on the wrong side of the law (the player's choice, real game)
                crime_mode(min(14.0, max(2.0, tend_after - time.time())), 1.35, "burst")
            else:
                drive(min(5.0, max(1.0, tend_after - time.time())), "after")

        driver.set_keys(set())
        final_state = page.evaluate("""() => ({state: window.__NP.state, cash: window.__NP.game.cash,
            conf: window.__NP.game.learner.confidence(), heat: window.__NP.game.heat,
            police: window.__NP.game.police.length, missions: window.__NP.game.stats.missionsDone,
            distance: window.__NP.game.stats.distance})""")
        event_log = page.evaluate("window.__npEventLog")

        video = page.video
        context.close()  # finalizes the webm
        webm_path = video.path()
        out_webm = os.path.join(args.out, "gameplay.webm")
        os.replace(webm_path, out_webm)
        browser.close()

    t_end = time.time() - t0
    meta = {
        "webm": "gameplay.webm",
        "width": args.width, "height": args.height, "seed": args.seed,
        "t_start": round(t_start, 3), "t_fresh_begin": round(t_fresh_begin, 3),
        "t_end": round(t_end, 3),
        "segments": {"fresh": args.fresh, "warm": args.warm, "after": args.after},
        "markers": markers,
        "finalState": final_state,
        "pageErrors": pageerrors,
        "samples": len(samples),
    }
    with open(os.path.join(args.out, "capture_meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)
    with open(os.path.join(args.out, "samples.json"), "w", encoding="utf-8") as f:
        json.dump(samples, f)
    with open(os.path.join(args.out, "events.json"), "w", encoding="utf-8") as f:
        json.dump(event_log, f)
    print(json.dumps(meta, indent=2))
    return 1 if pageerrors else 0


if __name__ == "__main__":
    raise SystemExit(main())
