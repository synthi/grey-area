#!/usr/bin/env python3
"""Serve the face page, plus what a web page can't do on its own: save files, open Finder,
restart Grey Area, and be the virtual grid and arc.

run-norns-mac.sh runs it in place of `python3 -m http.server`:

  face-server.py <port> <face folder> <user folder> [audio status file]

It serves the face folder (the built page, grey-area/face/dist) as static files, and adds a
small API under /api/ for the page (grey-area/face/src/):

  GET  /api/info              what works here: "audio" (this server is there), "open",
                              "grid", "arc", "restart", "mic" ("on" or "off" for this run,
                              null when there is no Mac audio to change), "device" (the
                              device GA_JACK_DEVICE names, which the input uses instead of
                              Sound settings' input; null when it isn't set), "maiden" (its
                              URL, or null when it isn't built), "lan" ("on" or "off": whether
                              the face is served to this network too, null when it can't be
                              changed) and "lanurl" (the address to open on an iPad, or null)
  GET  /api/status            {"audio": "stopped", "at": "HH:MM:SS"} once JACK has stopped on
                              its own (grey-area/mac/jack-watch.sh writes the status file),
                              else {"audio": "on"}; the page shows a banner from it (status.ts)
  GET  /api/stats             how hard the Mac is working, for the bar's meter (meter.tsx):
                              {"dsp": 5.9, "procs": {"jackd": 0.4, "crone": 2.0, "sclang":
                              1.2, "scsynth": 3.1, "matron": 0.3}, "total": 7.0}
                              dsp is JACK's DSP load, how full the audio thread is (the number
                              to watch: near 100 the sound glitches), null when JACK isn't
                              running; procs is what each part of Grey Area takes of a CPU
                              (ps's pcpu: a decaying average of up to a minute)
  GET  /api/run/events        a live stream (server-sent events) that stays quiet until this
                              server is stopped, then says why, once, as a "run" event:
                              {"run": "stop"} or {"run": "restart"}, from what
                              run-norns-mac.sh wrote to <work dir>/stopping (anything else is
                              a stop). The grid and arc streams below send the same event, so
                              the page opens this one only when it has neither (each open
                              stream holds one of the browser's 6 connections to this server).
                              The link line shows Stopped or Restarting from it (face.ts)
  POST /api/audio?name=FILE   the request body is a sound file; it is saved as
                              <user folder>/audio/FILE (never over an existing file: a
                              number is added) and the answer says where, and its sample
                              rate when the header shows it

and for the control bar (grey-area/face/src/bar/):

  POST /api/open?what=WHAT    opens the user folder (WHAT=folder), its audio folder
                              (audio) or tapes (tape) in Finder; macOS only
  POST /api/restart           restarts Grey Area as run-norns-mac.sh restart does (saving
                              norns' state first), detached, since the restart stops this
                              server too; only when the run script started it (GA_RUN, GA_WE)
  POST /api/quit              stops Grey Area as run-norns-mac.sh stop does (saving norns'
                              state first), detached in the same way
  POST /api/mic?on=1|0        saves the input setting (the bar's Input: macOS's sound input,
                              not only the microphone) in <work dir>/settings/mic, which
                              the run script reads at start, then restarts Grey Area with it
                              (a plain restart keeps the run's GA_MIC)
  POST /api/lan?on=1|0        saves the iPad/LAN setting in <work dir>/settings/lan, which the
                              run script reads at start (it serves the face with
                              GA_FACE_HOST=0.0.0.0 then, and gives matron's link the same
                              treatment through GA_FACE_URL), then restarts Grey Area with it (a
                              plain restart keeps the run's GA_FACE_HOST and GA_FACE_URL)

and the face page's virtual grid and arc (grey-area/face/src/grid.ts, arc.ts):

  GET  /api/grid/events       a live stream (server-sent events) of the grid: whether it is
                              on, its size and its LED level (0-15) per key, sent on change
  POST /api/grid?size=N       turns the virtual grid on as a monome 64, 128 or 256, or off
                              (N=0)
  POST /api/grid/key?x=&y=&z= a key down (z=1) or up (z=0), 0-based as serialosc's
  GET  /api/arc/events        the same for the arc: its size and 64 LED levels per ring
  POST /api/arc?size=N        turns the virtual arc on as a monome arc 2 or 4, or off (N=0)
  POST /api/arc/enc?n=&d=     turns encoder n (0-based) by d ticks (1024 to a turn); sent to
                              matron in steps of at most ARC_MAX_STEP ticks
  POST /api/arc/key?n=&z=     encoder n's push key down (z=1) or up (z=0)

Each is a serialosc device (serialosc_device.py) that answers /serialosc/list on UDP
127.0.0.1:12012, where matron asks besides serialosc's own 12002 (platform/monome_shim.c),
so matron opens them like devices reached through serialosc and has no code of its own for
them. Each is listed only while it is on; turning it off makes matron remove it within half
a second.

It listens on this Mac only (127.0.0.1), unless the iPad/LAN setting is on, or GA_FACE_HOST
names another address (0.0.0.0 serves this network, which is what <work dir>/settings/lan makes
the run script set): the face can then be opened on an iPad or another Mac at
http://<this Mac's address>:PORT, and anything on the network can use it too - press the grid
and arc, drop sound files, restart or stop Grey Area - so it is off until asked for. The page
draws the screen and sends the keys straight to matron, not through this server, so the same
setting puts matron's link (ws://0.0.0.0:5558, run-norns-mac.sh's GA_FACE_URL) on the network
as well; without it an iPad opens the page and has a black screen and dead keys, since the
page's own 127.0.0.1 is the iPad. Any web page open in a browser here can still send requests
to 127.0.0.1, so the API answers only requests that come from the face page itself: the Host
must be 127.0.0.1, localhost, or (with the LAN setting on) one of this Mac's own names and
addresses (a page on another name pointed at this Mac by DNS can't pass, so DNS rebinding
fails), an Origin, when the browser sends one, must be this server's own, and a custom header
(X-Grey-Area) must be present, which a page on another origin can't add without a CORS
preflight that this server never approves (it has no OPTIONS handler). File names are reduced
to a plain name with a sound file extension, so nothing can be written outside the audio
folder. The event streams are GETs, which a browser's EventSource can't add a header to; they
only read the LEDs and why the server is going, and a page on another origin can't read them
(no CORS headers), so they check the Host and Origin only.
"""
import atexit
import json
import os
import pty
import queue
import re
import select
import shutil
import signal
import socket
import struct
import subprocess
import sys
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from serialosc_device import Device, osc_msg, parse  # noqa: E402

