#!/usr/bin/env python3
"""MCM_BROWSER_LEGS_V2 - /etc/freeswitch/scripts/cc_agent_leg.lua

    python3 patch_cc_agent_leg.py <cc_agent_leg.lua> --check | --apply | --revert

Two anchored edits, each on text that must appear exactly once in the LIVE
file (version 2026-09-10); --revert gives back the file byte for byte.

  version   M.VERSION "2026-09-10" -> "2026-10-19-browser-legs-v2"
  legs      M.browser_legs: rows are kept by their FULL contact (alias
            included); only an identical string is dropped. `targeted` returns
            every row of the wanted identity; `fanout` every distinct row. A
            stored ring_contact carrying alias= is looked up first and dialled
            blind only when the switch has no rows (or cannot be asked).

Why (19 Oct 2026, inbound campaign calls to 1000): after a tab hands over or
reloads the switch holds two rows with the same sip:<token>@<token>.invalid and
different ;alias=<ip>~<port>~6. The old code kept the FIRST row, often the dead
one -> NUMBER_CHANGED (410) at once -> voicemail. The queue script already turns
each url into its own "[headers]url" leg joined by commas (simultaneous bridge),
so no change is needed there.
"""
import sys
from pathlib import Path

MARK = "MCM_BROWSER_LEGS_V2"
OLD_VERSION = 'M.VERSION = "2026-09-10"\n'
NEW_VERSION = 'M.VERSION = "2026-10-19-browser-legs-v2" -- MCM_BROWSER_LEGS_V2\n'
OLD_LEGS = '-- Which legs to dial for one browser/app login.\n--   login      "1000_web" (or "1000_mobile")\n--   realm      "1787400463485.mycountrymobile.com"\n--   api_exec   function(command) -> string   (freeswitch.API():executeString)\n--   ring_contact  optional; the tab that joined (identity or full contact)\n-- Returns legs (list of "sofia/..." strings; empty means "keep the bare\n-- user/ leg") and a word for the log: targeted | direct | fanout |\n-- fanout-missed | unregistered | lookup-failed.\nfunction M.browser_legs(login, realm, api_exec, ring_contact)\n  login, realm = trim(login), trim(realm)\n  if login == "" or realm == "" then\n    return {}, "lookup-failed"\n  end\n  local wanted = trim(ring_contact)\n  if wanted ~= "" and M.is_direct_contact(wanted) then\n    if not wanted:find("^sofia/") then\n      wanted = "sofia/internal/" .. wanted\n    end\n    return { wanted }, "direct"\n  end\n  local ok, raw = pcall(api_exec, "sofia_contact */" .. login .. "@" .. realm)\n  if not ok or type(raw) ~= "string" then\n    return {}, "lookup-failed"\n  end\n  local rows = M.split_contacts(raw)\n  if #rows == 0 then\n    return {}, "unregistered"\n  end\n  -- One leg per tab. Two rows with the same identity are the same tab (a\n  -- reconnect the switch has not expired yet); the first is kept.\n  local seen, unique = {}, {}\n  for _, url in ipairs(rows) do\n    local id = M.identity(url) or url\n    if not seen[id] then\n      seen[id] = true\n      unique[#unique + 1] = url\n    end\n  end\n  local want = M.identity(wanted)\n  if want then\n    for _, url in ipairs(unique) do\n      if M.identity(url) == want then\n        return { url }, "targeted"\n      end\n    end\n    return unique, "fanout-missed"\n  end\n  return unique, "fanout"\nend\n\n'
NEW_LEGS = '-- MCM_BROWSER_LEGS_V2 BEGIN browser-legs (19 Oct 2026)\n-- Which legs to dial for one browser/app login.\n--   login      "1000_web" (or "1000_mobile")\n--   realm      "1787400463485.mycountrymobile.com"\n--   api_exec   function(command) -> string   (freeswitch.API():executeString)\n--   ring_contact  optional; the tab that joined (identity or full contact)\n-- Returns legs (list of "sofia/..." strings; empty means "keep the bare\n-- user/ leg") and a word for the log: targeted | direct | fanout |\n-- fanout-missed | unregistered | lookup-failed.\n--\n-- Rows are told apart by their FULL contact, alias included. One browser\n-- token reconnecting (tab handed over, page reloaded) leaves two rows with the\n-- same user@host and different ;alias=<ip>~<port>~6 until the old one expires,\n-- and the old one is dead. Which of the two is alive cannot be known here, so\n-- both are returned: the bridge is simultaneous, the dead leg fails at once\n-- (NUMBER_CHANGED) and the live one rings. Only an identical string is dropped.\nlocal function distinct_rows(rows)\n  local seen, out = {}, {}\n  for _, url in ipairs(rows) do\n    if not seen[url] then\n      seen[url] = true\n      out[#out + 1] = url\n    end\n  end\n  return out\nend\n\nfunction M.browser_legs(login, realm, api_exec, ring_contact)\n  login, realm = trim(login), trim(realm)\n  if login == "" or realm == "" then\n    return {}, "lookup-failed"\n  end\n  local wanted = trim(ring_contact)\n  -- A stored contact that carries an alias is a snapshot: the alias is the\n  -- websocket connection that was open when the tab joined. Ask the switch\n  -- first, dial the stored copy only when the switch has nothing to say.\n  local direct = nil\n  if wanted ~= "" and M.is_direct_contact(wanted) then\n    direct = wanted\n    if not direct:find("^sofia/") then\n      direct = "sofia/internal/" .. direct\n    end\n  end\n  local ok, raw = pcall(api_exec, "sofia_contact */" .. login .. "@" .. realm)\n  if not ok or type(raw) ~= "string" then\n    if direct then\n      return { direct }, "direct"\n    end\n    return {}, "lookup-failed"\n  end\n  local rows = distinct_rows(M.split_contacts(raw))\n  if #rows == 0 then\n    if direct then\n      return { direct }, "direct"\n    end\n    return {}, "unregistered"\n  end\n  local want = M.identity(wanted)\n  if want then\n    local hits = {}\n    for _, url in ipairs(rows) do\n      if M.identity(url) == want then\n        hits[#hits + 1] = url\n      end\n    end\n    if #hits > 0 then\n      return hits, "targeted"\n    end\n    return rows, "fanout-missed"\n  end\n  return rows, "fanout"\nend\n-- MCM_BROWSER_LEGS_V2 END browser-legs\n\n'

