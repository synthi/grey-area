// meter.tsx - how hard the Mac is working, in the control bar: JACK's DSP load, and what each
// part of Grey Area takes of a CPU in its tooltip (grey-area/mac/face-server.py, /api/stats,
// polled every 2 s as the sound banner is). The DSP load is the number to watch: it is how full
// JACK's audio thread is, and near 100 the sound glitches. With JACK stopped there is no DSP
// load, and the meter shows the CPU the parts left running take; served by any other static
// server, /api/stats doesn't answer and the meter isn't there at all.
import { useEffect, useState } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { getStats, type Stats } from "./api";

const POLL_MS = 2000;

/** percent, in a few characters: 0.4, 2.3, 12 */
function pct(n: number): string {
  return n < 10 ? n.toFixed(1) : String(Math.round(n));
}

/** the bar's own colours for a load (the page keeps colour for the link dot and the LEDs) */
function tone(load: number): string {
  if (load >= 80) return "bg-destructive";
  if (load >= 50) return "bg-amber-500";
  return "bg-green-500";
}

export function Meter() {
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    let live = true;
    let timer = 0;
    const tick = async () => {
      const now = await getStats();
      if (!live) return;
      setStats(now);
      timer = window.setTimeout(tick, POLL_MS);
    };
    tick();
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, []);

  // JACK's DSP load while the sound runs, else the CPU of what is left running
  if (!stats) return null;
  const load = stats.dsp ?? stats.total;
  if (load === null) return null;
  if (stats.dsp === null && !load) return null; // nothing running: no meter to show
  const parts = Object.entries(stats.procs).sort((a, b) => b[1] - a[1]);
  const name = stats.dsp === null ? "CPU" : "DSP";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div
          role="meter"
          aria-label={`${name} load, percent`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(Math.min(100, load))}
          className="flex h-7 cursor-default items-center gap-1.5 rounded-md px-1 text-xs tabular-nums text-muted-foreground"
        >
          <span className="relative h-1.5 w-8 overflow-hidden rounded-full bg-muted">
            <span
              className={cn("absolute inset-y-0 left-0 rounded-full", tone(load))}
              style={{ width: `${Math.min(100, Math.max(2, load))}%` }}
            />
          </span>
          <span aria-hidden="true">{Math.round(load)}%</span>
        </div>
      </TooltipTrigger>
      <TooltipContent side="bottom">
        <p>
          {stats.dsp === null ? "JACK isn't running" : `DSP ${pct(stats.dsp)}%, JACK's audio thread`}
        </p>
        {parts.length > 0 && (
          <p className="text-xs opacity-80">
            {parts.map(([part, v]) => `${part} ${pct(v)}%`).join(" · ")}
          </p>
        )}
        {stats.dsp !== null && stats.dsp >= 80 && <p className="text-xs">Close to dropouts</p>}
      </TooltipContent>
    </Tooltip>
  );
}
