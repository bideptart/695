"""A person added to a queue should be able to receive its calls.

campaign-api carries its own copy of the queue-agent schema, and it had the
same default as default-api's: status 'On Break'. Every agent row created for
a new queue was therefore born unavailable, the queue is not allowed to ring
anybody On Break, and nothing set it to Available afterwards - so a freshly
created queue could never connect a call to anyone.

Both services must agree, because whichever one happens to create the row
decides whether that queue member can ever be rung.

Going on a break stays an explicit act: presence still writes 'On Break' when
somebody goes away, and 'Logged Out' on sign-out.
"""

import io
import sys

TARGET_DEFAULT = "/var/www/prod/campaign-api/dist/src/index.js"

# The bundle is webpack eval-wrapped, so the schema appears with escaped
# newlines inside a string. Matched exactly rather than by regex, so a
# mismatch fails loudly instead of rewriting the wrong thing.
OLD_STATUS = r"status: {\n        type: String,\n        default: 'On Break'\n    }"
NEW_STATUS = r"status: {\n        type: String,\n        default: 'Available'\n    }"
OLD_STATE = r"state: {\n        type: String,\n        default: 'Idle'\n    }"
NEW_STATE = r"state: {\n        type: String,\n        default: 'Waiting'\n    }"


def main() -> None:
    target = sys.argv[1] if len(sys.argv) > 1 else TARGET_DEFAULT
    text = io.open(target, encoding="utf-8").read()

    if NEW_STATUS in text:
        raise SystemExit("already applied")

    for old, new, label in (
        (OLD_STATUS, NEW_STATUS, "status"),
        (OLD_STATE, NEW_STATE, "state"),
    ):
        count = text.count(old)
        if count != 1:
            raise SystemExit("%s anchor matched %d times, expected 1" % (label, count))
        text = text.replace(old, new)

    io.open(target, "w", encoding="utf-8").write(text)
    print("patched %s" % target)


if __name__ == "__main__":
    main()
