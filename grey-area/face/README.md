# The face window

The norns face in a browser window: the screen shows what matron sends the OLED, and the keys and encoders are clickable. It talks to matron over a local WebSocket, so the same page will later sit inside a native Mac (or iPad) window unchanged.

```
grey-area/run                           # builds the page if needed, serves it on http://127.0.0.1:5557
open http://127.0.0.1:5557              # ?skin=<folder> picks another skin
```

Any static server works on the built page (`python3 -m http.server 5557 --bind 127.0.0.1` in `dist/`), without dropping files or the bar's server buttons. The page can't be opened as a `file://` URL, because it fetches the skin.

## Building the page

The page is TypeScript, built with [Vite](https://vite.dev) into `dist/`, which the run script's face server serves. It needs Node.js 22.12 or later and pnpm (`brew install node pnpm` on a Mac). The run script builds it at start or restart when `dist/` is missing or older than any source, so after a `git pull` nothing else is needed. By hand, in this folder:

```
pnpm install            # once, and when pnpm-lock.yaml changes
pnpm build              # writes dist/
pnpm dev                # live-reloading page on http://localhost:5173, /api/ passed to the face server on 5557
pnpm typecheck          # tsc, strict
pnpm test               # Vitest: the light model and the layout against numbers worked out by hand
```

CI (`.github/workflows/grey-area.yml`, "face page") runs typecheck, test and build on every pull request. `dist/` and `node_modules/` are never committed.

| Where | What |
| --- | --- |
| `index.html` | the page's markup |
| `src/main.ts` | the one entry: the styles, then each part below, one at a time in this order, so one that fails doesn't stop the rest |
| `src/face.ts` | the skin, the screen canvas, the keys and encoders, the link to matron |
| `src/norns-art.ts` | draws the norns from its skin's numbers (see "Skins") |
| `src/keys.ts` | whether a key press is for the page's own menus and fields rather than the norns |
| `src/light.ts` | levels to light (see "Light") |
| `src/files.ts`, `src/status.ts` | dropping sound files in, and the sound-stopped banner |
| `src/grid.ts`, `src/arc.ts` | the virtual grid and arc |
| `src/devices.ts`, `src/layout.ts` | where the norns, grid and arc sit and how big, and their order (see "Layout") |
| `src/style.css` | the page's own styles |
| `src/theme.css` | the theme: every colour the page's own parts draw with, as tokens (see "Colours") |
| `src/bar/` | the React parts: the floating control bar and the keyboard and mouse controls (see "The control bar") |
| `src/components/ui/`, `src/lib/utils.ts`, `src/ui.css`, `components.json` | shadcn/ui: its components, theme and settings |
| `public/skins/` | the skins, copied into `dist/skins/` as they are |

The screen, the light model, the link and the grid and arc drawing are plain TypeScript working on the page directly, so the screen stays exact whatever UI is built around them.

## Writing the page's text

Every word on the page is short, since it sits beside a screen people are looking at. The rules from the text pass:

- A tooltip names the control in a word or two ("Screenshot", "Restart"); the menu or dialog it opens says the rest. A button's tooltip and its `aria-label` are the same string (`BarButton`, `BarMenu`), so screen readers and voice control use the same name you see.
- Status text (the link line, toasts) is sentence case, a word or a short phrase, like the rest of the page. The link line's dot and shimmer, and the shimmer on a toast's "Adding", already say "in progress", so no "..." or "retrying".
- Detail for debugging goes in the hover text or the console, not the line: matron's address, a skin's load error (hover and console).
- Point at what the page has now: the bar's Restart, not only SYSTEM > RESTART.
- One name for one thing: Input, Shortcuts, More.

## The control bar

A small floating bar sits in the strip above the face, with the logo and the link (`src/bar/`, React and [shadcn/ui](https://ui.shadcn.com)): `src/devices.ts` keeps that strip at the top of the page, centred over the face, and the layout leaves it the top band of the window, so the grid and the 16n may start right under it. Every button has a tooltip, after 300 ms of hover (then at once while moving along the bar; `TooltipProvider` in `src/components/ui/tooltip.tsx`):

| Button | What it does |
| --- | --- |
| grip | drag it to move the bar anywhere in the window; the place is remembered in this browser, and a double-click puts it back in the strip above the face |
| restart or quit | a power icon. Asks first (a shadcn alert dialog, Cancel focused and on its own at the left, away from Quit and Restart, since the button is easy to hit by mistake): Restart restarts Grey Area as `run-norns-mac.sh restart` does, saving norns' state first, and the bar waits for the face server to come back, then shows the new run's settings; Quit stops it as `grey-area/run stop` does, also saving first, and the link line says "Stopped". While it is stopped this button and the input are off; `grey-area/run` starts it again (norns' SYSTEM > SLEEP stops it too) |
| grid | a menu: virtual grid off, 64, 128 or 256 (as "Virtual grid" below) |
| arc | a menu: virtual arc off, 2 or 4, which arc's push it acts like, and how fine slow scrolling is (as "Virtual arc" below) |
| input | sound lines (crossed out when off). A menu: off or on, and a note that the device is picked in Sound settings, or "Uses <device>" when `GA_JACK_DEVICE` names one (`device` in `/api/info`), since JACK then opens that device for input and output and Sound settings' input is ignored. On opens macOS's sound input, whichever device that is (the microphone, an audio interface, a loopback driver), into norns' inputs. Changing it asks first, as restart does, then saves the setting in `<work dir>/settings/mic` and restarts Grey Area with it, since JACK opens the input only at start. The setting kept its old name, mic, as did `/api/mic`. At a start from the terminal, `GA_MIC=on` or `off` wins over the saved setting; the restart button keeps whatever this run has |
| iPad / LAN | a tablet icon, crossed-out wifi when off. A menu: off or on, and the address to open on the iPad while it is on (see "On an iPad"). On serves the page to this network too, so an iPad or another Mac can open it; anything on the network can then press the grid and arc, drop sound files and restart or stop Grey Area, so it is off until asked for. Changing it asks first, as the input does, then saves `<work dir>/settings/lan` and restarts Grey Area with it, since the server opens its address only at start; `GA_FACE_HOST` at a start from the terminal wins over the saved setting |
| folder | a menu: open your folder (Grey Area), audio or tapes in Finder |
| maiden | opens maiden, the script editor, in a new tab (only when it is built, and only on this Mac's own page: maiden listens on this Mac only) |
| meter | a small bar and a percent: JACK's DSP load (`/api/stats`), how full its audio thread is, green under 50, amber under 80 and red from there, since near 100 the sound drops out. Hovering it lists what each part takes of a CPU (jackd, crone, scsynth, sclang, matron, maiden), from `ps` once a second. With JACK stopped it shows the CPU of what is left running and says so; with any other static server there is no `/api/stats`, and no meter |
| camera | saves what the screen shows as a PNG, each pixel 4 x 4, with a black margin as wide as the glass around the screen on the skin (550 x 284 on the black skin, `glass` in `skin.json`), named `grey-area-<date>-<time>.png`. Last in the bar but two, since it is used less than the rest |
| keyboard | shows or hides the shortcuts, the keyboard and mouse controls (below); so does `?`. On until you turn it off, then remembered in this browser |
| ... | opens the full panel. A placeholder for now: the panel is the next step |

The bar shows only what works where the page is served. With the run script's face server, everything (restart and the input need the run script to have started it; the folder menu needs macOS). With any other static server, only the screenshot and the panel. It never sends norns events, and the screen, the light model, the link and the grid and arc drawing stay plain TypeScript outside React: the bar only calls them (`screenCanvas()` in `src/face.ts`, `onGrid` and `setGridSize` in `src/grid.ts`, `onArc`, `setArcSize`, `setArcPush` and `setArcFine` in `src/arc.ts`). Hiding the bar will be a setting in the full panel.

Two other bits of the page use shadcn's look too. At the top left, the Grey Area logo on a small black rounded tile, then the link to matron, norns' main program, which draws the screen and takes the keys: a dot and one word, green with a ping (Tailwind's `animate-ping`, as in shadcn's examples) once the screen is live ("Connected"), amber while it connects or retries ("Loading", "Connecting", "Reconnecting", "Restarting"), grey and still once Grey Area is stopped ("Stopped", hover "Stopped - start again with grey-area/run"), red if the skin can't load. A stop and a restart both drop the link at once, so the page can't tell them apart by itself: the face server says which just before it goes, from what the run script's `stop()` wrote to `<work dir>/stopping`. It sends a "run" event on the grid and arc streams the page already holds, or on `/api/run/events` when there are none, since each open stream takes one of the browser's six connections to the server (`src/run-ending.ts`). A restart that hasn't come back after 60 s goes back to "Reconnecting". The page keeps trying, so the next start turns it back to "Connected". When matron goes on its own the line says "Reconnecting". The tile is as tall as the control bar, so the logo, the link line and the bar share one top edge and one middle. While the line waits its text shimmers (Animate UI's Shimmering Text). Hovering it shows matron's address too (`Connected - matron at ws://127.0.0.1:5558`); on a narrow window only the dot shows, and the hover text is all there is. `src/face.ts` sets it (`#link` in `index.html`).

The link line is two elements, through `src/live-text.ts`: a visually hidden live region (`role="status"`) that screen readers announce once per change, and the text you see, `aria-hidden`, which `src/bar/live-text.tsx` draws, shimmering while something is in progress. Until the bar's React code has loaded (or if it never does) the visible text is written as plain text, so the line never depends on React. The file drop's frame and toasts are React (`src/bar/drop-notice.tsx`), from what `src/files.ts` reports through `onFiles`; without the bar, dropping still adds the files, silently.

Pinned to the bottom left, the keyboard and mouse controls (`src/bar/controls-help.tsx`), as text on the background drawn with shadcn's `Kbd`: the norns' always, and the grid's and arc's while they are on. Each device is a block, in the same order as the devices on the page (see "Layout"), top to bottom, and the blocks stack up from the bottom, so a block coming in pushes the ones above it up. The keys come from `face.ts`'s own key maps, so the list can't drift from what the keys do. Windows narrower than 1280 px have no room beside the face, so there the list sits under the face instead (both places are drawn; CSS shows one).

### Animation

Animations come from [Animate UI](https://animate-ui.com) (`@animate-ui/react`, built on Motion). Its CLI (`pnpm dlx @animate-ui/cli@latest animate all`) swapped the shadcn components' Radix imports for Animate UI's, so the menus, tooltips, dialogs and the sheet open and close on Motion springs instead of CSS classes; run it again after adding a shadcn component, as `pnpm dlx @animate-ui/cli@latest animate all --exclude toast`. The drop toasts (`src/components/ui/toast.tsx`, shadcn's Base UI toast) keep shadcn's own CSS stack transitions, the ones the stacked, expand-on-hover design was made with; without `--exclude toast` the CLI swaps them for Animate UI's springs. Our own motion takes its values from Animate UI's tokens (`@animate-ui/react/utils/motion`): the controls help follows its list recipe (a new block waits 0.1 s for the others to glide up, then fades in and rises 8 px on `spring.reflow`; a block that goes fades and shrinks to 0.96 while the others close the gap), and the status lines use its Shimmering Text. Every animation honours reduced motion: the shimmer holds still, the menus and the help only fade, and nothing slides or glides.

### Logo and favicon

The logo is inline SVG in `index.html` (white on a black tile). The favicon is `public/favicon.svg`, the same logo on a black rounded square, with `public/favicon-32.png` and `public/apple-touch-icon.png` (180 px) for browsers without SVG icons. If the logo changes, update both SVGs and render the PNGs again from `favicon.svg` at those sizes (any SVG renderer; a browser screenshot of the SVG at 32 and 180 px with a transparent background does it).

Its look is shadcn's own (the `radix-nova` style, as in Weft's editor, dark theme): the theme is `src/ui.css`, the components are in `src/components/ui/` and are ours to edit (`pnpm dlx shadcn@latest add <name>` adds another). Tailwind and shadcn's base styles sit in CSS layers, so the page's own `src/style.css` always wins over them, and the page's type is set on `main` so the bar's menus and tooltips keep shadcn's.

## Layout

The norns, the 16n, the grid and the arc are placed and sized to fit the window (`src/devices.ts` measures and moves them; the sums are in `src/layout.ts`, tested with numbers worked out by hand in `layout.test.ts`). All of them are scaled by one factor, so they keep their sizes relative to each other, at most 20% larger than they were drawn (norns and the grid 128 at most 912 px wide, so a big window grows the grid instead of leaving it at 760). Three arrangements are tried and the one that draws the grid widest wins (or, with no grid on, the first device):

- **column**: one above the other, each centred, as the page always was;
- **split**: the first device on the left, the others stacked on its right;
- **fill**: the first device above, the instruments below at the window's whole width, the first one giving way (drawn as wide as the height left for it allows). Only when that first device is narrower than the instruments (the shields face) and stays over half size: with the full face the split and the column already use the whole width, and shrinking the face would only shrink the screen.

The strip with the logo, the link and the control bar is the one thing above the devices: `devices.ts` measures it (a bar that wraps on a narrow window is two rows) and the area starts under it, so the top of the window is not lost. On windows 768 px wide or more the devices are fitted to the window's height: on a 1440 x 900 window with the grid 128 and arc 4 on, that is norns on the left and the grid and arc on its right, with no scrolling. A column is never shrunk below 40% of its size; on a window too short for that, the page scrolls. Between 768 and 1279 px wide the shortcuts sit under the devices, so they are a scroll away. At 1280 px and wider they are pinned to the bottom left, and if the devices would cover them they fit beside them, above them, or - the best of the three where it can - with the face above the shortcuts and the grid and 16n running the window's full height beside it (`leftCut`, which holds the face's column short and nothing else); hiding the shortcuts (the bar's keyboard button) gives the devices the whole window back. Narrower windows keep one column that scrolls, each device fitting the window on its own. The 128 x 64 screen is only moved and scaled with the face; its pixels are never touched.

**Changing the order.** Each device has a hidden grab spot in its top-right corner, as big as the grid's frame there, the same size on every device, so it never covers a key, ring or knob. Nothing is drawn: hovering it shows the grab cursor and a tooltip ("Move grid"), and only while two or more devices are on. Drag it onto another device's place and the others make room; let go and it settles there. `Escape` while dragging puts everything back. A spot can also be reached with `Tab` (it shows a focus ring then): the arrow keys move its device earlier (left, up) or later (right, down), `Home` and `End` to the first or last place, and a screen reader hears where it went ("Moved grid, 2 of 3"). A double click on any spot goes back to norns, grid, arc. The first device in the order is the one on the left. The order is remembered in this browser (`ga-device-layout`, kept as `{ "order": [...] }` so positions can be added beside it when devices can be dragged anywhere), the page's `Tab` order follows it, and so does the shortcuts list. If `src/devices.ts` fails to load, the devices fall back to one plain column.

Moves glide on Animate UI's `spring.reflow` (Motion's `animate`, run on the plain page, so the layout doesn't need React): each block is drawn where it was and springs to its new place (the FLIP technique), and a device turned on fades in. Under reduced motion they jump.

## Controls

| | Mouse or trackpad | Keyboard |
| --- | --- | --- |
| K1-K3 | press and hold; shift-click latches a key down (click again to let go), so two keys can be held with one mouse | hold `1` `2` `3` |
| E1-E3 | scroll over a knob (up is clockwise), or drag up or right; each detent is its own event, as on the device | `Q`/`W`, `A`/`S`, `Z`/`X` (left key turns anticlockwise; hold to keep turning) |
| E4 | the same, on the fourth knob, while the bar's **Encoder 4** is on | `C`/`V` |

The real knobs have no marker, so each encoder shows only a short rounded line on its top (5 by 15 units in the skin, in the LED colour), to show it turning. Every control sends the same key and encoder events as the device's own, so the menu and scripts behave exactly as on the norns. The keyboard shortcuts (and `?`) are ignored while a bar menu, the panel or a text field has the focus (`src/keys.ts`), so typing there never plays the norns; a key let go there still reaches it. If the window loses focus, held keys are let go; if the link drops, the page sends their key up when it reconnects.

**The fourth encoder** (the Fates). norns has three knobs; the [Fates](https://github.com/okyeron/fates) has four, and scripts written for it turn `enc(4)`. The bar's norns menu has **Encoder 4: Off · Fates (four knobs)**, remembered in this browser as `ga-fates` (`?fates=1|0` picks one for a link or a test). It draws a fourth knob on both faces - no art has one, so the page draws it from `skin.json`'s own numbers (`fates.e4` where it sits; the knob itself from the face's `enc`, the numbers its other knobs are drawn with, so it takes the theme's colours too) - and sends `e 4 <d>` like the rest. matron takes it as it does the others: `face_link.c` accepts encoder 1-4, and `lua/core/encoders.lua` keeps four slots of `tick`/`accel`/`sens`/`time`, which is the whole of what the Fates fork of norns changed for it (its `matronrc.lua` adds a fourth `enc:gpio`; the menu's pages needed no change, and still ignore a fourth encoder). Off, the page draws three knobs and sends nothing on 4, as before.

**Lights** (`src/face-lights.ts`). The real norns has no lights on its keys and knobs; these are cues for the mouse and keyboard, in the LED colour of the virtual grid and arc (`--norns-light`, which is `--led`, in `src/theme.css`), drawn in the dark gap round each control, with the tops shaded a little darker. Nothing is lit at rest. A key's ring lights while it is held down, pressed or latched. A knob's ring lights softly while it turns, brighter the faster it turns, with a short bright trail behind the marker on the side it came from; it holds for a quarter of a second after the last detent, then fades out over about a second. While the page waits for matron, every ring breathes faintly. The screen's light spills faintly onto the glass round the canvas, by how lit the screen is (a blurred rectangle behind the canvas, so the screen's own pixels are never touched). With reduced motion on, the knob ring is simply on while turning and off a moment after, and nothing breathes or fades. The brightness numbers are guesses picked by eye, not taken from anything.

## Files

When the page is served by the run script's `grey-area/mac/face-server.py` (`src/files.ts`):

- **Drop sound files anywhere on the window** (wav, aiff, flac, ogg) and they are saved into your folder's `audio/`, where TAPE's and scripts' file browsers find them. While files are dragged over the window, a dashed frame round the whole window (lightly tinted green, fixed to the window so it fits however tall the page is) says "Drop to add to audio" at its bottom right, in the page's text colour. How it went shows as shadcn's toast (built on [Base UI's Toast](https://base-ui.com/react/components/toast), `src/components/ui/toast.tsx`, drawn by `src/bar/drop-notice.tsx`) at the bottom right, text only. Up to three files (`PER_FILE_MAX` in `src/files.ts`, the stack's limit) get a toast each, one line with a semibold heading before the file name: "Adding:" (shimmering), then "Added:" or "Failed:". Something to check about the file (its sample rate, why it failed) goes on a muted second line. Each line is cut with an ellipsis, and hovering it shows it whole. Files that aren't sound files share one "Failed:". They come in one after another, at least 350 ms apart even when the uploads are instant (and "Adding:" shows at least that long), and stack with the earliest behind; pointing at the stack (or F6 to focus it) spreads it into separate cards, and leaving folds it back, on shadcn's own transitions. A bigger drop gets one toast that counts through the files ("Adding 12 of 100:"), then says how many were added ("Added 100 files:"), with anything to check on its second line. Each goes on its own after 5 s (Base UI's default; the timers pause while the pointer is over the stack or the window is in the background), with no close button. The viewport is a polite live region, so screen readers hear each one. The toasts have no icons: the page is minimal and keeps colour for the link dot, so icons and text stay in the theme's text colours unless a design asks for more. A file never replaces one already there: a number is added (`kick 2.wav`). If a file isn't 48 kHz the toast says so, because softcut and TAPE play files at their own rate, as on the device. mp3 is left out because the device's libsndfile can't read it.
- The control bar's folder menu opens your folder, audio or tapes in Finder (macOS only; elsewhere it isn't shown).

The server's `/api/` answers only the face page itself: the Host must be `127.0.0.1` or `localhost` (or, with the page served to the network, one of this Mac's own names and addresses), an Origin must be its own, and the page sends an `X-Grey-Area` header that another site's page can't add without a CORS preflight, which the server never approves. File names are cut down to a plain name with a sound extension, so nothing lands outside `audio/`. With any other static server dropping does nothing and the face works as before. None of it sends norns events.

## On an iPad

The bar's iPad / LAN menu serves the page to this network too, so an iPad (or another Mac) opens it at the address the menu shows: `http://<this Mac's address>:5557`, which `<this Mac>.local:5557` reaches as well. The page is the same one, with the norns' screen, the virtual grid and arc and the bar: pressing several keys at once works, since the grid and arc take pointer events per finger. The server opens that address only at start, so a change restarts Grey Area, and the setting is `<work dir>/settings/lan`.

- The screen, the keys and the encoders need one thing more: the page draws the screen and sends the keys straight to matron, at `ws://127.0.0.1:5558`, never through the face server. So the setting also starts matron's link on every address (`GA_FACE_URL=ws://0.0.0.0:5558`, `run-norns-mac.sh`), and the page connects to the address the bar shows - the IPv4 one, since a `.local` name also answers with IPv6 addresses that matron doesn't listen on (`src/face.ts`). Without that, an iPad would open the page, work its grid, and show a black screen with dead keys and an amber "Reconnecting" line: the grid and arc come from the face server, the screen does not. The link's hover text names the address it used.
- Off until asked for: anyone on the network can then use the page (press keys, drop sound files into `audio/`, restart or stop Grey Area), and can connect to matron's link on 5558 itself, which no page needs to do. Only the page's calls to the face server get through, from the Host check above, but there is no password, so a shared network is not a good place for it.
- maiden and Open in Finder stay on the Mac's page: maiden listens on this Mac only, and Finder opens here.
- In Safari on the iPad, Share > Add to Home Screen gives the page an icon and no browser chrome, the closest thing to a full-screen grid.
- The Mac's firewall has to let it in: macOS asks the first time a Python process listens on other addresses, and a refused connection on the iPad comes from that.

## When the sound stops

If jackd quits while Grey Area runs (most often because its output device changed sample rate under it), a red banner above the face says so, until the next start: there is no sound, engines won't load and scripts may hang at init, while the screen carries on. `src/status.ts` asks the face server's `/api/status` every 2 s; `grey-area/mac/jack-watch.sh` writes what it reports. The control bar's Restart (or SYSTEM > RESTART) brings the sound back; `jack.log` has the details. With any other static server nothing shows.

## Virtual grid

The control bar's grid menu (**off · 64 · 128 · 256**) puts a monome grid beside or under the norns (`src/grid.ts`, placed as in "Layout"), shown only when the page is served by `grey-area/mac/face-server.py`. Scripts see it as "monome 64/128/256 virtual" in `grid.devices`, on the first free grid port, exactly like a grid plugged in. Turning it off removes it within half a second, as unplugging would. The size you picked last is remembered in the browser and turned on again when the page opens or Grey Area restarts.

- Click and hold a key to press it; shift-click latches a key down (click again to let go), so one mouse can hold several. Touch screens press several keys at once. Leaving the window lets go of held keys.
- 16 brightness levels and `led/intensity` (`g:intensity`) are drawn; level 1 still shows. The colours are guesses, not matched to a real grid.
- `g:rotation(1)` on a 128 makes it 8 wide and 16 tall, drawn that way up, as a real grid reached through serialosc would behave (the device's matron sends the same LED data either way).

How: face-server.py runs the grid as a serialosc device (`grey-area/mac/serialosc_device.py`, shared with `fake-serialosc.py`) and answers serialosc's `/serialosc/list` on UDP `127.0.0.1:12012`, where matron asks besides serialosc's own 12002 (`matron/src/platform/monome_shim.c`). So matron opens it the same way as a real grid through serialosc and has no grid code of its own, and the virtual grid works beside a running serialosc and a real grid. The page reads the LEDs from `GET /api/grid/events` (server-sent events, at most 60 updates a second) and presses keys with `POST /api/grid/key`. If 12012 is taken (a second Grey Area), there is no virtual grid and the control bar has no grid menu.

## Virtual arc

The control bar's arc menu (**off · 2 · 4**) puts a monome arc beside or under the norns (`src/arc.ts`), the same way: scripts see "monome arc 2/4 virtual" in `arc.devices`, on the first free arc port, and it can be on together with the virtual grid. Its rings draw 64 LEDs each as thin rounded bars pointing out from the middle, like a real arc's, LED 0 at the top counting clockwise, with the same levels and colours as the grid.

- **Turn a ring** with the scroll wheel or a trackpad over it, the same way round as the face's knobs (about a full turn per 1000 px of fast scroll), or by dragging around it, which follows the pointer's angle one to one. A turn is 1024 ticks, as on a real arc.
- **Fine control.** Slow scrolling turns a ring less, so small movements can be placed finely, while the fast part of a scroll turns it exactly as before (`src/wheel-accel.ts`). Each wheel event is scaled by a gain that depends on the scroll's speed: `fine` at or below 150 px/s, exactly 1 at or above 1500 px/s, and an S-shaped ramp (smoothstep) between, so there is no step to feel. The speed is the lower of a running rate that forgets with a 50 ms time constant and the last event's pixels over the time since the one before, so a mouse wheel's big notches read at their real speed and each new gesture starts fine. A trackpad flick's momentum tail slows through the ramp too, so a flick coasts a little less far than before. **Fine control** in the arc menu picks `fine`: off (1, every event as it comes, as before this setting), light (0.5), medium (0.25) or strong (0.1, the default, picked by trying them on a trackpad); it is remembered in the browser. Holding Alt (Option on a Mac) scales a turn down 10 times more, whatever the setting. A real arc has no acceleration at all (norns hands its deltas to scripts as they come); this makes up for macOS's own scroll curve, which the page sees after it. The face's norns knobs don't get it, because norns already accelerates its own encoders from the timing of their clicks (`lua/core/encoders.lua`).
- **Tuning it.** Add `?wheel=1` to the page's address for a corner readout of each scroll over the arc: deltaMode, deltaY as the browser sent it, ms since the last one, the running speed, the gain and the ticks it turned (`src/wheel-readout.ts`). Above the rows, a summary of the latest move (events less than 200 ms apart, the coast after a flick included): its length, peak speed, deltaY in all and ticks out, since a move's peak soon scrolls off the rows. 150 and 1500 px/s come from that readout on a MacBook trackpad (events every 8 ms, deltaY 1-4 px): a slow creep read 13-81 px/s, an everyday turn peaked near 800 px/s and a fast swipe near 2200. FAST was briefly lowered to 1000, because at 1500 that swipe turned only 75% as far as before (495 ticks from 658 px), but after two days' use a flick at 1000 ran away too easily, so it went back to 1500. Not yet tried with a mouse.
- **Push a ring** by clicking its middle; shift-click latches the push. Arcs differ in their keys, so **Push** in the arc menu picks which arc it acts like: each ring is the 2011 arc (a key in each encoder, keys 1-4, the default), one key is the 2025 arc (any middle sends key 1), none is the 2012, 2016 and 2019 arcs (no keys; the middle turns like the rest). The choice is remembered in the browser. Editions per monome's norns study 4b.
- Big turns reach matron as several deltas of at most 8 ticks (`ARC_MAX_STEP` in face-server.py), because a real arc reports small deltas often and some scripts act once per delta. 8 is a guess, not measured on an arc.

The page turns rings with `POST /api/arc/enc?n=&d=`, pushes with `POST /api/arc/key`, and reads the rings from `GET /api/arc/events`. The arc is listed on 12012 beside the grid, one `/serialosc/device` answer each.

## Virtual 16n

The control bar's **16n faderbank** menu puts a sixteen-fader bank on the page (**off · on**, and **Place: above · below the grid**, below by default; remembered in the browser). It is not a serialosc device like the grid and arc: matron carries a **MIDI device named "16n"** itself (`matron/src/device/device_midi_portable.c`), so scripts find it as hardware, with no port open on the Mac. Faders are CC 32-47 on channel 1, sixteen of them, and the page's moves arrive over the face's own link to matron as `f <n> <v>` (`face_link.c`), which writes them into the device's pipe - so they parse exactly like MIDI from hardware, running status included. The page draws the panel to the 16n's own size (254 x 125.73 mm, sixteen slots, from its DXF), but the faders are **not** at the hardware's pitch: they are placed under the grid's own sixteen columns, so a fader sits under the key above it (`sixteen.ts` measures the columns: the two blocks' insets - 2.4% and a 1.5 px border - don't scale alike, so arithmetic wouldn't hold at every width; with no sixteen-column grid on, the hardware's spread, 15.24 mm apart and centred). The slots are longer than the hardware's too: 66 mm of a 125.73 mm panel there, since its plate keeps room for labels; the page's panel is bare, so they run the height between two 12 mm margins - 101.73 mm, 81% of the panel, centred. The caps are rubber boots that travel from end to end of the slot with half way at the slot's centre: 9.6 x 12 mm, a little smaller than a real 16n's, so they read as caps between the rails rather than fill the slot, and 87.73 mm of travel, so 127 values fall on a pixel and a half at the size the page draws the panel. Click or drag a fader to set it, several fingers at once, scroll to nudge it; the values are kept in the browser and sent in full when the link comes up.

The point is **parity with the hardware**, and that means the sysex handshake. Libraries like [p3r7's `_16n`](https://github.com/p3r7/_16n) only start listening after the device answers the editor's config request (`f0 7d 00 00 1f f7`, sent through the device) with the firmware's config dump: `f0 7d 00 00 0f 02 02 02 00` (manufacturer, "c0nFig", device, firmware 2.2.0) then the 86 bytes of EEPROM as the firmware's factory settings write them (`initializeFactorySettings()` in `configuration.ino`: LED on, LED data on, no rotate, i2c follower, fadermin 15, fadermax 8135 in 7-bit halves, channels 1, CCs 32-47 twice, modes off) and `f7` - 96 bytes, delivered to Lua in 3-byte chunks as norns always does. The device then sends its faders' CCs, first fader first, as the firmware does one second later from its forced control update (here at once; the library reads both the same). The device tracks the faders as they pass so a fresh request echoes where they are now, as a real one would.

## The link

matron's portable build listens on `ws://127.0.0.1:5558` (`GA_FACE_URL` changes it, `none` turns it off), a nanomsg bus socket like the REPL's. See `matron/src/platform/face_link.h`. With the face served to this network too (the bar's iPad / LAN setting), `run-norns-mac.sh` starts matron with `GA_FACE_URL=ws://0.0.0.0:5558` and the page connects to the name it was opened by, since this socket is what draws the screen and takes the keys.

- matron sends a binary frame (8214 bytes) when the pixels are refreshed, when a panel setting changes (contrast, invert, gamma), and when the page says hello: the panel settings (on, display mode, contrast, pre-charge, gray table), then 128 x 64 levels, exactly the data the driver sent the OLED.
- The page sends `k <n> <z>`, `e <n> <d>` (encoder 1-4: 4 is the Fates' extra knob) and `h`.

The socket can't check which page is connecting, so a page open in a browser here could read the screen and press keys; served to the network, so could any device on it. The REPL on 5555 (which runs any Lua) is the bigger door.

Frames come from the ssd1322 driver, so matron must be built **without** `--desktop` (the Mac build is). With `--desktop`, `run-norns.sh` gives it the SDL screen instead.

## Light

`src/light.ts` turns levels into light: the gray table (gamma) and contrast as the SSD1322 datasheet describes them, then sRGB. Two numbers in it are choices, not measurements: `EXPOSURE` (default contrast puts a full level just under white) and `GLOW` (level 1 still glows from pre-charge; raised from 0.004 to 0.03 on 2026-11-24 because awake's level-1 lines were invisible here but clear on the reference norns; `?glow=0.05` on the page tries another value, for matching the device by eye). Both get calibrated against photos of the reference norns (`scenarios/photo.json`). Pre-charge (`screen.brightness`, SYSTEM > DISPLAY brightness) isn't modelled yet: the frame carries it, but until the photos show how much it dims, changing it does nothing here while the device dims. `pnpm test` checks the model against numbers worked out by hand.

## Colours

Every colour the page's own parts draw with is a token in `src/theme.css`: the page, the logo's tile, the link dot and the drop frame, the norns (its body, jacks, glass, keys and knobs, the screen's lit and unlit pixels, and the lights), the virtual grid and the virtual arc. `style.css` and the few Tailwind classes that colour things (`bg-(--link-ok)`, `border-(--drop)/70`) only read them, the screen reads `--screen-pixel` and the screenshot's margin `--screen-off`, so a theme is one set of values. There are two levels, as in shadcn's theme: the base (five device greys, `--shade-1` to `--shade-5`, and the LED colour `--led`), and the roles (`--norns-cap`, `--grid-key`, `--page-bg` and so on), most of which point at the base. Setting the six base values recolours the norns, the grid and the arc together; setting a role changes that part alone. The control bar, menus, dialogs and toasts take shadcn's own tokens (`src/ui.css`). The debug overlays (`?hits=1`, `?wheel=1`) keep their own colours.

`--screen-pixel` is the colour of a fully lit pixel: the page reads it once, as the skin loads, and the light model dims it for each level (`src/light.ts`). Any CSS notation works, but keep it opaque and near grey: its alpha is dropped, and the glow round the glass judges brightness from the red channel alone.

## Skins

A skin is a folder in `public/skins/` holding `skin.json`, which gives the size of every part of the norns, all in one set of units (the `viewBox`):

```json
{
  "viewBox": [0, 0, 1575, 1030],
  "body": { "x": 1, "y": 15, "w": 1573, "h": 1014, "r": 16, "edge": 3.10855 },
  "jacks": { "x": [110, 284, 458, 632, 808], "y": 0, "w": 81, "h": 26, "r": 6 },
  "glass": { "x": 125, "y": 586, "w": 687, "h": 355, "r": 6, "edge": 4.14474 },
  "screen": { "x": 149, "y": 604, "w": 640, "h": 320 },
  "key": { "well": 48, "rim": 2.90132, "cap": 38.526, "bevel": 6.2171 },
  "enc": { "well": 76, "rim": 2.90132, "cap": 64.5, "bevel": 6.2171 },
  "controls": { "k1": { "cx": 176, "cy": 417, "r": 48 }, "e1": { ... }, ... }
}
```

`src/norns-art.ts` draws the norns from these numbers: the body and the glass as rounded rectangles (`r` is the corner radius, `edge` the outline's width, centred on it), a jack at each `x` along the top, and round each control's centre in `controls` a key or a knob: the dark gap in the shell (`well`, its radius), a line round the gap's outer edge (`rim`, its width, drawn inside the gap), the top (`cap`, its radius) and a line round the top's edge (`bevel`, drawn inside it). Each part is coloured by its theme token (`--norns-body`, `--norns-well` and so on, set in `style.css`), so the skin holds no colours. The same numbers place the screen canvas, the hit areas (`r` in `controls`) and the lights, so the drawing and what you click can't drift apart. `glass` is also the screenshot's margin. `?hits=1` on the page shows the hit areas in red.

A skin whose art isn't made of these shapes can bring its own SVG instead: `"art": "file.svg"` in `skin.json`, in the same units (its `viewBox` must match), with `screen`, `controls` and, for the screenshot's margin, `glass`. The page then shows the SVG as it is, so its colours are its own and themes don't reach it.

A face may also take a `fates` block, the fourth encoder (see **The fourth encoder** under Controls): where it sits, in the art's own units -

```json
"fates": {
  "e4": { "cx": 1363, "cy": 417, "r": 72 }
}
```

`e4` is the knob's centre and its hit radius, like a control's (so it also takes the turn marker and the ring). A drawn face paints the knob there with its `enc` numbers, as it paints the other knobs, so it takes the theme's colours too; a face that brings its own `art` gives `enc` and the page paints that one knob in the art's layer. Where it goes follows the Fates' board: above E3's column, on E1's line, (1363, 417).

`black` (the default) is the black norns sold from 2022, drawn flat in the page's own palette, like the virtual grid and arc. 1 unit is 0.1 mm and the body is 1575 x 1016, monome's published 6.2 x 4.0 in. The controls, screen glass and jacks were measured from a front product photo scaled to that size (the body's 1.55 ratio in the photo matches the published size), so they are within about half a millimetre; nothing was measured on a device. The 128 x 64 canvas is kept at exactly 2:1 (64 x 32 mm) inside the glass. It replaces the earlier `silver` skin, a traced drawing whose sizes weren't measured. The maintainer redrew it in Figma on 2026-11-24 (the dark gap in the shell around each key and knob, a bevelled rim on their tops, softer body and glass edges, K1 and E1 on one line), and until 2026-11-28 the page showed that Figma export as an SVG. Its numbers were then read off the export into `skin.json`; drawn from there, it matches the export everywhere but the anti-aliasing at the shapes' edges. The glass is the colour of an unlit pixel (`--norns-glass` is `--screen-off`), so the unlit screen and the glass read as one and the screen's contents keep their margins inside the glass, as on the device.

### The shields face

`skin.json` may also hold a `shields` block beside the full one (the black skin does), and the bar's norns menu switches between them (**Face: Full size · Shields**, remembered in the browser as `ga-face-size`, so an iPad can go shields while the Mac stays full; `?face=shields|full` picks one for a link or a test). It is the **norns shield**, the DIY square board: no controls beside the screen, so the screen takes the middle and the controls sit along the edges - K1 and E1 beside the audio jacks at the back, K2, K3, E2 and E3 in a row along the front, with E2 the left of the pair and E3 in the corner - the way round the maintainer's unit and norns itself have them (monome's own Eagle files for the 191106 and 210330 boards name the pair the other way round, E3 at x 52.07 mm and E2 at 72.39 mm, so a build can differ: it is the two `cx` values under `shields.controls` if yours does) - and the face is drawn at its own width (`w`: 564 px, from its 85.09 x 80.01 mm board) with its knobs and keys solved to land on the same on-screen size as the full face's (55 units for an encoder there, 35 for a key), so the small board keeps the norns' own feel. Being nearly square it is also much narrower than the grid, which is where the fill arrangement earns its keep: on a wide window the grid grows to 912 px and the face takes the height that is left above it. Its screen is 640 x 320 units of an 851 x 801 board (the 128 x 64 canvas at exactly 2:1) in a 680 x 355 glass - a real shield's screen is 582 x 291, but the controls are drawn smaller than its own and the band between the two rows (143.9 to 656.2) leaves the screen's size a free choice inside it: it is drawn at the *same* size the full norns' screen is (640 x 320 units), a little over life and still 37% wider than the full face shows the canvas (424 px against 309, with 79 units of air over the glass top and bottom). `?face=shields` picks it for a link or a test. With the fourth encoder on (see **The fourth encoder**) its knob goes where the Fates has it relative to the norns' three: on the full face above E3's column, on E1's line - (1363, 417) - and on the shield, where E3 stands directly under E1, in that same back row, past K1 at the row's 152.4-unit pitch: (419.1, 88.9). Both are one `cx`/`cy` in `skin.json`'s `fates.e4` if a unit has them elsewhere.

### Changing the black norns

1. Design the change in Figma as before (the design base file has the norns), then read the new numbers off it: each key's and knob's centre and radii, the body's and glass's corners and outlines, the jacks' positions.
2. Put them in `public/skins/black/skin.json`. Each control's `r` in `controls` is its hit area: the outer edge of a key's gap (the same as `key.well`) or, for an encoder, just inside its gap (72, which keeps the turn marker on the knob's top). The screen sits 24 units inside the glass at the left and 18 at the top. `pnpm test` checks these (`src/norns-art.test.ts`).
3. A colour change goes in `src/theme.css`, not the skin.
4. Open the page with `?hits=1` and check each red circle sits on its control and the screen canvas inside the glass, then take before and after screenshots for the PR.
