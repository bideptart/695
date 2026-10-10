--[[
  Hand a finished call recording to the host uploader.

  Run from the dialplan as a hangup hook, so there is NO session by the time
  this executes - everything it needs arrives as arguments.

      api_hangup_hook=lua upload_recording.lua <call_uuid> <company_uuid>

  WHY THIS NO LONGER UPLOADS ANYTHING (13 Sep 2026)
  -------------------------------------------------
  It used to run the three-step presigned upload itself: ask the media API for
  a URL, PUT the .wav to object storage, then POST the link to the internal
  API. On this machine that cannot work and must not be made to work:

  1. Step 2 PUTs to https://mcm-live.s3.<region>.wasabisys.com. The FreeSWITCH
     image has no /etc/ssl at all, so every HTTPS call returns nothing (curl
     exit "000"). Giving the container a CA bundle is the only way to fix that.

  2. If it were fixed, step 1 and step 2 would then succeed and step 3 would
     fail, because the address it used (the public api host, /api/internal)
     has no such route - nginx serves no /api/internal location, it 404s. The
     old code called os.remove() on a link failure. The recording would be
     uploaded to a bucket, never linked to a call, and the only copy anybody
     could still reach would be deleted. A recording nobody can find is the
     same as no recording, and then the local copy is gone too.

  3. Even a completely successful upload from here would be a regression: the
     host sweeper (/opt/recording-upload.sh, recording-upload.timer, every
     60 s) runs /opt/call-transcribe.py on the audio before it removes the
     file. A recording uploaded and deleted from in here never gets a
     transcript. Proved on this box: the 09:22 call on 13 Sep was handled by
     the sweeper and has a _transcript.json; nothing the hook uploaded ever did.

  So the division of labour is now explicit. The switch produces the file and
  says who it belongs to. The host - which has a real curl, a CA bundle, the
  retry timer and the transcription step - does every network call.

  THIS SCRIPT NEVER DELETES ANYTHING. There is no os.remove in it. A recording
  that cannot be handled costs disk, which is cheap and recoverable; a deleted
  recording is a call that was recorded and then lost, which is neither.

  What it does:
    * checks a .wav actually exists for this call
    * writes <uuid>.wav.company next to it holding the company uuid, so the
      sweeper can link the recording immediately instead of waiting for the
      CDR writer to produce a CDR it can read the company out of
    * logs one line, and returns

  Nothing here is fatal. A hangup hook that throws leaves FreeSWITCH logging a
  Lua error on every call, and a lost recording must not become a lost call.
]]

require "config"

local call_uuid = argv[1]
local company_uuid = argv[2]

local function log(level, message)
  freeswitch.consoleLog(level, "[upload_recording] " .. tostring(message) .. "\n")
end

if not call_uuid or call_uuid == "" or not company_uuid or company_uuid == "" then
  log("warning", "called without a call uuid or company uuid - nothing to do")
  return
end

local path = recording_path .. call_uuid .. ".wav"

-- Nothing was recorded for this call. The ordinary case for most calls, so it
-- is quiet rather than a warning.
local handle = io.open(path, "rb")
if not handle then
  return
end
local size = handle:seek("end")
handle:close()

-- A file this small is a header and no audio. Say so, but leave it alone: the
-- sweeper applies the same rule and is the only thing allowed to remove a file.
if not size or size < 4096 then
  log("notice", "recording for " .. call_uuid .. " is only " .. tostring(size) ..
      " bytes - left for the uploader to discard")
  return
end

-- Who it belongs to. Written to a temporary name and renamed, so the sweeper
-- can never read a half-written sidecar. The sweeper re-validates the contents
-- as a uuid before it uses them.
local sidecar = path .. ".company"
local staging = sidecar .. ".part"
local out = io.open(staging, "w")
if out then
  out:write(company_uuid)
  out:close()
  local renamed = os.rename(staging, sidecar)
  if not renamed then
    log("warning", "could not name the company file for " .. call_uuid ..
        " - the uploader will fall back to the CDR")
  end
else
  log("warning", "could not write the company file for " .. call_uuid ..
      " - the uploader will fall back to the CDR")
end

log("notice", "recording for " .. call_uuid .. " (" .. tostring(size) ..
    " bytes) left in " .. recording_path .. " for the uploader")
