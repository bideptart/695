import unittest
from voicemail_inbox import (unread_messages, message_path, inbox_actions,
                             mark_seen, PROMPTS, STORE)

CO = "f5ad257d-ec50-46cb-a8a5-276b1a816796"
WAV = "msg_19176a27-d172-4353-afeb-2f3bc436a88a.wav"


class FakeCursor:
    def __init__(self, outcome):
        self.outcome, self.sql, self.args, self.rowcount = outcome, None, None, 0

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def execute(self, sql, args=None):
        self.sql, self.args = sql, args
        if isinstance(self.outcome, Exception):
            raise self.outcome
        self.rowcount = len(self.outcome) if isinstance(self.outcome, list) else 0

    def fetchall(self):
        return self.outcome


class FakeConn:
    def __init__(self, outcome):
        self.cur = FakeCursor(outcome)

    def cursor(self):
        return self.cur


def apps(actions):
    return [a["application"] for a in actions]


def data(actions, app):
    return [a["data"] for a in actions if a["application"] == app]


class Listing(unittest.TestCase):
    def test_only_this_person_and_only_unread(self):
        conn = FakeConn([{"id": 7, "recording_file": WAV}])
        self.assertEqual(unread_messages(conn, "mcm_1", "1000"), [(7, WAV)])
        self.assertIn("vm_target_extension", conn.cur.sql)
        self.assertIn("seen_at IS NULL", conn.cur.sql)
        self.assertIn("is_voicemail = 1", conn.cur.sql)
        self.assertNotIn("'Y'", conn.cur.sql)
        self.assertEqual(conn.cur.args, ("1000", 20))

    def test_oldest_first_because_that_is_the_order_people_expect(self):
        conn = FakeConn([])
        unread_messages(conn, "mcm_1", "1000")
        self.assertIn("ORDER BY id ASC", conn.cur.sql)

    def test_a_recording_name_that_is_a_path_is_thrown_away(self):
        rows = [{"id": 1, "recording_file": "../../../etc/passwd"},
                {"id": 2, "recording_file": "/etc/shadow"},
                {"id": 3, "recording_file": "ok.wav"}]
        self.assertEqual(unread_messages(FakeConn(rows), "mcm_1", "1000"), [(3, "ok.wav")])

    def test_a_failure_is_an_empty_inbox_not_a_dropped_call(self):
        self.assertEqual(unread_messages(FakeConn(RuntimeError("x")), "mcm_1", "1000"), [])

    def test_a_database_name_that_is_not_a_name_is_refused(self):
        self.assertEqual(unread_messages(FakeConn([]), "mcm_1; DROP TABLE x", "1000"), [])


class Paths(unittest.TestCase):
    def test_the_recording_sits_under_its_own_company(self):
        self.assertEqual(message_path(CO, WAV), STORE + CO + "/" + WAV)

    def test_nothing_that_could_climb_out_of_the_folder_is_built(self):
        for company, name in ((CO, "../x.wav"), (CO, "a/b.wav"), ("../", WAV),
                              (CO, "notaudio.txt"), ("", WAV), (CO, "")):
            self.assertEqual(message_path(company, name), "", (company, name))


class TheCall(unittest.TestCase):
    def test_it_answers_says_the_count_and_plays_each_message(self):
        actions = inbox_actions(CO, [(1, "a.wav"), (2, "b.wav")])
        self.assertEqual(apps(actions)[0], "answer")
        self.assertEqual(apps(actions)[-1], "hangup")
        played = data(actions, "playback")
        self.assertIn(STORE + CO + "/a.wav", played)
        self.assertIn(STORE + CO + "/b.wav", played)
        self.assertIn(PROMPTS + "vm-messages.wav", played)
        self.assertIn(PROMPTS + "vm-no_more_messages.wav", played)
        self.assertIn("en number pronounced 2", data(actions, "say"))

    def test_one_message_is_message_not_messages(self):
        played = data(inbox_actions(CO, [(1, "a.wav")]), "playback")
        self.assertIn(PROMPTS + "vm-message.wav", played)
        self.assertNotIn(PROMPTS + "vm-messages.wav", played)

    def test_an_empty_inbox_still_says_so_and_hangs_up(self):
        actions = inbox_actions(CO, [])
        self.assertIn("en number pronounced 0", data(actions, "say"))
        self.assertNotIn(PROMPTS + "vm-no_more_messages.wav", data(actions, "playback"))
        self.assertEqual(apps(actions)[-1], "hangup")

    def test_a_message_that_cannot_be_reached_is_still_counted(self):
        # the person is owed a true count even when one recording is missing
        actions = inbox_actions(CO, [(1, "../evil.wav"), (2, "b.wav")])
        self.assertIn("en number pronounced 2", data(actions, "say"))
        self.assertEqual([p for p in data(actions, "playback") if p.startswith(STORE)],
                         [STORE + CO + "/b.wav"])

    def test_nothing_is_ever_deleted(self):
        for a in inbox_actions(CO, [(1, "a.wav")]):
            self.assertNotIn("delete", a["data"].lower())


class MarkingRead(unittest.TestCase):
    def test_it_marks_exactly_those_messages(self):
        conn = FakeConn([1, 2])
        self.assertEqual(mark_seen(conn, "mcm_1", [4, 9]), 2)
        self.assertIn("SET seen_at = NOW()", conn.cur.sql)
        self.assertIn("seen_at IS NULL", conn.cur.sql)
        self.assertEqual(conn.cur.args, (4, 9))

    def test_nothing_to_mark_touches_nothing(self):
        conn = FakeConn([])
        self.assertEqual(mark_seen(conn, "mcm_1", []), 0)
        self.assertIsNone(conn.cur.sql)

    def test_a_failure_leaves_the_light_on_rather_than_hiding_a_message(self):
        self.assertEqual(mark_seen(FakeConn(RuntimeError("x")), "mcm_1", [1]), 0)

    def test_a_database_name_that_is_not_a_name_is_refused(self):
        conn = FakeConn([])
        self.assertEqual(mark_seen(conn, "bad; DROP TABLE x", [1]), 0)
        self.assertIsNone(conn.cur.sql)


if __name__ == "__main__":
    unittest.main(verbosity=1)