def once(text, needle, what):
    n = text.count(needle)
    if n != 1:
        raise SystemExit("   anchor '%s' found %d times (want 1) - the file is not what this kit was written for" % what)

def main():
    if len(sys.argv) != 3 or sys.argv[2] not in ("--check", "--apply", "--revert"):
        print(__doc__); return 2
    path, mode = Path(sys.argv[1]), sys.argv[2]
    text = path.read_text(encoding="utf-8")
    patched = MARK in text
    if mode == "--check":
        if patched:
            print("   already patched"); return 0
        once(text, OLD_VERSION, "M.VERSION"); once(text, OLD_LEGS, "browser_legs")
        print("   anchors ok: version line + browser_legs (2 edits)"); return 0
    if mode == "--apply":
        if patched:
            print("   already patched - nothing to do"); return 0
        once(text, OLD_VERSION, "M.VERSION"); once(text, OLD_LEGS, "browser_legs")
        text = text.replace(OLD_VERSION, NEW_VERSION).replace(OLD_LEGS, NEW_LEGS)
        path.write_text(text, encoding="utf-8"); print("   2 edits applied"); return 0
    if not patched:
        print("   not patched - nothing to do"); return 0
    once(text, NEW_VERSION, "new version"); once(text, NEW_LEGS, "new browser_legs")
    text = text.replace(NEW_VERSION, OLD_VERSION).replace(NEW_LEGS, OLD_LEGS)
    path.write_text(text, encoding="utf-8"); print("   2 edits reverted"); return 0

if __name__ == "__main__":
    sys.exit(main())