# what the device's libsndfile (1.0.31 on Raspberry Pi OS bullseye) reads; no mp3 there
SOUND_EXT = {".wav", ".wave", ".aif", ".aiff", ".flac", ".ogg"}
MAX_BYTES = 2 * 1024 ** 3  # 2 GB; softcut's buffer holds about 5.8 minutes anyway
LOCAL_HOSTS = {"127.0.0.1", "localhost"}
LAN_BINDS = ("0.0.0.0", "::")  # GA_FACE_HOST values that serve this network


def own_hosts():
    """The names and addresses this Mac's face can be reached by from another device, besides
    127.0.0.1 and localhost: its host name with and without .local (which the iPad's Safari finds
    by Bonjour) and its IPv4 addresses. It also returns the address another device on this
    network reaches it by: the one the route out picks, which is the one a router hands out."""
    names, address = set(), None
    try:
        host = socket.gethostname()
    except OSError:
        host = ""
    for name in {host, host.split(".")[0]}:
        if name:
            names.add(name)
            if not name.endswith(".local"):  # gethostname has it already on this Mac
                names.add(name + ".local")
    try:
        for info in socket.getaddrinfo(host, None, socket.AF_INET):
            names.add(info[4][0])
    except OSError:
        pass
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            # connecting a UDP socket sends nothing: it only picks the route (TEST-NET-1, never
            # routed on a home network)
            s.connect(("192.0.2.1", 9))
            address = s.getsockname()[0]
    except OSError:
        pass  # no network: the names above are all there is
    if address and not address.startswith("127."):
        names.add(address)
    return {h.lower() for h in names if h}, address


def safe_name(name):
    """A plain file name with a sound extension, or None."""
    name = os.path.basename(name.replace("\\", "/")).strip()
    name = re.sub(r"[\x00-\x1f/:]", "", name)
    if not name or name.startswith("."):
        return None
    if os.path.splitext(name)[1].lower() not in SOUND_EXT:
        return None
    return name


def free_path(folder, name):
    """folder/name, or folder/'stem 2.ext' and up if that exists."""
    stem, ext = os.path.splitext(name)
    path, n = os.path.join(folder, name), 2
    while os.path.exists(path):
        path, n = os.path.join(folder, f"{stem} {n}{ext}"), n + 1
    return path


