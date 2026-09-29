#!/usr/bin/env python3
"""D12, API side - a NEW predictive campaign cannot be created without the no-agent message.

Dist patch for the live campaign-api bundle. The wizard already refuses it; the
API knew nothing about the message at all, so a direct call could still create a
predictive campaign that answers a person with silence. Creation only - the same
line the wizard draws - because all 23 predictive campaigns on 181 predate the
rule and refusing every update would lock their owners out of any other edit.

The message travels as settings.media.no_agent_available { enabled, value }.

    python3 patch_predictive_needs_message.py --check <bundle>
    python3 patch_predictive_needs_message.py --apply <bundle>
"""
import io, sys, time

MARK = "MCM_PREDICTIVE_NEEDS_MESSAGE"

ANCHOR = '''    settings: baseFields.settings.required(),
});
// Define schema with all fields optional (update)
'''
REPLACEMENT = '''    settings: baseFields.settings.required(),
})
    /* MCM_PREDICTIVE_NEEDS_MESSAGE: a predictive campaign can answer a person
       with no agent free; the rules require that person to hear who called
       and a number to ring back. New campaigns only. */
    .custom((value, helpers) => {
    if (String(value?.dialMethod || "").toUpperCase() !== "PREDICTIVE")
        return value;
    const message = value?.settings?.media?.no_agent_available;
    if (message?.enabled === true && String(message?.value || "").trim())
        return value;
    return helpers.message("A predictive campaign must play a message when nobody is free to take the call. Choose one on the Media step.");
});
// Define schema with all fields optional (update)
'''


def esc(text):
    return text.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")


def main(argv):
    if len(argv) != 3 or argv[1] not in ("--check", "--apply"):
        print(__doc__); return 2
    mode, path = argv[1], argv[2]
    s = io.open(path, encoding="utf-8").read()
    if MARK in s:
        print("already applied"); return 0
    n = s.count(esc(ANCHOR))
    if n != 1:
        print(f"anchor found {n} times, expected 1; not touching the file"); return 2
    if mode == "--check":
        print("check ok: anchor found once; nothing written"); return 0
    bak = f"{path}.bak-predictive-needs-message-{time.strftime('%Y%m%d-%H%M%S')}"
    io.open(bak, "w", encoding="utf-8").write(s)
    io.open(path, "w", encoding="utf-8").write(s.replace(esc(ANCHOR), esc(REPLACEMENT)))
    print(f"applied; backup: {bak}"); return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
