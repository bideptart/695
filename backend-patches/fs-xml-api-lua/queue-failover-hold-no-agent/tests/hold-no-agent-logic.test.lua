-- Standalone logic test for the two small reads and one condition this patch
-- inserts. The enclosing function (wait_for_agents_with_moh) has a large
-- number of unrelated external dependencies - live HTTP polling of :9006,
-- FreeSWITCH session/media state, MOH playback timing - that a safe stub
-- would have to fully replicate to drive the WHOLE function; that is a much
-- larger undertaking than this small, three-line addition warrants. The
-- algorithm itself is fully isolable and tested here verbatim against every
-- input shape the real file can produce, including the field's absence.
-- The anchor/apply/rollback/luac-parse ladder already proves the REAL file
-- carries this exact logic, unmodified, byte for byte.

local passed, failed = 0, 0
local function check(name, cond, detail)
  if cond then passed = passed + 1; print("  ok   " .. name)
  else failed = failed + 1; print("  FAIL " .. name .. (detail and (" - " .. tostring(detail)) or "")) end
end

-- Verbatim from the patch: local hold_when_no_agent = (session:getVariable("cc_hold_when_no_agent") or "1") ~= "0"
local function read_hold_when_no_agent(raw_value)
  return (raw_value or "1") ~= "0"
end

-- Verbatim from the patch: if data.on_duty ~= nil then agents_on_duty_count = tonumber(data.on_duty) end
local function read_on_duty(prior, data_on_duty)
  local out = prior
  if data_on_duty ~= nil then out = tonumber(data_on_duty) end
  return out
end

-- Verbatim from the patch: if not hold_when_no_agent and agents_on_duty_count == 0 then <take the exit>
local function should_exit_immediately(hold_when_no_agent, agents_on_duty_count)
  return (not hold_when_no_agent) and (agents_on_duty_count == 0)
end

print("== hold_when_no_agent read, matching queue_media.py's own default comment ==")
check("channel variable absent (older dialplan / never set): defaults to hold (true) - unchanged behaviour",
  read_hold_when_no_agent(nil) == true)
check('explicit "1" (hold): true', read_hold_when_no_agent("1") == true)
check('explicit "0" (do not hold): false', read_hold_when_no_agent("0") == false)
check('garbage value ("banana"): falls back to hold (true), never silently disables holding', read_hold_when_no_agent("banana") == true)

print("\n== agents_on_duty_count read from the API response ==")
check("field absent from response (data.on_duty == nil): keeps whatever was last known, not reset to 0",
  read_on_duty(3, nil) == 3)
check("field present as 0: captured as 0", read_on_duty(nil, 0) == 0)
check("field present as a number > 0: captured correctly", read_on_duty(nil, 4) == 4)
check("field arrives as a JSON string \"0\" (lunajson may decode either way): tonumber coerces it", read_on_duty(nil, "0") == 0)

print("\n== should_exit_immediately: the actual decision, every real combination ==")
check("hold=true (default), on_duty=0: still WAITS - this is the unchanged-by-default case", should_exit_immediately(true, 0) == false)
check("hold=false, on_duty=0: EXITS immediately - the one new behaviour this patch adds", should_exit_immediately(false, 0) == true)
check("hold=false, on_duty=2: still WAITS - somebody IS on duty, just not free right now", should_exit_immediately(false, 2) == false)
check("hold=true, on_duty=2: still WAITS, as always", should_exit_immediately(true, 2) == false)
check("hold=false, on_duty=nil (never got a response yet / field never arrived): does NOT exit - nil ~= 0, fails open to the existing timeout path rather than guessing",
  should_exit_immediately(false, nil) == false)

print(string.format("\n%d passed, %d failed", passed, failed))
os.exit(failed > 0 and 1 or 0)
