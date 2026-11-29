/*
 * device_midi_portable.c - MIDI devices in portable builds
 * (Grey Area, not in monome's code; the device's version is device_midi.c)
 *
 * Same shape as the ALSA driver: one dev_midi per port, a reader thread per
 * port with input, the shared parser in device_midi_parse.h. The system side
 * is platform/midi_backend.h. The backend writes incoming bytes into a pipe,
 * and the reader thread blocks on read(), which is also a cancellation point
 * for dev_delete(), as snd_rawmidi_read() is on the device.
 */
#include <errno.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#include "device.h"
#include "device_list.h"
#include "device_midi.h"
#include "device_midi_parse.h"
#include "platform/midi_backend.h"

unsigned int dev_midi_port_count(const char *path) {
    return midi_backend_port_count(path);
}

static int open_pipe(struct dev_midi *midi) {
    if (pipe(midi->pipe_in) < 0) {
        fprintf(stderr, "dev_midi: pipe() failed: %s\n", strerror(errno));
        return -1;
    }
    return 0;
}

static void close_pipe(struct dev_midi *midi) {
    close(midi->pipe_in[0]);
    close(midi->pipe_in[1]);
}

int dev_midi_init(void *self, unsigned int port_index, bool multiport_device) {
    struct dev_midi *midi = (struct dev_midi *)self;
    struct dev_common *base = (struct dev_common *)self;

    if (open_pipe(midi) < 0) {
        return -1;
    }
    midi->backend = midi_backend_open(base->path, port_index, midi->pipe_in[1], &midi->has_in, &midi->has_out);
    if (midi->backend == NULL) {
        close_pipe(midi);
        return -1;
    }
    if (midi->has_in && midi->has_out) {
        fprintf(stderr, "device opened (bidirectional)\n");
    } else if (midi->has_out) {
        fprintf(stderr, "device opened OK, only output ports\n");
    } else {
        fprintf(stderr, "device opened OK, only input ports\n");
    }

    if (multiport_device) {
        char *name_with_port_index;
        if (asprintf(&name_with_port_index, "%s %u", base->name, port_index + 1) < 0) {
            fprintf(stderr, "failed to create human-readable device name for %s port %u\n", base->path, port_index);
            midi_backend_close(midi->backend);
            close_pipe(midi);
            return -1;
        }
        fprintf(stderr, "assigned device name with port: %s\n", name_with_port_index);
        base->name = name_with_port_index;
    }

    base->start = midi->has_in ? &dev_midi_start : NULL;
    base->deinit = &dev_midi_deinit;
    midi->clock_enabled = true;
    return 0;
}

int dev_midi_virtual_init(void *self) {
    struct dev_midi *midi = (struct dev_midi *)self;
    struct dev_common *base = (struct dev_common *)self;

    if (open_pipe(midi) < 0) {
        return -1;
    }
    // the original virtual port keeps its "norns virtual" endpoints; any other
    // virtual device (the 16n) takes its own name from dev_list_add()
    const char *endpoint = strcmp(base->name, "virtual") == 0 ? "norns virtual" : base->name;
    midi->backend = midi_backend_open_virtual(endpoint, midi->pipe_in[1]);
    if (midi->backend == NULL) {
        fprintf(stderr, "failed to open virtual midi device.\n");
        close_pipe(midi);
        return -1;
    }
    midi->has_in = true;
    midi->has_out = true;
    // the web page's 16n faderbank: it answers its editor's config request, and
    // takes faders from the window's link (see face_link.c and sixteen below)
    midi->sixteen = strcmp(base->name, "16n") == 0;
    // as on the device, the virtual port leaves clock_enabled at its zero value
    base->start = &dev_midi_start;
    base->deinit = &dev_midi_deinit;
    return 0;
}

void dev_midi_deinit(void *self) {
    struct dev_midi *midi = (struct dev_midi *)self;
    if (midi->backend != NULL) {
        midi_backend_close(midi->backend);
        midi->backend = NULL;
    }
    close_pipe(midi);
}

// ---- the web page's 16n faderbank (grey-area) ------------------------------
// Scripts see it as a real 16n: 16 faders as CC 32-47 on channel 1, named
// "16n". Libraries like p3r7's _16n only start listening after the device has
// answered its editor's config request with the firmware's config dump, so the
// device answers it here, with the same bytes sysex.ino's sendCurrentState()
// sends. Faders arrive from the window's link (face_link.c) and are written
// straight into this device's pipe, so they parse like MIDI from hardware.

// write n bytes, coping with short writes
static void pipe_write(int fd, const uint8_t *b, size_t n) {
    size_t off = 0;
    while (off < n) {
        ssize_t w = write(fd, b + off, n - off);
        if (w <= 0) {
            return;
        }
        off += (size_t)w;
    }
}

