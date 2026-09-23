#!/usr/bin/env python3
import importlib.util
import os
import unittest


HERE = os.path.dirname(__file__)
MODULE_PATH = os.environ.get(
    "CONF_GUARD_PATCH_MODULE",
    os.path.join(HERE, "..", "patch_conf_member_tenant_guard.py"),
)
SPEC = importlib.util.spec_from_file_location("conf_guard_patch", MODULE_PATH)
guard = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(guard)


class ConferenceGuardPatcherTest(unittest.TestCase):
    def test_normal_patch_and_second_apply_are_exact(self):
        patched, changed = guard.patch_text("prefix" + guard.OLD + "suffix")
        self.assertTrue(changed)
        self.assertNotIn(guard.OLD, patched)
        self.assertEqual(patched.count(guard.NEW), 1)
        second, changed_again = guard.patch_text(patched)
        self.assertFalse(changed_again)
        self.assertEqual(second, patched)

    def test_rejects_mixed_old_and_new_guard(self):
        with self.assertRaises(RuntimeError):
            guard.patch_text(guard.OLD + guard.NEW)

    def test_rejects_duplicate_new_guard(self):
        with self.assertRaises(RuntimeError):
            guard.patch_text(guard.NEW + guard.NEW)

    def test_rejects_unknown_bundle(self):
        with self.assertRaises(RuntimeError):
            guard.patch_text("no recognized conference guard")


if __name__ == "__main__":
    unittest.main()