def wav_rate(path):
    """Sample rate and channels from a WAV or AIFF header, or (None, None)."""
    try:
        with open(path, "rb") as f:
            head = f.read(4096)
    except OSError:
        return None, None
    if head[:4] == b"RIFF" and head[8:12] == b"WAVE":
        i = 12
        while i + 8 <= len(head):
            cid, size = head[i:i + 4], struct.unpack("<I", head[i + 4:i + 8])[0]
            if cid == b"fmt " and i + 16 <= len(head):
                ch, rate = struct.unpack("<HI", head[i + 10:i + 16])
                return rate, ch
            i += 8 + size + (size & 1)
    if head[:4] == b"FORM" and head[8:12] in (b"AIFF", b"AIFC"):
        i = 12
        while i + 8 <= len(head):
            cid, size = head[i:i + 4], struct.unpack(">I", head[i + 4:i + 8])[0]
            if cid == b"COMM" and i + 26 <= len(head):
                ch = struct.unpack(">h", head[i + 8:i + 10])[0]
                # 80-bit extended float: sign/exponent, then a 64-bit mantissa
                exp = struct.unpack(">H", head[i + 16:i + 18])[0] & 0x7FFF
                mant = struct.unpack(">Q", head[i + 18:i + 26])[0]
                return int(round(mant * 2.0 ** (exp - 16383 - 63))), ch
            i += 8 + size + (size & 1)
    return None, None


# ---- the virtual grid and arc ----

VIRTUAL_PORT = 12012  # where matron asks for Grey Area's own devices
VIRTUAL_ID = "virtual"  # matron shows them as "monome 128 virtual", "monome arc 4 virtual"
GRID_SIZES = {64: (8, 8), 128: (16, 8), 256: (16, 16)}
ARC_SIZES = (2, 4)  # encoders
# a real arc reports small deltas, often, and some scripts act once per message, so a big turn
# from the page goes to matron as several messages of at most this many ticks
ARC_MAX_STEP = 8
FRAME_S = 1 / 60  # LED updates to the page at most this often


class Virtual:
    """The virtual grid or arc: a serialosc device while it is on, and the pages watching it."""

    def __init__(self, kind, available):
        self.kind = kind  # "grid" or "arc"
        self.available = available
        self.lock = threading.Lock()
        self.size = 0  # 0 off; 64 / 128 / 256 for a grid, 2 / 4 for an arc
        self.dev = None
        self.watchers = []  # one queue per open event stream
        self.dirty = threading.Event()
        if available:
            threading.Thread(target=self.push, daemon=True).start()

    def sizes(self):
        return GRID_SIZES if self.kind == "grid" else ARC_SIZES

    def current(self):
        with self.lock:
            return self.dev

    def set_size(self, size):
        with self.lock:
            if size == self.size:
                return
            old, self.dev, self.size = self.dev, None, size
            # a new device (and port) per size, so matron sees the old one go and the new one
            # arrive rather than a device changing size under a script
            if size and self.kind == "grid":
                cols, rows = GRID_SIZES[size]
                self.dev = Device(VIRTUAL_ID, f"monome {size}", cols, rows, on_led=self.dirty.set)
            elif size:
                self.dev = Device(VIRTUAL_ID, f"monome arc {size}", 0, 0, rings=size, on_led=self.dirty.set)
        if old is not None:
            old.close()
        name = ("monome " if self.kind == "grid" else "monome arc ") + str(size)
        sys.stderr.write(f"face-server: virtual {self.kind} {name if size else 'off'}\n")
        self.dirty.set()

    def key(self, x, y, z):
        """a grid key"""
        dev = self.current()
        if dev is None or self.kind != "grid":
            return False
        cols, rows = dev.size()
        if not (0 <= x < cols and 0 <= y < rows):
            return False
        dev.key(x, y, 1 if z else 0)
        return True

    def enc(self, n, d):
        """an arc encoder turned by d ticks"""
        dev = self.current()
        if dev is None or self.kind != "arc" or not 0 <= n < dev.rings:
            return False
        while d:
            step = max(-ARC_MAX_STEP, min(ARC_MAX_STEP, d))
            dev.enc(n, step)
            d -= step
        return True

    def enc_key(self, n, z):
        """an arc encoder's push key"""
        dev = self.current()
        if dev is None or self.kind != "arc" or not 0 <= n < dev.rings:
            return False
        dev.enc_key(n, 1 if z else 0)
        return True

    def state(self):
        with self.lock:
            dev, size = self.dev, self.size
        if dev is None:
            return {"size": 0}
        cols, rows, intensity, levels = dev.snapshot()
        hexes = "".join("0123456789abcdef"[v] for v in levels)
        if self.kind == "arc":
            return {"size": size, "rings": dev.rings, "intensity": intensity, "claimed": dev.claimed,
                    "levels": hexes}
        return {"size": size, "cols": cols, "rows": rows, "intensity": intensity, "claimed": dev.claimed,
                "levels": hexes}

    def push(self):
        """send the state to every page watching, at most 60 times a second"""
        while True:
            self.dirty.wait()
            self.dirty.clear()
            msg = json.dumps(self.state())
            with self.lock:
                watchers = list(self.watchers)
            for q in watchers:
                q.put(msg)
            time.sleep(FRAME_S)

    def watch(self):
        q = queue.Queue()
        q.put(json.dumps(self.state()))
        with self.lock:
            self.watchers.append(q)
        return q

    def unwatch(self, q):
        with self.lock:
            if q in self.watchers:
                self.watchers.remove(q)


