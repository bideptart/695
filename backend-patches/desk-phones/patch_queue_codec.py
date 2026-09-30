p="/etc/freeswitch/scripts/callcenter-queue.lua"; s=open(p).read()
old='''    if leg ~= "" then
      legs[#legs + 1] = string.format("[%s]%s", queue_headers, leg)
    end'''
new='''    if leg ~= "" then
      -- A desk phone speaks G.711 (and sometimes opus). A browser caller already
      -- on opus would otherwise be passed through as opus-only and the phone
      -- answers 488. Browser legs (_web) keep the plain header block.
      local hdrs = queue_headers
      if not leg:find("_web@", 1, true) then
        hdrs = "absolute_codec_string=^^:PCMA:PCMU:opus," .. queue_headers
      end
      legs[#legs + 1] = string.format("[%s]%s", hdrs, leg)
    end'''
assert s.count(old) == 1, "anchor not found once"
s = s.replace(old, new); open(p, "w").write(s); print("patched")
