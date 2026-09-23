#!/usr/bin/env python3
import base64
import hashlib
import hmac
import importlib.util
import json
import os
import time
import unittest
from unittest.mock import patch


HERE = os.path.dirname(__file__)
MODULE_PATH = os.environ.get(
    "RECORDING_CONTROL_MODULE",
    os.path.join(HERE, "..", "recording_control.py"),
)
SPEC = importlib.util.spec_from_file_location("recording_control", MODULE_PATH)
recording = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(recording)


def token(payload, secret="test-secret"):
    def enc(value):
        raw = json.dumps(value, separators=(",", ":")).encode()
        return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()

    head = enc({"alg": "HS256", "typ": "JWT"})
    body = enc(payload)
    sig = hmac.new(secret.encode(), (head + "." + body).encode(), hashlib.sha256).digest()
    return head + "." + body + "." + base64.urlsafe_b64encode(sig).rstrip(b"=").decode()


class RecordingControlTest(unittest.TestCase):
    def setUp(self):
        self.env_patch = patch.object(
            recording,
            "read_env",
            side_effect=lambda key: "test-secret" if key == "JWT_SECRET" else "",
        )
        self.env_patch.start()

    def tearDown(self):
        self.env_patch.stop()

    def test_jwt_signature_and_expiry_are_checked(self):
        good = token({"uuid": "person", "exp": time.time() + 60})
        expired = token({"uuid": "person", "exp": time.time() - 1})
        self.assertEqual(recording.verify_jwt(good)["uuid"], "person")
        self.assertIsNone(recording.verify_jwt(expired))
        self.assertIsNone(recording.verify_jwt(good + "tampered"))

    def test_exact_user_and_company_own_outbound_channel(self):
        user = {"uuid": "person", "company_uuid": "tenant", "extension": "1000"}
        call = {
            "uuid": "00000000-0000-0000-0000-000000000001",
            "company_uuid": "tenant",
            "user_uuid": "person",
            "sip_from_user": "1000",
        }
        self.assertTrue(recording.user_owns_call(user, call))
        self.assertFalse(recording.user_owns_call(dict(user, uuid="other"), call))
        self.assertFalse(recording.user_owns_call(dict(user, company_uuid="other"), call))

    def test_extension_fallback_is_tenant_scoped_and_fail_closed(self):
        user = {"uuid": "person", "company_uuid": "tenant", "extension": "1000"}
        inbound = {
            "uuid": "00000000-0000-0000-0000-000000000001",
            "company_uuid": "tenant",
            "user_uuid": "",
            "agent_extension": "1000_web",
        }
        self.assertTrue(recording.user_owns_call(user, inbound))
        self.assertFalse(recording.user_owns_call(dict(user, extension="2000"), inbound))
        self.assertFalse(recording.user_owns_call(dict(user, company_uuid="other"), inbound))
        self.assertFalse(recording.user_owns_call(user, dict(inbound, company_uuid="")))
        spoofed = dict(inbound, agent_extension="", caller_id_number="1000")
        self.assertFalse(recording.user_owns_call(user, spoofed))

    def test_status_distinguishes_company_lock_from_on_demand(self):
        with patch.object(recording, "fs_script", return_value="RFT=true\nOD=_undef_\n"):
            self.assertEqual(recording.call_status("u"), {"recording": True, "locked": True})
        with patch.object(recording, "fs_script", return_value="RFT=true\nOD=true\n"):
            self.assertEqual(recording.call_status("u"), {"recording": True, "locked": False})
        with patch.object(recording, "fs_script", return_value="RFT=false\nOD=_undef_\n"):
            self.assertEqual(recording.call_status("u"), {"recording": False, "locked": False})

    def test_status_rejects_switch_errors_in_flag_output(self):
        with patch.object(
            recording,
            "fs_script",
            return_value="RFT=-ERR No such channel!\nOD=-ERR No such channel!\n",
        ):
            with self.assertRaises(recording.SwitchUnavailable):
                recording.call_status("u")

    def test_failed_stop_with_invalid_status_never_reports_recording_off(self):
        with patch.object(recording, "fs_x", return_value="-ERR stop failed\n"), patch.object(
            recording,
            "fs_script",
            return_value="RFT=-ERR No such channel!\nOD=-ERR No such channel!\n",
        ):
            with self.assertRaises(recording.SwitchUnavailable):
                recording.stop_recording("00000000-0000-0000-0000-000000000001")

    def test_manual_start_requires_switch_command_success_before_flags(self):
        commands = []

        def fake_x(command):
            commands.append(command)
            if command.startswith("uuid_setvar"):
                return "+OK\n"
            if command.startswith("uuid_record"):
                return "-ERR recording failed\n"
            return "+OK\n"

        with patch.object(recording, "fs_x", side_effect=fake_x):
            result = recording.start_recording(
                "00000000-0000-0000-0000-000000000001",
                "00000000-0000-0000-0000-000000000099",
            )
        self.assertFalse(result["record_command_confirmed"])
        self.assertFalse(result["recording"])
        self.assertFalse(any("ondemand_recording true" in command for command in commands))

    def test_manual_start_sets_flags_only_after_switch_confirms(self):
        commands = []

        def fake_x(command):
            commands.append(command)
            return "+OK\n"

        with patch.object(recording, "fs_x", side_effect=fake_x), patch.object(
            recording,
            "fs_script",
            return_value="RFT=true\nOD=true\n",
        ):
            result = recording.start_recording(
                "00000000-0000-0000-0000-000000000001",
                "00000000-0000-0000-0000-000000000099",
            )
        self.assertTrue(result["record_command_confirmed"])
        self.assertTrue(result["recording"])
        record_index = next(i for i, command in enumerate(commands) if command.startswith("uuid_record"))
        flag_index = next(i for i, command in enumerate(commands) if "ondemand_recording true" in command)
        self.assertLess(record_index, flag_index)

    def test_manual_start_rejects_non_uuid_company_before_shell_use(self):
        with patch.object(recording, "fs_x") as fake_x:
            result = recording.start_recording(
                "00000000-0000-0000-0000-000000000001",
                "tenant'; unsafe",
            )
        self.assertFalse(result["record_command_confirmed"])
        fake_x.assert_not_called()

    def test_manual_start_failed_flag_and_failed_rollback_reports_recording(self):
        commands = []

        def fake_x(command):
            commands.append(command)
            if "ondemand_recording true" in command:
                return "-ERR flag failed\n"
            if command.startswith("uuid_record") and " stop " in command:
                return "-ERR rollback failed\n"
            return "+OK\n"

        with patch.object(recording, "fs_x", side_effect=fake_x), patch.object(
            recording,
            "fs_script",
            return_value="RFT=false\nOD=false\n",
        ):
            result = recording.start_recording(
                "00000000-0000-0000-0000-000000000001",
                "00000000-0000-0000-0000-000000000099",
            )
        self.assertFalse(result["record_command_confirmed"])
        self.assertFalse(result["rollback_confirmed"])
        self.assertTrue(result["recording"])
        self.assertTrue(any("ondemand_recording false" in command for command in commands))
        self.assertTrue(any("recording_follow_transfer false" in command for command in commands))

    def test_manual_start_failed_flag_confirmed_rollback_reports_not_recording(self):
        def fake_x(command):
            if "ondemand_recording true" in command:
                return "-ERR flag failed\n"
            return "+OK\n"

        with patch.object(recording, "fs_x", side_effect=fake_x), patch.object(
            recording,
            "fs_script",
            return_value="RFT=false\nOD=false\n",
        ):
            result = recording.start_recording(
                "00000000-0000-0000-0000-000000000001",
                "00000000-0000-0000-0000-000000000099",
            )
        self.assertFalse(result["record_command_confirmed"])
        self.assertTrue(result["rollback_confirmed"])
        self.assertFalse(result["recording"])

    def test_manual_stop_clears_flags_only_after_switch_confirms(self):
        commands = []

        def fake_x(command):
            commands.append(command)
            return "+OK\n"

        with patch.object(recording, "fs_x", side_effect=fake_x), patch.object(
            recording,
            "fs_script",
            return_value="RFT=false\nOD=false\n",
        ):
            result = recording.stop_recording("00000000-0000-0000-0000-000000000001")
        self.assertTrue(result["stopped"])
        self.assertTrue(result["record_command_confirmed"])
        self.assertTrue(any("ondemand_recording false" in command for command in commands))
        self.assertTrue(any("recording_follow_transfer false" in command for command in commands))

    def test_manual_stop_failure_keeps_flags(self):
        commands = []

        def fake_x(command):
            commands.append(command)
            return "-ERR recording stop failed\n"

        with patch.object(recording, "fs_x", side_effect=fake_x), patch.object(
            recording,
            "fs_script",
            return_value="RFT=true\nOD=true\n",
        ):
            result = recording.stop_recording("00000000-0000-0000-0000-000000000001")
        self.assertFalse(result["stopped"])
        self.assertFalse(result["record_command_confirmed"])
        self.assertFalse(any("ondemand_recording false" in command for command in commands))

    def test_hangup_is_confirmed_by_channel_absence(self):
        second = "00000000-0000-0000-0000-000000000002"
        replies = iter(["+OK\n", "+OK\n", "false\n", "false\n"])
        with patch.object(recording, "fs_x", side_effect=lambda _command: next(replies)):
            result = recording.hangup_call({
                "uuid": "00000000-0000-0000-0000-000000000001",
                "signal_bond": second,
            })
        self.assertTrue(result["ended"])
        self.assertEqual(len(result["switch_replies"]), 2)

    def test_hangup_unknown_switch_response_fails_closed(self):
        with patch.object(recording, "fs_x", return_value=""):
            with self.assertRaises(recording.SwitchUnavailable):
                recording.hangup_call("00000000-0000-0000-0000-000000000001")

    def test_find_call_distinguishes_switch_failure_from_no_call(self):
        with patch.object(recording, "fs_x", return_value=""):
            with self.assertRaises(recording.SwitchUnavailable):
                recording.find_call("call-id")
        with patch.object(recording, "fs_x", return_value=json.dumps({"rows": []})):
            self.assertIsNone(recording.find_call("call-id"))

    def test_supplied_channel_uuid_never_falls_back_to_reused_sip_call_id(self):
        surviving_uuid = "00000000-0000-0000-0000-000000000002"
        gone_uuid = "00000000-0000-0000-0000-000000000001"
        rows = json.dumps({"rows": [{"uuid": surviving_uuid}]})
        metadata = (
            surviving_uuid
            + "|call-id|tenant|other-person|2000|_undef_|_undef_|_undef_\n"
        )
        with patch.object(recording, "fs_x", return_value=rows), patch.object(
            recording,
            "fs_script",
            return_value=metadata,
        ):
            self.assertIsNone(recording.find_call("call-id", [gone_uuid]))


if __name__ == "__main__":
    unittest.main()
