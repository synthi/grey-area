// control-bar.tsx - the floating control bar: the things you reach for most, as icon buttons
// with tooltips and dropdown menus, plus a button that opens the full panel (a placeholder
// until the panel is built). Built from shadcn/ui parts only; how it looks comes from the
// shadcn theme in ui.css.
//
// It shows only what works where the page is served: with run-norns-mac.sh's face server,
// everything; with any other static server (or later the web version), the screenshot and
// the panel.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AudioLinesIcon,
  AudioLinesOffIcon,
  CameraIcon,
  CircleDashedIcon,
  EllipsisIcon,
  FolderOpenIcon,
  GripVerticalIcon,
  Grid3X3Icon,
  KeyboardIcon,
  LoaderCircleIcon,
  MonitorIcon,
  PaletteIcon,
  PowerIcon,
  SlidersVerticalIcon,
  SquareCodeIcon,
  SquareIcon,
  TabletSmartphoneIcon,
  WifiOffIcon,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Toggle } from "@/components/ui/toggle";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
// the face's own parts: rebuilding it at another size (the norns menu), and the Fates' knob
import { SKINS, onFaceSize, onSkin, setFaceSize, setFates, setSkin, onFates, type FaceSize, type SkinInfo } from "@/face";
import { onGrid, setGridSize, type GridState } from "@/grid";
import { onArc, setArcFine, setArcPush, setArcSize, type ArcState } from "@/arc";
import { onSixteen, setSixteenOn } from "@/sixteen";
import { devicesState, onDevices, setSixteenWhere } from "@/devices";
import { FINE_DEFAULT, FINE_PRESETS, isFine, type Fine } from "@/wheel-accel";
import { forPageUI } from "@/keys";
import { onLine } from "@/live-text";
import { THEMES, chooseTheme, currentTheme } from "@/themes";
import { getInfo, NO_SERVER, post, type Info } from "./api";
import { ControlsHelp } from "./controls-help";
import { Meter } from "./meter";
import { saveScreenshot } from "./screenshot";
import { MAX_MS, startRecording, videoType, type RecordFormat, type Recording } from "./record";
import type { FrameKind } from "./frame";
import { usePosition } from "./use-position";

