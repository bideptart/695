-- campaign-amd.lua
-- Answering-machine handling for a server-placed campaign call. Runs on the
-- customer's leg right after it answers, before the queue rings an agent.
--
-- How a machine is told from a person, with nothing but the switch's own
-- energy detector: a person answers with a short "Hello?" and then waits; a
-- machine plays a greeting that keeps going. So: listen for speech, then for
-- the silence after it. Silence soon after the first speech = person. Speech
-- still running when the time is up = machine. Nothing heard at all = treat
-- as a person (the rule for uncertain cases: never hang up on a human).
--
-- Channel variables read (set on the originate by esl-manager):
--   mcm_amd_enabled   "1" to run; anything else returns at once
--   mcm_amd_action    HANGUP | VOICEMAIL     what to do with a machine
--   mcm_amd_media     local path of the message to leave (VOICEMAIL only)
--   mcm_amd_mode      basic (default) | improved   which detector runs; see
--                     "improved mode" below
-- Channel variables left for the outcome record:
--   mcm_amd_result    HUMAN | MACHINE | UNSURE
--   mcm_amd_message   "left" when a message was played to the machine
--
-- A machine leg ends here (hangup). A person's leg returns to the dialplan,
-- which carries on into the queue.

local function var(name, default)
    local v = session:getVariable(name)
    if v == nil or v == "" then return default end
    return v
end

local function log(level, msg)
    freeswitch.consoleLog(level, "[campaign-amd] " .. msg .. "\n")
end

if not session:ready() then return end
if var("mcm_amd_enabled", "0") ~= "1" then return end

local action = string.upper(var("mcm_amd_action", "HANGUP"))
local media = var("mcm_amd_media", "")
local contact = var("sip_h_X-ContactNumber", var("destination_number", "?"))

-- Tunables. Frames are 20 ms.
--   silence threshold 300: below this energy counts as quiet on a PSTN leg
--   listen 12 frames (240 ms) of sound before we believe speech started
--   silence 25 frames (500 ms) of quiet after speech = the greeting ended
--   3500 ms overall: a person's greeting is over well inside this
local SILENCE_THRESH = tonumber(var("mcm_amd_silence_thresh", "300"))
local LISTEN_HITS = tonumber(var("mcm_amd_listen_hits", "12"))
local SILENCE_HITS = tonumber(var("mcm_amd_silence_hits", "25"))
local TOTAL_MS = tonumber(var("mcm_amd_total_ms", "3500"))
local BEEP_WAIT_MS = tonumber(var("mcm_amd_beep_wait_ms", "12000"))

-- Improved mode (opt-in per campaign: answering_detection_machine.mode =
-- "improved"; the event manager exports it as mcm_amd_mode). The basic branch
-- further down is today's detector, untouched. Improved adds:
--   * a beep/tone detector from the first moment (mod_avmd; the core tone
--     detector on two common beep pitches when avmd is not loaded): a beep
--     is a machine, whatever the energy said;
--   * a window of up to 5 s (mcm_amd_total_ms_improved) instead of 3.5 s,
--     so a person's long greeting is not cut off as a machine;
--   * an early exit: once somebody has spoken and the line then stays quiet
--     for mcm_amd_confirm_ms (1.2 s), that is a person waiting for a reply;
--   * a greeting that keeps going is a machine: one burst over
--     mcm_amd_long_speech_ms (3.5 s; pauses under SILENCE_HITS frames do
--     not end a burst), or speech still running when the window ends;
--   * nothing heard at all = UNSURE = a person.
-- Limits (measured against nothing yet - see the package HANDOVER): a person
-- who reads a greeting longer than 3.5 s without a pause is still called a
-- machine; a machine whose beep comes more than 1.2 s after its greeting
-- ends is still called a person. Only a beep is certain.
local MODE = string.lower(var("mcm_amd_mode", "basic"))
local beep_heard = false

