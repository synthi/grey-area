#pragma once

#if !defined(NORNS_PORTABLE)
#include <alsa/asoundlib.h>
#endif
#include <stdbool.h>
#include <stdint.h>
#include <sys/types.h>

#include "device_common.h"

struct dev_midi {
    struct dev_common dev;
    bool clock_enabled;
#if !defined(NORNS_PORTABLE)
    snd_rawmidi_t *handle_in;
    snd_rawmidi_t *handle_out;
#else
    // grey-area: the backend (CoreMIDI, or none) writes incoming bytes to
    // a pipe, and the device's reader thread parses them as on the device
    void *backend;
    int pipe_in[2];
    bool has_in;
    bool has_out;
    // grey-area: the virtual 16n faderbank (device_midi_portable.c) answers
    // its editor's config request, and keeps the faders' values for that
    // answer. All zero on every other device.
    bool sixteen;
    uint8_t faders[16];
    uint8_t cc_status; // running status while tracking fader CCs
    uint8_t cc_pos;
    uint8_t cc_d1;
#endif
};

extern unsigned int dev_midi_port_count(const char *path);

extern int dev_midi_init(void *self, unsigned int port_index, bool multiport_device);
extern int dev_midi_virtual_init(void *self);

extern void dev_midi_deinit(void *self);
extern void *dev_midi_start(void *self);
extern ssize_t dev_midi_send(void *self, uint8_t *data, size_t n);

#if defined(NORNS_PORTABLE)
// grey-area: write bytes into a named virtual device's input, as if they had
// arrived over MIDI (the web page's 16n faders reach scripts this way; see
// platform/face_link.c)
extern void dev_midi_virtual_inject(const char *name, const uint8_t *data, size_t n);
#endif
