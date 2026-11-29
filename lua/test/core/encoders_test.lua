-- lua/test/core/encoders_test.lua
-- grey-area: unit tests for the fourth encoder slot. norns has three knobs and core's
-- encoders kept three slots; the Fates (fates-project/norns) has four, and its encoders.lua
-- keeps four, so a script written for a Fates can turn enc(4). Before that change a fourth
-- encoder did not merely do nothing: process_with_accel added to encoders.tick[4], which was
-- nil, and raised on the first detent. These check the slot, its script-side accel and sens,
-- and that 1-3 are untouched.

local luaunit = require('lib/test/luaunit')

-- the globals core/encoders.lua expects: norns.none at load, screen.ping on each detent,
-- _menu.mode to tell whether the menu has the encoders, and _norns.get_time for util.time
local function load()
  norns = { none = function() end }
  _norns = {
    get_time = function()
      return 0, 0
    end,
  }
  screen = { ping = function() end }
  _menu = { mode = false }
  package.loaded['util'] = nil
  package.loaded['core/encoders'] = nil
  local encoders = require('core/encoders')
  norns.encoders = encoders -- norns.lua's line, which norns.enc.* calls through
  return encoders
end

-- a callback that keeps what it was told
local function record(encoders)
  local seen = {}
  encoders.callback = function(n, d)
    seen[#seen + 1] = { n, d }
  end
  return seen
end

TestEncodersFourth = {}

function TestEncodersFourth.setUp()
  saved = {
    norns = norns,
    norns_none = norns and norns.none,
    _norns = _norns,
    screen = screen,
    _menu = _menu,
    util = package.loaded['util'],
    encoders = package.loaded['core/encoders'],
  }
end

function TestEncodersFourth.tearDown()
  norns = saved.norns
  _norns = saved._norns
  screen = saved.screen
  _menu = saved._menu
  package.loaded['util'] = saved.util
  package.loaded['core/encoders'] = saved.encoders
end

function TestEncodersFourth.test_every_table_has_a_fourth_slot()
  local encoders = load()
  luaunit.assertEquals(#encoders.tick, 4)
  luaunit.assertEquals(#encoders.accel, 4)
  luaunit.assertEquals(#encoders.sens, 4)
  luaunit.assertEquals(#encoders.time, 4)
end

function TestEncodersFourth.test_a_detent_on_four_reaches_the_script()
  local encoders = load()
  local seen = record(encoders)
  encoders.set_accel(4, false)
  encoders.set_sens(4, 1)
  encoders.process_with_accel(4, 1)
  encoders.process_with_accel(4, -1)
  luaunit.assertEquals(seen, { { 4, 1 }, { 4, -1 } })
end

function TestEncodersFourth.test_four_has_its_own_sensitivity()
  local encoders = load()
  local seen = record(encoders)
  encoders.set_accel(4, false)
  encoders.set_sens(4, 3)
  encoders.process_with_accel(4, 1)
  encoders.process_with_accel(4, 1)
  luaunit.assertEquals(seen, {}) -- two detents of three
  encoders.process_with_accel(4, 1)
  luaunit.assertEquals(seen, { { 4, 1 } })
  luaunit.assertEquals(encoders.tick[4], 0)
end

function TestEncodersFourth.test_set_all_includes_four()
  local encoders = load()
  encoders.set_accel(4, true)
  encoders.set_sens(4, 2)
  encoders.set_accel(0, false)
  encoders.set_sens(0, 5)
  luaunit.assertEquals(encoders.accel[4], false)
  luaunit.assertEquals(encoders.sens[4], 5)
  luaunit.assertEquals(encoders.tick[4], 0)
end

function TestEncodersFourth.test_script_side_sens_and_accel_cover_four()
  local encoders = load()
  norns.enc.sens(4, 2)
  norns.enc.accel(4, false)
  luaunit.assertEquals(encoders.sens[4], 2)
  luaunit.assertEquals(encoders.accel[4], false)
  -- what a script's init does after the menu has had the encoders
  norns.enc.sens(3, 4)
  norns.enc.resume()
  luaunit.assertEquals(encoders.sens[4], 2)
  luaunit.assertEquals(encoders.accel[4], false)
  luaunit.assertEquals(encoders.sens[3], 4)
end

function TestEncodersFourth.test_set_all_on_the_script_side_covers_four()
  local encoders = load()
  norns.enc.sens(0, 8)
  norns.enc.accel(0, false)
  norns.enc.resume()
  for n = 1, 4 do
    luaunit.assertEquals(encoders.sens[n], 8)
    luaunit.assertEquals(encoders.accel[n], false)
  end
end

function TestEncodersFourth.test_one_to_three_are_as_they_were()
  local encoders = load()
  local seen = record(encoders)
  for n = 1, 3 do
    encoders.set_accel(n, false)
    encoders.set_sens(n, 1)
    encoders.process_with_accel(n, n == 2 and -1 or 1)
  end
  luaunit.assertEquals(seen, { { 1, 1 }, { 2, -1 }, { 3, 1 } })
end