class Virtuals:
    """The grid and the arc, listed together on 12012 (one /serialosc/device each while on)."""

    def __init__(self):
        self.list_sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            self.list_sock.bind(("127.0.0.1", VIRTUAL_PORT))
            available = True
        except OSError as e:
            sys.stderr.write(f"face-server: no virtual grid or arc, port {VIRTUAL_PORT} is taken ({e})\n")
            available = False
        self.available = available
        self.grid = Virtual("grid", available)
        self.arc = Virtual("arc", available)
        if available:
            threading.Thread(target=self.serve, daemon=True).start()

    def get(self, kind):
        return self.grid if kind == "grid" else self.arc

    def serve(self):
        """answer the list with what is on, and the devices' own messages"""
        while True:
            pairs = [(v, v.current()) for v in (self.grid, self.arc)]
            devs = [(v, d) for v, d in pairs if d is not None]
            try:
                ready, _, _ = select.select([self.list_sock] + [d.sock for _, d in devs], [], [], 0.25)
            except (OSError, ValueError):
                continue  # a device was closed under us by set_size
            if self.list_sock in ready:
                data, _ = self.list_sock.recvfrom(2048)
                addr, args = parse(data)
                if addr == "/serialosc/list" and len(args) == 2:
                    for v, d in devs:
                        if d is not v.current():
                            continue
                        try:
                            self.list_sock.sendto(osc_msg("/serialosc/device", d.id, d.type, d.dev_port),
                                                  (str(args[0]), int(args[1])))
                        except (OSError, ValueError):
                            pass
            for v, d in devs:
                if d.sock in ready:
                    was = d.claimed
                    d.recv()
                    if d.claimed != was:
                        v.dirty.set()


class Lifecycle:
    """The pages' streams (/api/run/events, and the grid's and arc's), told once why this
    server is going. A stream's queue gets ("run", message) for it."""

    def __init__(self):
        self.lock = threading.Lock()
        self.watchers = []  # (queue, sent): sent is set once the page has been told

    def watch(self, q=None):
        w = (q or queue.Queue(), threading.Event())
        with self.lock:
            self.watchers.append(w)
        return w

    def unwatch(self, w):
        with self.lock:
            if w in self.watchers:
                self.watchers.remove(w)
        w[1].set()

    def bye(self, why, wait=0.5):
        """tell every page why, and wait (at most `wait` s) until each has been sent it"""
        msg = json.dumps({"run": why})
        with self.lock:
            watchers = list(self.watchers)
        for q, _ in watchers:
            q.put(("run", msg))
        end = time.monotonic() + wait
        for _, sent in watchers:
            sent.wait(max(0.0, end - time.monotonic()))


def stop_reason():
    """what run-norns-mac.sh's stop() wrote to <work dir>/stopping: "restart" when Grey Area
    is coming back, else "stop" (and a stop it is when nothing was written: the server was
    killed some other way, and nothing will start it again)"""
    try:
        with open(os.path.join(os.environ["GA_WE"], "stopping")) as f:
            return "restart" if f.read().strip() == "restart" else "stop"
    except (KeyError, OSError):
        return "stop"


# ---- how hard the Mac is working (the bar's meter) ----

# jack_cpu_load prints one line a second: "jack DSP load 3.398137" on this Mac's JACK
DSP_RE = re.compile(r"DSP load\s+([0-9]+(?:\.[0-9]+)?)")
PS_RE = re.compile(r"^\s*([0-9]+(?:\.[0-9]+)?)\s+(\S.*)$")
# the parts of Grey Area the meter tells apart, by the first word of their command line, which
# is how the run script starts them all (matron, crone and the SuperCollider ones by full path,
# so that word is the program's name)
PARTS = ("crone", "scsynth", "sclang", "matron")


def part_of(args):
    """Which part of Grey Area a ps command line is, or None (this server, ws-wrapper, ps...)."""
    first = os.path.basename(args.split(None, 1)[0])
    if first == "jackd" or first in PARTS:
        return first
    return "maiden" if "maiden server" in args else None


