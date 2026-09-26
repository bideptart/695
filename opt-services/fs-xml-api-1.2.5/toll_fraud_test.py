import unittest
from toll_fraud import (
    global_range_of,
    high_risk_refusal,
    international_allowance,
    international_limit_actions,
    DEFAULT_INTERNATIONAL_LIMIT,
    MAX_INTERNATIONAL_LIMIT,
    INTERNATIONAL_REALM,
)

COMPANY = "f5ad257d-ec50-46cb-a8a5-276b1a816796"


class GlobalRanges(unittest.TestCase):
    def test_the_ranges_fraud_actually_uses_are_caught(self):
        for number in ("882123456789", "+882 12 345 6789", "883510012345678",
                       "870773111111", "8811234567890", "9791234567"):
            self.assertIsNotNone(global_range_of(number), number)

    def test_a_number_dialled_with_an_international_prefix_is_the_same_number(self):
        for number in ("00882123456789", "011882123456789"):
            found = global_range_of(number)
            self.assertIsNotNone(found, number)
            self.assertEqual(found[0], "882")

    def test_ordinary_business_numbers_are_never_touched(self):
        for number in ("+14155550123", "14155550123", "+919876543210",
                       "919876543210", "+442071838750", "442071838750",
                       "+8801711000000",  # Bangladesh, starts with 88 but is not 882
                       "1000", "2001", "", None):
            self.assertIsNone(global_range_of(number), repr(number))
            self.assertIsNone(high_risk_refusal(number), repr(number))

    def test_the_refusal_says_which_range_and_why(self):
        reason = high_risk_refusal("+882123456789")
        self.assertIn("882", reason)
        self.assertIn("international networks", reason)

    def test_a_company_that_asks_for_a_range_gets_it(self):
        self.assertIsNone(high_risk_refusal("+882123456789", allowed_prefixes=["882"]))
        self.assertIsNone(high_risk_refusal("+882123456789", allowed_prefixes=["+882"]))
        # allowing one range does not open the others
        self.assertIsNotNone(high_risk_refusal("+883510012345678", allowed_prefixes=["882"]))


class Allowance(unittest.TestCase):
    def test_nothing_configured_is_the_default_not_unlimited(self):
        for value in (None, "", "  ", "abc", {}, []):
            self.assertEqual(international_allowance(value), DEFAULT_INTERNATIONAL_LIMIT)

    def test_zero_and_negatives_never_silence_a_company(self):
        for value in (0, -1, "0", "-20"):
            self.assertEqual(international_allowance(value), DEFAULT_INTERNATIONAL_LIMIT)

    def test_a_company_can_raise_it_within_reason(self):
        self.assertEqual(international_allowance(60), 60)
        self.assertEqual(international_allowance("60"), 60)
        self.assertEqual(international_allowance(10_000), MAX_INTERNATIONAL_LIMIT)


class LimitActions(unittest.TestCase):
    def test_the_action_counts_against_this_company_alone(self):
        actions = international_limit_actions(COMPANY)
        self.assertEqual(len(actions), 1)
        self.assertEqual(actions[0]["application"], "limit")
        self.assertEqual(
            actions[0]["data"],
            "hash %s %s %d !USER_BUSY" % (INTERNATIONAL_REALM, COMPANY, DEFAULT_INTERNATIONAL_LIMIT),
        )

    def test_its_own_realm_so_inbound_cannot_exhaust_outbound(self):
        self.assertNotEqual(INTERNATIONAL_REALM, "company_channels")

    def test_a_company_we_cannot_name_is_not_counted_into_a_shared_bucket(self):
        for uuid in (None, "", "   ", "has space"):
            self.assertEqual(international_limit_actions(uuid), [])


if __name__ == "__main__":
    unittest.main(verbosity=1)