/** an icon button with a tooltip; `asChild` lets a dropdown trigger or a link wrap it */
function BarButton({ label, children, ...props }: React.ComponentProps<typeof Button> & { label: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={label} {...props}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}

/** an icon button that opens a dropdown menu, with a tooltip of its own */
function BarMenu({
  label,
  icon,
  disabled,
  children,
}: {
  label: string;
  icon: React.ReactNode;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  // the tooltip stays shut while the menu is open, and just after it closes (Radix would
  // otherwise show it over the menu, and again when focus returns to the button)
  const [menu, setMenu] = useState(false);
  const [tip, setTip] = useState(false);
  const closedAt = useRef(0);
  return (
    <DropdownMenu
      open={menu}
      onOpenChange={(open) => {
        setMenu(open);
        setTip(false);
        if (!open) closedAt.current = performance.now();
      }}
    >
      <Tooltip
        open={tip && !menu}
        onOpenChange={(open) => setTip(open && performance.now() - closedAt.current > 300)}
      >
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={label} disabled={disabled}>
              {icon}
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">{label}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-56">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** 0:07 */
const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

const FRAME_STORE = "ga-capture-frame";

/** Theme: the page's colours. Picking one reloads the page in it, and this browser remembers
 * the choice (themes.ts). */
function ThemeControl() {
  const groups = [
    { label: "Grey Area", themes: THEMES.filter((t) => t.group === "grey-area") },
    { label: "Tonalist", themes: THEMES.filter((t) => t.group === "tonalist") },
  ];
  return (
    <BarMenu label="Theme" icon={<PaletteIcon />}>
      {groups.map((g, i) => (
        <DropdownMenuRadioGroup key={g.label} value={currentTheme()} onValueChange={chooseTheme}>
          {i > 0 && <DropdownMenuSeparator />}
          <DropdownMenuLabel>{g.label}</DropdownMenuLabel>
          {g.themes.map((t) => (
            <DropdownMenuRadioItem key={t.name} value={t.name}>
              {t.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      ))}
    </BarMenu>
  );
}

/** Capture: a screenshot or a recording, of the screen or the whole norns (remembered in this
 * browser). While recording, the button stops it and shows the time so far; it stops by itself
 * at MAX_MS, then saves (a GIF takes a moment to make: Saving). */
function CaptureControl() {
  const [rec, setRec] = useState<Recording | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [saving, setSaving] = useState(false);
  const stopRef = useRef<HTMLButtonElement>(null);
  const video = useState(videoType)[0];
  const [kind, setKind] = useState<FrameKind>(() => {
    try {
      return localStorage.getItem(FRAME_STORE) === "device" ? "device" : "screen";
    } catch {
      return "screen"; // private window
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(FRAME_STORE, kind);
    } catch {
      /* private window */
    }
  }, [kind]);

  const stop = async (r: Recording) => {
    setRec(null);
    setSaving(true);
    try {
      await r.stop();
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (!rec) return;
    const tick = setInterval(() => {
      const t = performance.now() - rec.started;
      setElapsed(t);
      if (t >= MAX_MS) {
        clearInterval(tick);
        stop(rec);
      }
    }, 250);
    return () => clearInterval(tick);
  }, [rec]);

  const start = async (format: RecordFormat) => {
    const r = await startRecording(format, kind);
    if (!r) return;
    setElapsed(0);
    setRec(r);
    // the menu's button is gone: keep focus on the bar, on the button that stops it
    requestAnimationFrame(() => stopRef.current?.focus());
  };

  if (saving)
    return (
      <BarButton label="Saving" disabled>
        <LoaderCircleIcon className="motion-safe:animate-spin" />
      </BarButton>
    );
  if (rec)
    return (
      <BarButton ref={stopRef} label="Stop recording" size="sm" onClick={() => stop(rec)}>
        <SquareIcon className="fill-current motion-safe:animate-pulse" />
        <span className="tabular-nums">{clock(elapsed)}</span>
      </BarButton>
    );
  return (
    <BarMenu label="Capture" icon={<CameraIcon />}>
      <DropdownMenuItem onSelect={() => saveScreenshot(kind)}>Screenshot</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => start("gif")}>Record GIF</DropdownMenuItem>
      {video && <DropdownMenuItem onSelect={() => start("video")}>Record {video.label}</DropdownMenuItem>}
      <DropdownMenuSeparator />
      <DropdownMenuLabel>Frame</DropdownMenuLabel>
      <DropdownMenuRadioGroup
        aria-describedby="capture-note"
        value={kind}
        onValueChange={(v) => setKind(v === "device" ? "device" : "screen")}
      >
        <DropdownMenuRadioItem value="screen">Screen</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="device">Whole norns</DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      <p id="capture-note" className="px-1.5 py-1 text-xs text-muted-foreground">
        Recordings stop at {MAX_MS / 1000} s
      </p>
    </BarMenu>
  );
}

const GRID_SIZES = ["0", "64", "128", "256"];
const ARC_SIZES = ["0", "2", "4"];
const PUSH = [
  { value: "each", label: "Each ring (2011)" },
  { value: "one", label: "One key (2025)" },
  { value: "none", label: "None (2012-19)" },
];

/** a restart waiting for a yes: what the dialog says, and the face server call it makes.
 * `quit` adds a Quit button beside it, which stops Grey Area instead. */
interface Confirm {
  title: string;
  description: string;
  action: string;
  path: string;
  quit?: boolean;
}

const HELP_STORE = "ga-controls-help";

/** whether the controls help shows: on until it is turned off, then remembered in this browser */
function useHelp() {
  const [help, setHelp] = useState(() => {
    try {
      return localStorage.getItem(HELP_STORE) !== "off";
    } catch {
      return true; // private window
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(HELP_STORE, help ? "on" : "off");
    } catch {
      /* private window */
    }
  }, [help]);
  // ? (shift and /) shows and hides it too; no norns key uses it
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (forPageUI(e)) return; // typed into a menu, the panel or a field
      if (e.key === "?" && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) setHelp((h) => !h);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return [help, setHelp] as const;
}

export function ControlBar() {
  const [info, setInfo] = useState<Info>(NO_SERVER);
  const [grid, setGrid] = useState<GridState>({ size: 0 });
  const [arc, setArc] = useState<ArcState>({ size: 0 });
  const [faceSize, setFaceSizeState] = useState<FaceSize>("full");
  const [skin, setSkinState] = useState<SkinInfo>({ name: "black", shields: true, fates: true });
  const [fates, setFatesState] = useState(false);
  const [sixteen, setSixteen] = useState(false);
  const [sixteenAt, setSixteenAt] = useState<"above" | "below">("below");
  const [push, setPush] = useState("each");
  const [fine, setFine] = useState<Fine>(FINE_DEFAULT);
  const [restarting, setRestarting] = useState(false);
  // a restart is easy to click by mistake, so each one asks first
  // (kept after closing, so the dialog's text doesn't empty while it fades out)
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [confirming, setConfirming] = useState(false);
  const ask = (c: Confirm) => {
    setConfirm(c);
    setConfirming(true);
  };
  const [panel, setPanel] = useState(false);
  const { ref, pos, grip } = usePosition();
  const [help, setHelp] = useHelp();
  const helpRoots = ["controls-help", "controls-help-below"].map((id) => document.getElementById(id));
  // maiden listens on this Mac only (grey-area/mac/listen-local.py), so a page opened on an
  // iPad would find no maiden at its own 127.0.0.1
  const onThisMac = ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname);

  // stopped (the link line says so, face.ts), or quitting: restarting and the input need a
  // running Grey Area, so they wait. When it starts again (from the terminal), show the new
  // run's settings, once its face server answers: it starts a moment after matron
  const [stopped, setStopped] = useState(false);
  useEffect(() => {
    let was = "";
    let live = true;
    const off = onLine("link", async ({ state }) => {
      setStopped(state === "off");
      const back = was === "off" && state === "ok";
      was = state;
      if (!back) return;
      for (let i = 0; i < 20 && live && was === "ok"; i++) {
        const now = await getInfo();
        if (now.audio) {
          setInfo(now);
          return;
        }
        await new Promise((r) => setTimeout(r, 500));
      }
    });
    return () => {
      live = false;
      off();
    };
  }, []);

  useEffect(() => {
    getInfo().then(setInfo);
    const offFaceSize = onFaceSize(setFaceSizeState);
    const offSkin = onSkin(setSkinState);
    const offFates = onFates(setFatesState);
    const offSixteen = onSixteen(setSixteen);
    // where the 16n sits: above the grid, or below it (the default)
    const where = (o: string[]) => {
      const s = o.indexOf("sixteen");
      const g = o.indexOf("grid");
      if (s >= 0 && g >= 0) setSixteenAt(s < g ? "above" : "below");
    };
    where(devicesState().order);
    const offDevices = onDevices((s) => where(s.order));
    const offGrid = onGrid(setGrid);
    const offArc = onArc((s, p, f) => {
      setArc(s);
      setPush(p);
      setFine(f);
    });
    return () => {
      offFaceSize();
      offSkin();
      offFates();
      offSixteen();
      offDevices();
      offGrid();
      offArc();
    };
  }, []);

  // after a restart, wait for the face server to go and come back (or 60 s), then show the
  // new run's settings (its input, say) and let the buttons work again
  const restart = async (path: string) => {
    if (restarting || !(await post(path))) return;
    setRestarting(true);
    let gone = false;
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const now = await getInfo();
      if (!now.audio) gone = true;
      else if (gone) {
        setInfo(now);
        break;
      }
    }
    setRestarting(false);
  };

  return (
    <TooltipProvider>
      <div
        ref={ref}
        role="toolbar"
        aria-label="Grey Area"
        className={cn(
          "flex items-center gap-1 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md",
          // it sits in the strip above the face until it is dragged, and then floats where it was
          // left (use-position.ts)
          pos && "fixed z-50",
        )}
        style={pos ? { left: pos.x, top: pos.y } : undefined}
      >
        <Tooltip>
          <TooltipTrigger asChild>
            {/* hidden from screen readers: moving the bar is a mouse convenience, not a function */}
            <div
              {...grip}
              aria-hidden="true"
              className="flex h-7 cursor-grab touch-none items-center text-muted-foreground active:cursor-grabbing"
            >
              <GripVerticalIcon />
            </div>
          </TooltipTrigger>
          <TooltipContent side="bottom">Drag to move</TooltipContent>
        </Tooltip>

        {info.restart && (
          <BarButton
            label={restarting ? "Restarting…" : "Restart or quit"}
            disabled={restarting || stopped}
            onClick={() =>
              ask({
                title: "Restart or quit?",
                description: "norns saves first.",
                action: "Restart",
                path: "/api/restart",
                quit: true,
              })
            }
          >
            <PowerIcon />
          </BarButton>
        )}

        {/* the face itself: which norns it is (a skin), and a skin can offer the shields face
            beside its full one (the black skin does). Both are remembered by this browser on
            its own, so an iPad can go shields while this Mac stays full */}
        <BarMenu label="norns" icon={<MonitorIcon />}>
          <DropdownMenuLabel>Skin</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={skin.name} onValueChange={setSkin}>
            {SKINS.map((s) => (
              <DropdownMenuRadioItem key={s.id} value={s.id}>
                {s.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>Face</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={skin.shields ? faceSize : "full"}
            onValueChange={(v) => (v === "shields" || v === "full") && setFaceSize(v)}
          >
            <DropdownMenuRadioItem value="full" disabled={!skin.shields}>
              Full size
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="shields" disabled={!skin.shields}>
              Shields
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          {!skin.shields && (
            <p className="px-1.5 py-1 text-xs text-muted-foreground">This skin has one face</p>
          )}
          <DropdownMenuSeparator />
          {/* norns has three knobs; the Fates has four, and scripts written for it turn enc(4).
              Off by default: nothing on a Mac has a knob there, so the knob is the page's own */}
          <DropdownMenuLabel>Encoder 4</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            aria-describedby="fates-note"
            value={fates ? "on" : "off"}
            onValueChange={(v) => setFates(v === "on")}
          >
            <DropdownMenuRadioItem value="off">Off</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="on" disabled={!skin.fates}>
              Fates (four knobs)
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <p id="fates-note" className="px-1.5 py-1 text-xs text-muted-foreground">
            {skin.fates ? "For scripts that turn enc(4)" : "This face has no knob 4"}
          </p>
        </BarMenu>
        {/* a 16n faderbank to scripts (CC 32-47 on channel 1, named "16n"), drawn over the
            face's link to matron, so it works on an iPad too (sixteen.ts). On or off, and
            where it sits relative to the grid (below it by default) */}
        <BarMenu label="16n faderbank" icon={<SlidersVerticalIcon />}>
          <DropdownMenuLabel>16n faderbank</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={sixteen ? "on" : "off"} onValueChange={(v) => setSixteenOn(v === "on")}>
            <DropdownMenuRadioItem value="off">Off</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="on">On</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>Place</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={sixteenAt}
            onValueChange={(v) => (v === "above" || v === "below") && setSixteenWhere(v)}
          >
            <DropdownMenuRadioItem value="above">Above the grid</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="below">Below the grid</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </BarMenu>

        {(info.grid || info.arc) && <Separator orientation="vertical" />}
        {info.grid && (
          <BarMenu label="Virtual grid" icon={<Grid3X3Icon />}>
            <DropdownMenuLabel>Virtual grid</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={String(grid.size)} onValueChange={(v) => setGridSize(Number(v))}>
              {GRID_SIZES.map((s) => (
                <DropdownMenuRadioItem key={s} value={s}>
                  {s === "0" ? "Off" : s}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </BarMenu>
        )}
        {info.arc && (
          <BarMenu label="Virtual arc" icon={<CircleDashedIcon />}>
            <DropdownMenuLabel>Virtual arc</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={String(arc.size)} onValueChange={(v) => setArcSize(Number(v))}>
              {ARC_SIZES.map((s) => (
                <DropdownMenuRadioItem key={s} value={s}>
                  {s === "0" ? "Off" : s}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Push</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={push} onValueChange={setArcPush}>
              {PUSH.map((p) => (
                <DropdownMenuRadioItem key={p.value} value={p.value}>
                  {p.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            {/* how much less a slow scroll turns a ring; fast scrolling is the same in all */}
            <DropdownMenuLabel>Fine control</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={fine} onValueChange={(v) => isFine(v) && setArcFine(v)}>
              {FINE_PRESETS.map((p) => (
                <DropdownMenuRadioItem key={p.value} value={p.value}>
                  {p.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </BarMenu>
        )}

        {(info.mic || info.lan || info.open || (info.maiden && onThisMac)) && <Separator orientation="vertical" />}
        {/* norns' inputs: whatever macOS has as its sound input (the built-in mic, an audio
            interface, a loopback driver), opened only at start, so a change restarts. The
            setting and the API keep their old name, mic (GA_MIC, /api/mic, settings/mic) */}
        {info.mic && (
          <BarMenu
            label={restarting ? "Restarting…" : `Input ${info.mic}`}
            icon={info.mic === "on" ? <AudioLinesIcon /> : <AudioLinesOffIcon />}
            disabled={restarting || stopped}
          >
            <DropdownMenuLabel>Input</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              aria-describedby="input-device-note"
              value={info.mic}
              onValueChange={(v) =>
                v !== info.mic &&
                ask({
                  title: `Turn input ${v}?`,
                  description: "Grey Area will restart.",
                  action: "Restart",
                  path: `/api/mic?on=${v === "on" ? 1 : 0}`,
                })
              }
            >
              <DropdownMenuRadioItem value="off">Off</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="on">On</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            {/* not a menu item, so the radio group points at it for screen readers */}
            <p id="input-device-note" className="px-1.5 py-1 text-xs text-muted-foreground">
              {info.device ? `Uses ${info.device}` : "Pick the device in Sound settings"}
            </p>
          </BarMenu>
        )}
        {/* the face on this network too, for an iPad or another Mac: off until asked for, since
            anything on the network can then press the grid and arc, drop sound files and
            restart or stop Grey Area (face-server.py, /api/lan, settings/lan) */}
        {info.lan && (
          <BarMenu
            label={`iPad / LAN ${info.lan}`}
            icon={info.lan === "on" ? <TabletSmartphoneIcon /> : <WifiOffIcon />}
            disabled={restarting || stopped}
          >
            <DropdownMenuLabel>iPad / LAN</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              aria-describedby="lan-note"
              value={info.lan}
              onValueChange={(v) =>
                v !== info.lan &&
                ask({
                  title: v === "on" ? "Serve the face to this network?" : "Serve it on this Mac only?",
                  description:
                    v === "on"
                      ? "Grey Area will restart. Anything on this network can then use it."
                      : "Grey Area will restart.",
                  action: "Restart",
                  path: `/api/lan?on=${v === "on" ? 1 : 0}`,
                })
              }
            >
              <DropdownMenuRadioItem value="off">Off</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="on">On</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            {/* not a menu item, so the radio group points at it for screen readers */}
            <p id="lan-note" className="px-1.5 py-1 text-xs text-muted-foreground">
              {info.lanurl ? `Open ${info.lanurl} on the iPad` : "An iPad or another Mac can open this page"}
            </p>
          </BarMenu>
        )}
        {info.open && (
          <BarMenu label="Open in Finder" icon={<FolderOpenIcon />}>
            <DropdownMenuItem onSelect={() => post("/api/open?what=folder")}>Grey Area</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => post("/api/open?what=audio")}>Audio</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => post("/api/open?what=tape")}>Tapes</DropdownMenuItem>
          </BarMenu>
        )}
        {info.maiden && onThisMac && (
          <BarButton label="maiden" asChild>
            <a href={info.maiden} target="_blank" rel="noreferrer">
              <SquareCodeIcon />
            </a>
          </BarButton>
        )}

        <Separator orientation="vertical" />
        {/* how hard the Mac is working: JACK's DSP load, and each part's CPU in its tooltip */}
        <Meter />
        {/* the theme and the screenshot and recording are used less than the rest, so they sit
            at the end, before the shortcuts toggle and the panel (Matt, 2026-11-28) */}
        <ThemeControl />
        <CaptureControl />
        <Tooltip>
          <TooltipTrigger asChild>
            <Toggle size="sm" aria-label="Shortcuts" aria-keyshortcuts="?" pressed={help} onPressedChange={setHelp}>
              <KeyboardIcon />
            </Toggle>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            {help ? "Hide" : "Show"} shortcuts <Kbd>?</Kbd>
          </TooltipContent>
        </Tooltip>
        <BarButton label="More" onClick={() => setPanel(true)}>
          <EllipsisIcon />
        </BarButton>
      </div>

      {helpRoots.map(
        (root) =>
          root &&
          createPortal(
            <ControlsHelp
              show={help}
              grid={grid.size > 0}
              arc={arc.size > 0}
              sixteen={sixteen}
              fates={fates}
              push={push}
              below={root.id === "controls-help-below"}
            />,
            root,
            root.id,
          ),
      )}

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.title}</AlertDialogTitle>
            <AlertDialogDescription>{confirm?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            {/* the page then says Stopped (face.ts); grey-area/run starts it again */}
            {confirm?.quit && (
              <AlertDialogAction
                variant="outline"
                // norns saves first, which takes a few seconds: nothing else to click meanwhile
                onClick={async () => (await post("/api/quit")) && setStopped(true)}
              >
                Quit
              </AlertDialogAction>
            )}
            <AlertDialogAction onClick={() => confirm && restart(confirm.path)}>{confirm?.action}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Sheet open={panel} onOpenChange={setPanel}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>Grey Area</SheetTitle>
            <SheetDescription>Coming soon.</SheetDescription>
          </SheetHeader>
        </SheetContent>
      </Sheet>
    </TooltipProvider>
  );
}