local function improved_classify()
    local api = freeswitch.API()
    local function now_ms()
        local micro = tonumber(api:executeString("strmicroepoch"))
        if micro then return math.floor(micro / 1000) end
        return os.time() * 1000
    end
    local TOTAL = tonumber(var("mcm_amd_total_ms_improved", "5000"))
    local CONFIRM = tonumber(var("mcm_amd_confirm_ms", "1200"))
    local LONG_SPEECH = tonumber(var("mcm_amd_long_speech_ms", "3500"))

    session:setVariable("avmd_detect", "false")
    session:setVariable("mcm_amd_beep", "")
    local have_avmd = tostring(api:executeString("module_exists mod_avmd")):find("true") ~= nil
    if have_avmd then
        -- We placed this call, so the far end is on the READ side: an
        -- "outbound_channel" to mod_avmd (the other way round it refuses).
        session:execute("avmd_start", "outbound_channel=1,inbound_channel=0,detectors_n=2,fast_math=0")
    else
        -- No beep module: the core tone detector on the two commonest beep
        -- pitches; a hit sets mcm_amd_beep to the pitch heard.
        for _, hz in ipairs({ 1000, 1400 }) do
            session:execute("tone_detect", string.format("mcm_beep_%d %d r +%d set mcm_amd_beep=%d 1", hz, hz, TOTAL, hz))
        end
    end
    local function beeped()
        return string.upper(var("avmd_detect", "false")) == "TRUE" or var("mcm_amd_beep", "") ~= ""
    end

    local deadline = now_ms() + TOTAL
    local speech_ms, bursts = 0, 0
    local heard_any = false         -- somebody has spoken: every later window is a short one
    local talking = false           -- the last window closed with speech still running
    local verdict, why = nil, ""
    while session:ready() do
        local left = deadline - now_ms()
        if left <= 0 then break end
        local window = heard_any and math.min(left, CONFIRM) or left
        session:setVariable("wait_for_silence_timeout", "")
        session:setVariable("wait_for_silence_listenhits", "")
        session:execute("wait_for_silence", string.format("%d %d %d %d", SILENCE_THRESH, SILENCE_HITS, LISTEN_HITS, window))
        if not session:ready() then break end
        local window_over = var("wait_for_silence_timeout", "false") == "true"
        -- wait_for_silence counts every 20 ms frame with sound in it, so the
        -- count is the speech heard in this window, whatever quiet came first.
        local hits = tonumber(var("wait_for_silence_listenhits", "0")) or 0
        if beeped() then
            verdict, why = "MACHINE", "beep"
            break
        end
        if hits >= LISTEN_HITS then
            if not talking then bursts = bursts + 1 end
            speech_ms = speech_ms + hits * 20
            heard_any = true
            talking = window_over
            if speech_ms >= LONG_SPEECH then
                verdict, why = "MACHINE", string.format("greeting %d ms", speech_ms)
                break
            end
        elseif heard_any then
            verdict, why = "HUMAN", string.format("spoke %d ms then waited", speech_ms)
            break
        elseif window_over then
            break                          -- nothing heard in the whole window
        end
    end
    if have_avmd then session:execute("avmd_stop") end
    beep_heard = beeped()
    if not verdict then
        if talking then
            verdict, why = "MACHINE", string.format("still talking at %d ms", TOTAL)
        elseif speech_ms > 0 then
            verdict, why = "HUMAN", string.format("spoke %d ms, window ended", speech_ms)
        else
            verdict, why = "UNSURE", "nothing heard"
        end
    end
    return verdict, why, bursts, speech_ms
end

local result, timed_out, heard
if MODE == "improved" then
    local why, bursts, speech_ms
    result, why, bursts, speech_ms = improved_classify()
    if not session:ready() then return end
    timed_out, heard = false, bursts
    session:setVariable("mcm_amd_result", result)
    session:setVariable("mcm_amd_mode_used", "improved")
    session:setVariable("mcm_amd_why", why)
    log("info", string.format("%s: result=%s mode=improved bursts=%d speech_ms=%d beep=%s why=%s action=%s", contact, result, bursts, speech_ms, tostring(beep_heard), why, action))
else
session:setVariable("wait_for_silence_timeout", "")
session:setVariable("wait_for_silence_listenhits", "")
local started = os.time()
session:execute("wait_for_silence", string.format("%d %d %d %d", SILENCE_THRESH, SILENCE_HITS, LISTEN_HITS, TOTAL_MS))
if not session:ready() then return end

timed_out = var("wait_for_silence_timeout", "false") == "true"
heard = tonumber(var("wait_for_silence_listenhits", "0")) or 0

if timed_out and heard >= LISTEN_HITS then
    result = "MACHINE"      -- still talking when the time ran out
elseif not timed_out and heard >= LISTEN_HITS then
    result = "HUMAN"        -- spoke briefly, then went quiet
else
    result = "UNSURE"       -- nothing heard: give the person the benefit
end
session:setVariable("mcm_amd_result", result)
log("info", string.format("%s: result=%s heard=%d timed_out=%s action=%s", contact, result, heard, tostring(timed_out), action))
end

if result ~= "MACHINE" then return end

if action == "VOICEMAIL" and media ~= "" and beep_heard then
    -- Improved mode heard the beep while it was classifying: the machine is
    -- recording already, so the message goes down now.
    if session:ready() then
        session:sleep(300)
        log("info", string.format("%s: leaving message %s (beep heard while classifying)", contact, media))
        session:streamFile(media)
        session:setVariable("mcm_amd_message", "left")
    end
elseif action == "VOICEMAIL" and media ~= "" then
    -- Leave the message once the machine has stopped talking. Two signals,
    -- either one is enough:
    --   the beep detector (mod_avmd), running in the background, or
    --   1.5 s of quiet after the greeting (measured on a test box the beep
    --   itself went unheard by avmd, while the quiet after it is unmistakable:
    --   greeting pauses were about 1 s, the post-beep silence unbroken).
    -- Capped at BEEP_WAIT_MS so a machine that never goes quiet does not hold
    -- the line.
    session:setVariable("avmd_detect", "false")
    -- We placed this call, so the far end is on the READ side: that is an
    -- "outbound_channel" to mod_avmd. (The other way round it refuses to
    -- start: "Can't set direction for channel".)
    session:execute("avmd_start", "outbound_channel=1,inbound_channel=0,detectors_n=2,fast_math=0")
    local QUIET_HITS = tonumber(var("mcm_amd_quiet_hits", "75"))   -- frames of 20 ms
    session:setVariable("wait_for_silence_timeout", "")
    session:execute("wait_for_silence", string.format("%d %d 0 %d", SILENCE_THRESH, QUIET_HITS, BEEP_WAIT_MS))
    local beeped = var("avmd_detect", "false") == "true" or var("avmd_detect", "") == "TRUE"
    local went_quiet = var("wait_for_silence_timeout", "false") ~= "true"
    session:execute("avmd_stop")
    if session:ready() then
        session:sleep(300)
        log("info", string.format("%s: leaving message %s (beep=%s quiet=%s)", contact, media, tostring(beeped), tostring(went_quiet)))
        session:streamFile(media)
        session:setVariable("mcm_amd_message", "left")
    end
end

if session:ready() then
    session:hangup("NORMAL_CLEARING")
end
