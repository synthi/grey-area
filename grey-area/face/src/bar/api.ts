// api.ts - the face server's calls the control bar uses (grey-area/mac/face-server.py).
// With any other static server (or later the web version) /api/info doesn't answer, and the
// bar shows only what works without it.

const HEADERS = { "X-Grey-Area": "1" };

export interface Info {
  /** the face server is there at all (dropping sound files; a restart waits for it to go and come back) */
  audio: boolean;
  /** folders can be opened in Finder (macOS) */
  open: boolean;
  grid: boolean;
  arc: boolean;
  /** Grey Area can be restarted from the page (started by run-norns-mac.sh) */
  restart: boolean;
  /** this run's input (macOS's sound input) on or off, or null when there is no Mac audio to change */
  mic: "on" | "off" | null;
  /** the device GA_JACK_DEVICE names, used for input and output instead of Sound settings' input, or null */
  device: string | null;
  /** maiden's URL, or null when it isn't built */
  maiden: string | null;
  /** the face served to this network too (for an iPad), or null when it can't be changed here */
  lan: "on" | "off" | null;
  /** the address to open on an iPad or another Mac, or null when the face is this Mac only */
  lanurl: string | null;
}

export const NO_SERVER: Info = {
  audio: false,
  open: false,
  grid: false,
  arc: false,
  restart: false,
  mic: null,
  device: null,
  maiden: null,
  lan: null,
  lanurl: null,
};

export async function getInfo(): Promise<Info> {
  try {
    const r = await fetch("/api/info", { headers: HEADERS, cache: "no-store" });
    if (!r.ok) return NO_SERVER;
    return { ...NO_SERVER, ...(await r.json()) };
  } catch {
    return NO_SERVER;
  }
}

/** how hard the Mac is working, for the bar's meter (grey-area/mac/face-server.py, /api/stats) */
export interface Stats {
  /** JACK's DSP load: how full the audio thread is, percent, or null while JACK isn't running */
  dsp: number | null;
  /** what each part of Grey Area takes of a CPU, percent */
  procs: Record<string, number>;
  /** the parts' total, percent, or null before the first sample */
  total: number | null;
}

/** the stats, or null when the face server isn't there (any other static server) */
export async function getStats(): Promise<Stats | null> {
  try {
    const r = await fetch("/api/stats", { headers: HEADERS, cache: "no-store" });
    if (!r.ok) return null;
    const s = (await r.json()) as Partial<Stats>;
    if (typeof s.dsp !== "number" && s.dsp !== null) return null; // not this server's answer
    return { dsp: s.dsp ?? null, procs: s.procs ?? {}, total: s.total ?? null };
  } catch {
    return null;
  }
}

/** a POST to the face server; resolves false when it didn't work */
export async function post(path: string): Promise<boolean> {
  try {
    const r = await fetch(path, { method: "POST", headers: HEADERS });
    return r.ok;
  } catch {
    return false;
  }
}
