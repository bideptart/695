"""Which mailbox a group's unanswered call lands in, and whose greeting plays.

Installed at /opt/fs-xml-api-1.2.5/group_mailbox.py beside dialplan_service.py.

WHY THIS EXISTS
---------------
A department or a contact centre that nobody answers has, today, no mailbox of
its own. The DEPARTMENT branch of dialplan_service.py (line 5639 in the live
file, md5 390acb4386a1696ad8fb7ade24bd4449, read on 181 on 21 Sep 2026) does:

    group_after = person_after_ring_actions(group["failover"], ...)
    fallback    = group_after or after_ring

`person_after_ring_actions` deposits to `route["value"]` and plays
`person_greeting_actions(company_uuid, value)`, which goes through
`greeting_file_for` -> `person_record(company_uuid, extension)`. That is a row
in `users`. A department has no such row.

So one of two things happens today, and both are the defect C10's test 3
measures:

  * the group has a VOICEMAIL failover pointing at somebody's extension, and
    the caller hears THAT PERSON's greeting into THAT PERSON's mailbox;
  * the group has no failover, `fallback` falls back to `after_ring` - the
    NUMBER's own no-answer rule, which on most accounts is the account owner's
    mailbox - and the caller hears the owner's greeting.

AN EXTENSION IS NOT OPTIONAL
----------------------------
Measured on 181, 21 Sep 2026:

  voicemail_inbox.py:38-43  the *97 inbox keys on `vm_target_extension`
  voicemail_inbox.py:54-57  an empty extension returns [] - "no new messages"
  mwi.py:206-211            the MWI sweep excludes NULL and '' extensions
  mwi.py:44-52              sip:<ext>@<domain> is "" when either half is missing

A message deposited with no `vm_target_extension` is therefore stored and then
invisible forever: it cannot be listed, counted, lit on a lamp or played. So a
group mailbox with no extension is REFUSED here rather than half-working, and
the caller falls through to whatever the switch does today.

THE GREETING IS THE GROUP'S, AND IT IS A COPY
---------------------------------------------
§6.1: the default is "copied, not linked". The group's own recording wins; then
the office default; then the company default; then the stock prompt. A PERSON's
greeting is never consulted, at any point, for a group mailbox - that is the
control in C10's test 3.

PURE. No database, no network, no FreeSWITCH, no imports beyond the standard
library. dialplan_service.py turns the answer into actions; this decides. See
tests/group_mailbox_test.py.
"""

# The kinds of thing that can hold a mailbox and are not a person.
GROUP_KINDS = ("department", "contact_centre", "office_main_line", "number")

# Where a greeting came from, in the words the log line uses.
GREETING_SOURCES = ("group", "office", "company", "stock")


def _dict(value):
    """A dict, whatever arrived. Mirrors `_person_dict` in dialplan_service."""
    return value if isinstance(value, dict) else {}


def _text(value):
    return str(value).strip() if value is not None else ""


def _safe_file(value):
    """A plain file name, or "". Mirrors `safe_name` in dialplan_service: a name
    that could walk out of the greetings directory is not a greeting."""
    name = _text(value)
    if not name or "/" in name or "\\" in name or name.startswith("."):
        return ""
    return name


def _block_file(block):
    """The recording named by a switched-on greeting block, or "".

    The website has stored the choice two ways - `value` as the file name, or
    `value` as {label, value} - exactly as `_greeting_block_file` handles it.
    A block that is off, or names nothing usable, is "": a half-finished
    setting is not an instruction to play silence.
    """
    block = _dict(block)
    if not block.get("enabled"):
        return ""
    value = block.get("value")
    if isinstance(value, dict):
        value = value.get("value")
    return _safe_file(value)


def group_mailbox_extension(group):
    """The extension this group's messages are filed under, or "".

    The mailbox's own extension first, because a group may be given a mailbox
    extension without being dialable itself; then the group's own extension.
    """
    group = _dict(group)
    mailbox = _dict(group.get("voicemail"))
    return _safe_file(mailbox.get("extension")) or _safe_file(group.get("extension"))


def group_mailbox_enabled(group):
    """True only when somebody switched this group's mailbox on.

    Absent is OFF, deliberately. Turning voicemail on for every department on
    the platform because a key is missing would change where live calls land.
    """
    return _dict(_dict(group).get("voicemail")).get("enabled") is True


def group_greeting(group, office_greetings=None, company_greetings=None):
    """(file_name, source). The group's own, then the office's, then the
    company's, then ("", "stock"). A person's greeting is never consulted."""
    own = _block_file(_dict(_dict(group).get("voicemail")).get("greeting"))
    if own:
        return own, "group"

    office = _block_file(_first_slot(_dict(office_greetings), "voicemail"))
    if office:
        return office, "office"

    company = _block_file(_first_slot(_dict(company_greetings), "voicemail"))
    if company:
        return company, "company"

    return "", "stock"


# The Greetings tab stored the voicemail choice under three names over time.
# Same tuple as GREETING_SLOT_KEYS in dialplan_service.py:3602.
_SLOT_KEYS = {"voicemail": ("voicemail", "voicemail_greeting", "vm")}


def _first_slot(blocks, slot):
    for key in _SLOT_KEYS.get(slot, (slot,)):
        candidate = _dict(blocks.get(key))
        if candidate:
            return candidate
    return {}


def resolve_group_mailbox(group, office_greetings=None, company_greetings=None):
    """The whole decision, as a dict.

        use         True when the caller should be deposited here
        extension   what `vm_target_extension` is set to
        greeting    the file name to play, or "" for the stock prompt
        source      where that greeting came from
        problem     "" when `use` is True, otherwise why not

    `use` False means "do what the switch does today" - never "hang up".
    """
    if not group_mailbox_enabled(group):
        return {
            "use": False,
            "extension": "",
            "greeting": "",
            "source": "",
            "problem": "no mailbox on this group",
        }

    extension = group_mailbox_extension(group)
    if not extension:
        return {
            "use": False,
            "extension": "",
            "greeting": "",
            "source": "",
            # Named exactly so the log line says what an admin has to fix.
            "problem": "the mailbox has no extension, so nothing could ever read it",
        }

    greeting, source = group_greeting(group, office_greetings, company_greetings)
    return {
        "use": True,
        "extension": extension,
        "greeting": greeting,
        "source": source,
        "problem": "",
    }


def mailbox_listeners(group):
    """Who holds the LISTEN grant on this mailbox, by uuid.

    Carried here so the notification half reads the same list the screen writes.
    Configuring a mailbox and listening to it are different grants (§6.1), and
    this is the listening one.
    """
    mailbox = _dict(_dict(group).get("voicemail"))
    listeners = mailbox.get("listeners")
    if not isinstance(listeners, (list, tuple)):
        return []
    return [_text(uuid) for uuid in listeners if _text(uuid)]
