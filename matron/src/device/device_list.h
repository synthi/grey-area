#pragma once

#include "device.h"
#include <lualib.h>

extern void dev_list_init(void);
extern void dev_list_add(device_t type, const char *node, const char *name, lua_State *l);
extern void dev_list_remove(device_t type, const char *node);
// grey-area: the virtual device named name ("virtual", "16n"), or NULL
extern union dev *dev_list_get_virtual(const char *name);
