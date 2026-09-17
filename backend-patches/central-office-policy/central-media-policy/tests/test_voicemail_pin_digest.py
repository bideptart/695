#!/usr/bin/env python3
import hashlib
import importlib.util
import os
import pathlib

SOURCE = pathlib.Path(
    os.environ.get(
        "DIALPLAN_SOURCE",
        str(pathlib.Path(__file__).parents[1] / "fs-xml-api" / "dialplan_service.py"),
    )
)
spec = importlib.util.spec_from_file_location("dialplan_candidate", SOURCE)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

pepper = "test-pepper-that-is-longer-than-thirty-two-characters"
pepper_file = pathlib.Path("/tmp/voicemail-pin-test-pepper")
pepper_file.write_text(pepper, encoding="utf-8")
module.VOICEMAIL_PIN_PEPPER_FILE = str(pepper_file)

module.user_policy_record = lambda *_args, **_kwargs: {
    "settings": {"voicemail_pin": {"value": "4826"}}
}
digest, state = module.voicemail_pin_digest("company", "user")
assert state == "configured"
assert digest == hashlib.md5(f"{pepper}:4826".encode()).hexdigest()

module.user_policy_record = lambda *_args, **_kwargs: {"settings": {"voicemail_pin": {}}}
assert module.voicemail_pin_digest("company", "user") == (None, "not-configured")

module.user_policy_record = lambda *_args, **_kwargs: {
    "settings": {"voicemail_pin": {"value": "12ab"}}
}
assert module.voicemail_pin_digest("company", "user") == (None, "invalid-format")

pepper_file.unlink()
print("voicemail PIN digest assertions: 5 passed")
