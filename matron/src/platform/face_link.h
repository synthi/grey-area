/*
 * face_link.h - the window's link to matron (Grey Area, not in monome's code)
 *
 * Portable builds only. A WebSocket on ws://127.0.0.1:5558 (GA_FACE_URL
 * overrides it, "none" turns it off; not 5556, which is sclang's REPL on the
 * device and in maiden), nanomsg bus protocol like maiden's REPL socket.
 * run-norns-mac.sh gives it ws://0.0.0.0:5558 with the face served to the
 * network (the bar's iPad / LAN setting), since the page talks to this socket
 * directly and an iPad's own 127.0.0.1 is the iPad:
 *
 *   matron -> window  binary frame message, sent when the panel changes and
 *                     when a window says hello (see face_link.c for the layout)
 *   window -> matron  "k <n> <z>"  key n (1-3) up (0) or down (1)
 *                     "e <n> <d>"  encoder n (1-4) moved d detents
 *                     "f <n> <v>"  the 16n's fader n (1-16) at value v (0-127),
 *                                  injected into the virtual MIDI device "16n"
 *                     "h"          hello: send the current frame now
 *
 * Keys and encoders are posted as EVENT_KEY and EVENT_ENC, the same events
 * the device's gpio driver posts, so the menu and scripts can't tell a click
 * from a press.
 *
 * Encoder 4 is the page's own: norns has three, and the Fates fork of norns
 * (fates-project/norns) has four - its matronrc.lua adds a fourth enc:gpio and
 * its lua/core/encoders.lua keeps four slots. Grey Area's face can draw the
 * fourth knob (the bar's norns menu), so a script that turns enc(4) works here
 * as it does on a Fates; nothing on this Mac has a knob there.
 *
 * Like the REPL on 5555, the socket can't check which page is connecting, so a
 * web page open in a browser could read the screen and press keys. The REPL,
 * which runs any Lua, is the bigger door of the two. On this machine only,
 * unless the face is served to the network too (the bar's iPad / LAN setting,
 * which then opens this port to every device on it as well).
 *
 * Frames come from the ssd1322 driver's record of what it sent the panel, so
 * they need a build without --desktop: with --desktop, screen_update paints
 * the SDL window and never reaches the driver (keys and encoders still work).
 */
#pragma once

void face_link_init(void);
void face_link_deinit(void);