def find_jack_cpu_load():
    """jack_cpu_load, from the JACK the run script starts when it can be, else from PATH.

    Homebrew's jack ships no tools here, so this Mac's is the 2023 JACK 1.9.22 in /usr/local,
    which talks to the running server (both are protocol 9). The known places still come before
    PATH's answer, so a Homebrew tool would win if one ever appears.
    """
    for path in ("/opt/homebrew/bin/jack_cpu_load", "/usr/local/bin/jack_cpu_load"):
        if os.access(path, os.X_OK):
            return path
    return shutil.which("jack_cpu_load")


class Stats:
    """JACK's DSP load and the CPU each part of Grey Area takes, for the control bar's meter
    (/api/stats, grey-area/face/src/bar/meter.tsx).

    The DSP load is JACK's own measure of how full its audio thread is, and the one to watch:
    near 100 the sound glitches and drops. jack_cpu_load is a JACK client that prints it once a
    second, kept running for as long as this server rather than started per request (its first
    line comes a second in, and a page would ask every 2 s). JACK_NO_START_SERVER stops it from
    starting a JACK server of its own when there is none: libjack would otherwise leave a
    `jackd -ndefault` behind that holds the output device, and the next start would have no
    sound (grey-area/learnings.md). With JACK stopped it exits at once, is tried again every
    3 s, and dsp stays null.

    Each part's CPU is ps's pcpu: a decaying average of up to a minute on macOS, which a meter
    wants (it moves without flickering) and which is cheap enough to ask once a second. Another
    copy of Grey Area, or SuperCollider's own sclang, counts too, being worth seeing.
    """

    def __init__(self):
        self.lock = threading.Lock()
        self.dsp = None  # percent, or None while JACK isn't running
        self.procs = {}  # part -> percent
        self.child = None  # jack_cpu_load, while it runs
        self.over = threading.Event()
        threading.Thread(target=self.dsp_loop, daemon=True).start()
        threading.Thread(target=self.cpu_loop, daemon=True).start()

    def snapshot(self):
        with self.lock:
            dsp, procs = self.dsp, dict(self.procs)
        return {"dsp": None if dsp is None else round(dsp, 1), "procs": procs,
                "total": round(sum(procs.values()), 1) if procs else None}

    def close(self):
        """Stop jack_cpu_load, so a stopped server leaves nothing of its own running."""
        self.over.set()
        with self.lock:
            child, self.child = self.child, None
        if child is not None:
            child.terminate()
            try:
                child.wait(1)
            except subprocess.TimeoutExpired:
                child.kill()

    def dsp_loop(self):
        exe = find_jack_cpu_load()
        if exe is None:
            sys.stderr.write("face-server: no jack_cpu_load, so no DSP load in the meter\n")
            return
        env = dict(os.environ, JACK_NO_START_SERVER="1")
        while not self.over.is_set():
            # a pty rather than a pipe: jack_cpu_load prints with printf and only empties a pipe
            # when its buffer fills or it exits (and this keeps it running), while a terminal
            # gets each line as it is printed
            master, slave = pty.openpty()
            try:
                child = subprocess.Popen([exe], stdin=subprocess.DEVNULL, stdout=slave,
                                         stderr=subprocess.DEVNULL, env=env, close_fds=True)
            except OSError as e:
                sys.stderr.write(f"face-server: can't run {exe} ({e}), so no DSP load\n")
                os.close(master)
                os.close(slave)
                return
            os.close(slave)
            with self.lock:
                self.child = child
            self.read_dsp(child, master)
            self.over.wait(3)  # JACK is down, or was restarted: ask it again in a moment

    def read_dsp(self, child, fd):
        """jack_cpu_load's lines from the pty's master, until it ends (JACK stopped, or it can't
        talk to this server) or says nothing for 10 s (a JACK that is going), so that a fresh one
        is started."""
        buf, last = b"", time.monotonic()
        try:
            while not self.over.is_set():
                if time.monotonic() - last > 10:
                    return
                try:
                    ready = select.select([fd], [], [], 1.0)[0]
                except (OSError, ValueError):  # close() took the fd
                    return
                if not ready:
                    if child.poll() is not None:
                        return
                    continue
                try:
                    data = os.read(fd, 4096)
                except OSError:  # EIO: the child closed its side of the pty
                    return
                if not data:
                    return
                last = time.monotonic()
                buf += data
                while True:
                    ends = [i for i in (buf.find(b"\n"), buf.find(b"\r")) if i >= 0]
                    if not ends:
                        break
                    line, buf = buf[:min(ends)], buf[min(ends) + 1:]
                    m = DSP_RE.search(line.decode("utf-8", "replace"))
                    if m:
                        with self.lock:
                            self.dsp = float(m.group(1))
        finally:
            child.terminate()
            try:
                child.wait(1)
            except subprocess.TimeoutExpired:
                child.kill()
            try:
                os.close(fd)
            except OSError:
                pass
            with self.lock:
                self.child, self.dsp = None, None

    def cpu_loop(self):
        while not self.over.wait(1.0):
            try:
                out = subprocess.run(["ps", "-axo", "pcpu=,args="], stdin=subprocess.DEVNULL,
                                     capture_output=True, text=True, encoding="utf-8",
                                     errors="replace", timeout=5).stdout
            except (OSError, subprocess.SubprocessError):
                continue
            procs = {}
            for line in out.splitlines():
                m = PS_RE.match(line)
                if m is None:
                    continue
                part = part_of(m.group(2))
                if part is not None:
                    procs[part] = procs.get(part, 0.0) + float(m.group(1))
            with self.lock:
                self.procs = {k: round(v, 1) for k, v in procs.items()}