// the 86 config bytes the firmware writes to EEPROM at the factory
// (configuration.ino): flags and calibration, then USB and TRS channels and
// CCs, then the 14-bit mode flags, all off
static const uint8_t sixteen_config[86] = {
    1,  1,  0,  0,       // LED on, LED blink on data, no rotate, i2c follower
    15, 0,  71, 63,      // fadermin 15, fadermax 8135 (the factory calibration)
    0,                   // no soft MIDI thru
    0,  0,  0,  0, 0, 0, 0, // unused
    1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, // USB channels: 1
    1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, // TRS channels: 1
    32, 33, 34, 35, 36, 37, 38, 39,                 // USB CCs 32-47
    40, 41, 42, 43, 44, 45, 46, 47,
    32, 33, 34, 35, 36, 37, 38, 39,                 // TRS CCs 32-47
    40, 41, 42, 43, 44, 45, 46, 47,
    0, 0, 0,             // USB high-res CCs: off
    0, 0, 0,             // TRS high-res CCs: off
};

// answer the editor's "1nFo" request (f0 7d 00 00 1f f7) with the "c0nFig" dump
// (f0 7d 00 00 0f <device> <2.2.0> <config> f7) and then each fader's value,
// CC 32-47 on channel 1, first fader first. The firmware sends the values a second
// later, from its forced control update; here they follow at once, which libraries
// read the same (the dump tells them to expect them)
static void sixteen_serve(struct dev_midi *midi, const uint8_t *data, size_t n) {
    static const uint8_t request[6] = {0xf0, 0x7d, 0x00, 0x00, 0x1f, 0xf7};
    if (n != sizeof(request) || memcmp(data, request, sizeof(request)) != 0) {
        return;
    }
    uint8_t msg[9 + sizeof(sixteen_config) + 1];
    msg[0] = 0xf0;
    msg[1] = 0x7d; // the 16n's manufacturer id
    msg[2] = 0x00;
    msg[3] = 0x00;
    msg[4] = 0x0f; // "c0nFig"
    msg[5] = 0x02; // device id: 16n
    msg[6] = 0x02; // firmware 2.2.0
    msg[7] = 0x02;
    msg[8] = 0x00;
    for (size_t i = 0; i < sizeof(sixteen_config); i++) {
        msg[9 + i] = sixteen_config[i] & 0x7f;
    }
    msg[9 + sizeof(sixteen_config)] = 0xf7;
    pipe_write(midi->pipe_in[1], msg, sizeof(msg));
    uint8_t ccs[48];
    for (int i = 0; i < 16; i++) {
        ccs[i * 3] = 0xb0; // channel 1
        ccs[i * 3 + 1] = (uint8_t)(32 + i);
        ccs[i * 3 + 2] = midi->faders[i];
    }
    pipe_write(midi->pipe_in[1], ccs, sizeof(ccs));
}

// keep the faders' values as they pass by, so the config dump can answer with
// them (the firmware, having real faders, reads them off its own hardware).
// A CC 32-47 on any channel counts, from the page or from another app sending
// to the 16n's CoreMIDI destination. Running status is followed across reads;
// system and real-time bytes never are.
static void sixteen_track(struct dev_midi *midi, const uint8_t *b, ssize_t n) {
    for (ssize_t i = 0; i < n; i++) {
        uint8_t c = b[i];
        if (c >= 0xf8) {
            continue; // real-time: interleaves with anything
        }
        if (c & 0x80) {
            midi->cc_status = (c & 0xf0) == 0xb0 ? c : 0;
            midi->cc_pos = 0;
        } else if (midi->cc_status) {
            if (midi->cc_pos == 0) {
                midi->cc_d1 = c;
                midi->cc_pos = 1;
            } else {
                if (midi->cc_d1 >= 32 && midi->cc_d1 < 48) {
                    midi->faders[midi->cc_d1 - 32] = c;
                }
                midi->cc_pos = 0;
            }
        }
    }
}

void dev_midi_virtual_inject(const char *name, const uint8_t *data, size_t n) {
    union dev *d = dev_list_get_virtual(name);
    if (d == NULL) {
        return;
    }
    struct dev_midi *midi = (struct dev_midi *)d;
    if (midi->pipe_in[1] > 0) {
        pipe_write(midi->pipe_in[1], data, n);
    }
}

void *dev_midi_start(void *self) {
    struct dev_midi *midi = (struct dev_midi *)self;
    struct dev_common *base = (struct dev_common *)self;
    midi_input_state_t state;
    memset(&state, 0, sizeof(state));

    for (;;) {
        ssize_t n = read(midi->pipe_in[0], state.buffer, DEV_MIDI_INPUT_BUFFER_SIZE);
        if (n < 0 && errno == EINTR) {
            continue;
        }
        if (n <= 0) {
            break;
        }
        if (midi->sixteen) {
            sixteen_track(midi, state.buffer, n);
        }
        if (dev_midi_consume_buffer(&state, n, midi) != n) {
            fprintf(stderr, "midi inconsistency for device: %s\n", base->name);
        }
    }
    return NULL;
}

ssize_t dev_midi_send(void *self, uint8_t *data, size_t n) {
    struct dev_midi *midi = (struct dev_midi *)self;
    if (midi->backend == NULL || !midi->has_out) {
        return -1;
    }
    ssize_t sent = midi_backend_send(midi->backend, data, n);
    if (midi->sixteen) {
        sixteen_serve(midi, data, n); // answer the editor's config request
    }
    return sent;
}
