"""Listening to your own messages from a desk phone.

The message light tells a person they have voicemail; this is what happens
when they act on it. Dial *97 and the switch says how many new messages there
are and plays them.

Why this is built here rather than in the switch's own scripting: the switch
already carries a voicemail menu (`read-voicemail.lua`), and it has never been
able to run. It calls `getVoicemail()`, which builds a URL from a variable
named `fs_get_voicemail` that is defined nowhere on the box, and it reads its
prompts from a directory that does not exist inside the container. It also
asks for messages by COMPANY, so it would have played every colleague's
messages to whoever dialled in. None of that is worth repairing.

The messages themselves are ordinary files on a disk the switch can already
see, and since `vm_target_extension` was added the database can finally say
whose they are - so the whole feature is a list, a few prompts and a playback.

One honest limitation: a message is marked read when the menu is built, not as
each one finishes playing. Marking it at the right moment would need the
switch to call back per message, and the modules that would let it do that are
not loaded. So hanging up halfway means the rest count as read; they are still
in the web app, and nothing is deleted.
"""

import re

PROMPTS = "/etc/freeswitch/sounds/en/us/callie/voicemail/8000/"
STORE = "/opt/call-recordings/storage/voicemail/default/"

# A recording name comes out of the call record and is turned into a path on
# disk, so it is allowed to be a plain file name and nothing else. Without this
# a name carrying "../" would read any file the switch can reach and play it
# down the phone.
SAFE_FILE = re.compile(r'^[A-Za-z0-9._-]+\.(wav|mp3)$')
SAFE_UUID = re.compile(r'^[A-Za-z0-9-]{8,64}$')

UNREAD_SQL = (
    "SELECT id, recording_file FROM `%s`.call_history "
    "WHERE is_voicemail = 1 AND seen_at IS NULL AND vm_target_extension = %%s "
    "AND recording_file IS NOT NULL AND recording_file <> '' "
    "ORDER BY id ASC LIMIT %%s"
)


def unread_messages(conn, db_name, extension, limit=20, log=None):
    """This person's unread messages, oldest first, as (id, file name).

    Oldest first because that is the order a person expects to hear them in,
    and the same order the count was built from. Returns [] on any failure:
    the caller then says "no new messages", which is wrong but harmless, where
    an exception would drop a live call.
    """
    ext = str(extension or "").strip()
    name = str(db_name or "").strip()
    if not ext or not name or not name.replace("_", "").isalnum():
        return []
    try:
        with conn.cursor() as cur:
            cur.execute(UNREAD_SQL % name, (ext, int(limit)))
            rows = cur.fetchall() or []
    except Exception as e:
        if log:
            log("warn", "could not list voicemail: %s" % e, extension=ext, db=name)
        return []
    out = []
    for row in rows:
        mid = row["id"] if isinstance(row, dict) else row[0]
        f = str((row["recording_file"] if isinstance(row, dict) else row[1]) or "").strip()
        if SAFE_FILE.match(f):
            out.append((int(mid), f))
        elif log:
            log("warn", "voicemail recording name refused", file=f[:64], extension=ext)
    return out


def message_path(company_uuid, recording_file, store=STORE):
    """Where the switch will find that recording, or "" when the name is not
    one we are willing to turn into a path."""
    company = str(company_uuid or "").strip()
    f = str(recording_file or "").strip()
    if not SAFE_UUID.match(company) or not SAFE_FILE.match(f):
        return ""
    return "%s%s/%s" % (store, company, f)


def _count_phrase(count, prompts):
    """"You have <n> new message(s)" - the count spoken, not spelled, because
    a phone's screen is not where a person is looking when they dial in."""
    return [
        {"application": "playback", "data": prompts + "vm-you_have.wav"},
        {"application": "say", "data": "en number pronounced %d" % count},
        {"application": "playback", "data": prompts + "vm-new.wav"},
        {"application": "playback",
         "data": prompts + ("vm-message.wav" if count == 1 else "vm-messages.wav")},
    ]


def inbox_actions(company_uuid, messages, prompts=PROMPTS, store=STORE):
    """The whole call: answer, say how many, play them, say goodbye.

    A message whose file cannot be turned into a safe path is left out of the
    playback but still counted, because the person is owed a truthful count of
    what is waiting for them even when one recording cannot be reached.
    """
    paths = [message_path(company_uuid, f, store) for _, f in messages]
    actions = [
        {"application": "answer", "data": ""},
        {"application": "sleep", "data": "700"},
    ] + _count_phrase(len(messages), prompts)
    for index, path in enumerate(paths, start=1):
        if not path:
            continue
        actions.append({"application": "playback", "data": prompts + "vm-message_number.wav"})
        actions.append({"application": "say", "data": "en number pronounced %d" % index})
        actions.append({"application": "playback", "data": path})
        actions.append({"application": "sleep", "data": "400"})
    if messages:
        actions.append({"application": "playback", "data": prompts + "vm-no_more_messages.wav"})
    actions.append({"application": "playback", "data": prompts + "vm-goodbye.wav"})
    actions.append({"application": "hangup", "data": "NORMAL_CLEARING"})
    return actions


def mark_seen(conn, db_name, message_ids, log=None):
    """Mark these messages read, so the light goes out. Returns how many rows
    changed, or 0 when it could not be done - a light left on is a great deal
    better than a message quietly marked read that nobody played."""
    name = str(db_name or "").strip()
    ids = [int(i) for i in (message_ids or [])]
    if not ids or not name or not name.replace("_", "").isalnum():
        return 0
    marks = ",".join(["%s"] * len(ids))
    try:
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE `%s`.call_history SET seen_at = NOW() "
                "WHERE id IN (%s) AND is_voicemail = 1 AND seen_at IS NULL" % (name, marks),
                tuple(ids))
            return cur.rowcount
    except Exception as e:
        if log:
            log("warn", "could not mark voicemail read: %s" % e, db=name, count=len(ids))
        return 0
