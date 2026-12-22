"""The one way these scripts start a browser, so a test run never slows Solace down (asg 19035).

    from browser import launch
    with sync_playwright() as pw:
        browser = launch(pw)

* draws on the graphics card, and only while `solace_gpu.py status` says it is ours: it asks
  again every few seconds and stops the run (exit 75) when Todd takes the card back;
* one browser run at a time across every seat on this machine (waits its turn);
* keeps every process it starts, Chrome's own GPU process included, at below-normal priority.

DD_SOFTWARE_GL=1 draws on the processor instead. That pins all 24 cores: only when Todd is asleep.
HEADLESS ONLY - never opens a window.
"""
import atexit
import json
import msvcrt
import os
import subprocess
import sys
import tempfile
import threading
import time

import psutil

GPU_ARGS = ["--mute-audio", "--use-angle=d3d11", "--ignore-gpu-blocklist"]
SOFTWARE_ARGS = ["--mute-audio", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
LOCK = os.path.join(tempfile.gettempdir(), "drone-derby-browser.lock")
# The lending ledger lives in a sibling project on this drive; without it nothing is lent.
GPU_STATUS = os.path.join(os.path.splitdrive(os.path.abspath(__file__))[0] + os.sep, "Pantheon", "src", "solace_gpu.py")
CHECK_S = 8
STOPPED = 75


def gpu_is_ours() -> bool:
    try:
        out = subprocess.run([sys.executable, GPU_STATUS, "status"],
                             capture_output=True, text=True, timeout=30)
        return "ours" in json.loads(out.stdout.strip().splitlines()[-1]).get("line", "")
    except (OSError, ValueError, IndexError, subprocess.TimeoutExpired):
        return False  # can't tell: treat it as Todd's


def take_turn(wait_s: int = 900) -> None:
    """Hold the machine-wide lock until this process exits (Windows drops it even on a crash)."""
    f = open(LOCK, "a+")
    said = False
    end = time.time() + wait_s
    while True:
        try:
            f.seek(0)
            msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
            atexit.register(f.close)
            return
        except OSError:
            if time.time() > end:
                sys.exit("REFUSED: another browser run still has the machine")
            if not said:
                print("waiting for another browser run to finish", flush=True)
                said = True
            time.sleep(3)


def stop_run() -> None:
    print("STOPPED: the graphics card is not ours any more", flush=True)
    for p in psutil.Process().children(recursive=True):
        try:
            p.kill()
        except psutil.Error:
            pass
    os._exit(STOPPED)


def watch(on_gpu: bool) -> None:
    """Chrome raises its GPU process above normal by itself, and starts new ones, so keep looking."""
    low = psutil.BELOW_NORMAL_PRIORITY_CLASS
    me = psutil.Process()
    me.nice(low)

    def loop() -> None:
        check = time.time() + CHECK_S
        while True:
            for p in me.children(recursive=True):
                try:
                    if p.nice() not in (low, psutil.IDLE_PRIORITY_CLASS):
                        p.nice(low)
                except psutil.Error:
                    pass
            if on_gpu and time.time() > check:
                if not gpu_is_ours():
                    stop_run()
                check = time.time() + CHECK_S
            time.sleep(1)

    threading.Thread(target=loop, daemon=True).start()


def launch(pw):
    on_gpu = os.environ.get("DD_SOFTWARE_GL") != "1"
    take_turn()  # first: the card can change hands while we queue
    if on_gpu and not gpu_is_ours():
        sys.exit("REFUSED: the graphics card is not ours right now")
    watch(on_gpu)
    return pw.chromium.launch(headless=True, args=GPU_ARGS if on_gpu else SOFTWARE_ARGS)