class Handler(SimpleHTTPRequestHandler):
    user_dir = ""
    status_file = ""
    port = 0
    virtual = None  # Virtuals
    lifecycle = None  # Lifecycle
    stats = None  # Stats
    hosts = LOCAL_HOSTS  # the Host (and Origin) names the API answers to
    lan = "off"  # whether the face is served to this network too (GA_FACE_HOST)
    lan_url = None  # the address to open on an iPad, when it is

    def end_headers(self):
        if not self.path.startswith("/api/"):
            # the page's own files change with each git pull: the browser asks every time and
            # gets a 304 when nothing changed, rather than keeping an old page for hours
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, fmt, *args):
        sys.stderr.write("face-server: " + (fmt % args) + "\n")

    def api_allowed(self, need_header=True):
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0].strip("[]").lower()
        origin = self.headers.get("Origin")
        # with the face on the network (the iPad/LAN setting) these hold this Mac's own names and
        # addresses as well; a Host it doesn't know is refused, whoever points it here
        ok_origins = {f"http://{h}:{self.port}" for h in self.hosts}
        if host not in self.hosts:
            return False
        if origin is not None and origin.lower() not in ok_origins:
            return False
        return not need_header or self.headers.get("X-Grey-Area") == "1"

    def reply(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        url = urlparse(self.path)
        if url.path in ("/api/grid/events", "/api/arc/events"):
            if not self.api_allowed(need_header=False):
                return self.reply(403, {"error": "not from the face page"})
            return self.virtual_events(url.path.split("/")[2])
        if url.path == "/api/run/events":
            if not self.api_allowed(need_header=False):
                return self.reply(403, {"error": "not from the face page"})
            return self.run_events()
        if url.path.startswith("/api/"):
            if not self.api_allowed():
                return self.reply(403, {"error": "not from the face page"})
            if url.path == "/api/info":
                restart = can_restart()
                mic = os.environ.get("GA_MIC", "off") if restart and os.environ.get("GA_AUDIO") == "mac" else None
                # with GA_JACK_DEVICE, JACK opens that one device for input and output, and
                # Sound settings' input is ignored: the bar names it instead
                jack_device = os.environ.get("GA_JACK_DEVICE") or None
                device = (os.environ.get("GA_JACK_DEVICE_NAME") or jack_device) if mic and jack_device else None
                return self.reply(200, {"audio": True, "open": sys.platform == "darwin",
                                        "grid": self.has_virtual(), "arc": self.has_virtual(),
                                        "restart": restart, "mic": mic, "device": device,
                                        "maiden": os.environ.get("GA_FACE_MAIDEN") or None,
                                        # a setting to save and restart with: only worth
                                        # offering when the run script started this server
                                        "lan": self.lan if restart else None,
                                        "lanurl": self.lan_url})
            if url.path == "/api/status":
                return self.reply(200, self.audio_status())
            if url.path == "/api/stats":
                return self.reply(200, self.stats.snapshot() if self.stats else {})
            return self.reply(404, {"error": "no such call"})
        return super().do_GET()

    def do_POST(self):
        url = urlparse(self.path)
        if not self.api_allowed():
            return self.reply(403, {"error": "not from the face page"})
        q = parse_qs(url.query)
        if url.path == "/api/audio":
            return self.save_audio(q.get("name", [""])[0])
        if url.path == "/api/open":
            return self.open_folder(q.get("what", [""])[0])
        if url.path == "/api/quit":
            if not can_restart():
                return self.reply(503, {"error": "not started by run-norns-mac.sh"})
            return self.run_detached("stop", "quit")
        if url.path in ("/api/restart", "/api/mic", "/api/lan"):
            if not can_restart():
                return self.reply(503, {"error": "not started by run-norns-mac.sh"})
            # the input and the iPad/LAN setting are files in <work dir>/settings the run script
            # reads at start, so a change saves the file and restarts without the run's own
            # variables for it: GA_MIC, and GA_FACE_HOST with GA_FACE_URL, which puts matron's
            # link on the network too (the page talks to matron directly)
            name, drop = {"mic": ("mic", ("GA_MIC",)),
                          "lan": ("lan", ("GA_FACE_HOST", "GA_FACE_URL"))}.get(
                              url.path.rsplit("/", 1)[1], (None, ()))
            if name is not None:
                on = q.get("on", [""])[0]
                if on not in ("0", "1"):
                    return self.reply(400, {"error": "on is 0 or 1"})
                folder = os.path.join(os.environ["GA_WE"], "settings")
                os.makedirs(folder, exist_ok=True)
                with open(os.path.join(folder, name), "w") as f:
                    f.write("on\n" if on == "1" else "off\n")
                return self.restart_grey_area(drop=drop)
            return self.restart_grey_area()
        if url.path in ("/api/grid", "/api/grid/key", "/api/arc", "/api/arc/enc", "/api/arc/key"):
            if not self.has_virtual():
                return self.reply(503, {"error": f"no virtual grid or arc (port {VIRTUAL_PORT} is taken)"})
            kind, what = (url.path.split("/")[2:] + [""])[:2]
            v = self.virtual.get(kind)
            try:
                if not what:
                    size = int(q.get("size", ["0"])[0])
                    if size and size not in v.sizes():
                        raise ValueError
                    v.set_size(size)
                    return self.reply(200, {"size": size})
                names = {"key": ("x", "y", "z")} if kind == "grid" else {"enc": ("n", "d"), "key": ("n", "z")}
                nums = [int(q.get(k, [""])[0]) for k in names[what]]
            except ValueError:
                return self.reply(400, {"error": "bad numbers"})
            if kind == "grid":
                ok = v.key(*nums)
            elif what == "enc":
                ok = abs(nums[1]) <= 4096 and v.enc(*nums)
            else:
                ok = v.enc_key(*nums)
            if not ok:
                return self.reply(409, {"error": f"no such {'key' if kind == 'grid' else 'encoder'} on the virtual {kind}"})
            return self.reply(200, {})
        return self.reply(404, {"error": "no such call"})

    def restart_grey_area(self, drop=()):
        # A plain restart keeps this run's GA_MIC and network settings (GA_FACE_HOST, and
        # GA_FACE_URL for matron's link); after a setting change the ones just saved go from the
        # environment, so the file applies
        env = {k: v for k, v in os.environ.items() if k not in drop}
        return self.run_detached("restart", "restarting", env)

    def run_detached(self, cmd, answer, env=None):
        # detached (a new session, none of our files), as grey-area/mac/bin/sudo does for the
        # menu's RESTART and SLEEP: the restart or stop stops this server, and must outlive it
        run, we = os.environ["GA_RUN"], os.environ["GA_WE"]
        with open(os.path.join(we, "logs", "lifecycle.log"), "a") as log:
            log.write(f"grey-area: {cmd} from the face's control bar ({self.path})\n")
            log.flush()
            subprocess.Popen([run, we, cmd], stdin=subprocess.DEVNULL, stdout=log, stderr=log,
                             close_fds=True, start_new_session=True, env=env or dict(os.environ))
        return self.reply(202, {answer: True})

    def has_virtual(self):
        return bool(self.virtual and self.virtual.available)

    def virtual_events(self, kind):
        if not self.has_virtual():
            return self.reply(503, {"error": "no virtual grid or arc"})
        v = self.virtual.get(kind)
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        q = v.watch()
        # the same queue hears why this server is going (Lifecycle), so the page needs no
        # stream of its own for that
        w = self.lifecycle.watch(q)
        try:
            while True:
                try:
                    msg = q.get(timeout=15)
                    # several updates queued while a slow page caught up: only the newest
                    # matters, but the goodbye is never skipped
                    while not isinstance(msg, tuple) and not q.empty():
                        msg = q.get_nowait()
                except queue.Empty:
                    self.wfile.write(b": still here\n\n")
                    self.wfile.flush()
                    continue
                if isinstance(msg, tuple):
                    self.wfile.write(f"event: run\ndata: {msg[1]}\n\n".encode())
                    self.wfile.flush()
                    return
                self.wfile.write(f"data: {msg}\n\n".encode())
                self.wfile.flush()
        except OSError:
            pass  # the page went away
        finally:
            v.unwatch(q)
            self.lifecycle.unwatch(w)

    def run_events(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        w = self.lifecycle.watch()
        q, sent = w
        try:
            # the page's EventSource tries again a second after the server goes (its default
            # is about 3 s), so a page left open finds the next start soon
            self.wfile.write(b"retry: 1000\n\n")
            self.wfile.flush()
            while True:
                try:
                    msg = q.get(timeout=15)
                except queue.Empty:
                    self.wfile.write(b": still here\n\n")
                    self.wfile.flush()
                    continue
                self.wfile.write(f"event: run\ndata: {msg[1]}\n\n".encode())
                self.wfile.flush()
                return
        except OSError:
            pass  # the page went away
        finally:
            self.lifecycle.unwatch(w)

    def audio_status(self):
        """What jack-watch.sh last wrote, or "on" when it has written nothing."""
        try:
            with open(self.status_file) as f:
                status = json.load(f)
            if isinstance(status, dict) and status.get("audio") == "stopped":
                return {"audio": "stopped", "at": str(status.get("at", ""))}
        except (OSError, ValueError):
            pass
        return {"audio": "on"}

    def save_audio(self, raw_name):
        name = safe_name(raw_name)
        if not name:
            return self.reply(400, {"error": f"not a sound file: {raw_name}"})
        try:
            length = int(self.headers.get("Content-Length") or "-1")
        except ValueError:
            length = -1
        if length <= 0 or length > MAX_BYTES:
            return self.reply(400, {"error": "empty or too big"})
        folder = os.path.join(self.user_dir, "audio")
        os.makedirs(folder, exist_ok=True)
        path = free_path(folder, name)
        part = path + ".part"
        try:
            with open(part, "wb") as f:
                left = length
                while left > 0:
                    chunk = self.rfile.read(min(left, 1 << 20))
                    if not chunk:
                        raise OSError("upload cut short")
                    f.write(chunk)
                    left -= len(chunk)
            os.replace(part, path)
        except OSError as e:
            try:
                os.remove(part)
            except OSError:
                pass
            return self.reply(500, {"error": str(e)})
        rate, ch = wav_rate(path)
        self.log_message("saved %s (%d bytes)", path, length)
        return self.reply(200, {"saved": os.path.relpath(path, self.user_dir), "rate": rate, "channels": ch})

    def open_folder(self, what):
        sub = {"folder": "", "audio": "audio", "tape": os.path.join("audio", "tape")}.get(what)
        if sub is None:
            return self.reply(400, {"error": f"unknown folder: {what}"})
        if sys.platform != "darwin":
            return self.reply(501, {"error": "opening folders works on macOS only"})
        path = os.path.join(self.user_dir, sub)
        os.makedirs(path, exist_ok=True)
        subprocess.Popen(["open", path], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                         stderr=subprocess.DEVNULL, close_fds=True)
        return self.reply(200, {"opened": path})


def can_restart():
    """whether run-norns-mac.sh started this server, so it can restart Grey Area"""
    return bool(os.environ.get("GA_RUN") and os.environ.get("GA_WE"))


def main():
    if len(sys.argv) not in (4, 5):
        sys.exit("usage: face-server.py <port> <face folder> <user folder> [audio status file]")
    port, face_dir, user_dir = int(sys.argv[1]), sys.argv[2], sys.argv[3]
    Handler.user_dir = user_dir
    Handler.status_file = sys.argv[4] if len(sys.argv) == 5 else ""
    Handler.port = port
    Handler.virtual = Virtuals()
    Handler.lifecycle = Lifecycle()
    Handler.stats = Stats()
    atexit.register(Handler.stats.close)

    # GA_FACE_HOST=0.0.0.0 (what run-norns-mac.sh sets when <work dir>/settings/lan is on, the
    # bar's iPad/LAN setting) serves the face to this network too, so an iPad or another Mac can
    # open it; the API then also answers to this Mac's own names and addresses
    bind = (os.environ.get("GA_FACE_HOST") or "127.0.0.1").strip()
    if bind in LAN_BINDS:
        names, address = own_hosts()
        Handler.hosts = LOCAL_HOSTS | names
        url_host = address or socket.gethostname() or "127.0.0.1"
        if "." not in url_host:
            url_host += ".local"
        Handler.lan = "on"
        Handler.lan_url = f"http://{url_host}:{port}"
        sys.stderr.write(f"face-server: on this network too, at {Handler.lan_url}\n")

    # run-norns-mac.sh's stop() ends this server with a SIGTERM, at the same moment as matron.
    # The page then can't tell a stop from a restart on its own (both just drop the link), so
    # first tell it which, then go
    def on_term(signum, frame):
        Handler.stats.close()  # jack_cpu_load would otherwise outlive the server
        Handler.lifecycle.bye(stop_reason())
        sys.exit(0)

    signal.signal(signal.SIGTERM, on_term)

    def handler(*a, **kw):
        return Handler(*a, directory=face_dir, **kw)

    ThreadingHTTPServer((bind, port), handler).serve_forever()


if __name__ == "__main__":
    main()
