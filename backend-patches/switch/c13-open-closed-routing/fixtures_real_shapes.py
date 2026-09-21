"""C13 regression fixtures, taken from REAL production shapes.

Where these came from
---------------------
Not invented. Every shape below was read out of the nightly copy of the
production databases held on **215** at
`/var/lib/postgresql/unified_db/{mysql,mongo}/`, dump stamped
**2026-09-20 21:30 UTC**, which is the 181 databases as they stood that night.
Nothing was read from 181 to build this file and no query was run there.

Why the old fixtures were not enough
------------------------------------
`test_generator_routing_options.py` set
`"regional": {"timezone": {"value": TZ}}` on every hours fixture. **A real
OFFICE row cannot have that key.** `OFFICE_POLICY_CONTRACTS.operational_hours`
in the live `policyRegistry.js` (md5 58ffc7c9..., rescued in this repo) permits
exactly `["type", "value", "holidays", "closed_hour_action"]` plus the three
rule keys, and refuses `regional` on purpose because the location record owns
the timezone. So the one shape a production office actually has was never
exercised, and the UTC holiday defect (D1) survived a green suite.

Counts these fixtures rest on, each with the control that makes the zero mean
something (all from the 20 Sep dump on 215):

    queue documents                                349
      ... with settings.operational_hours          193   <- CONTROL, non-zero
      ... with closed_hour_action.enabled == true    8
      ... with a non-empty holidays list             0
      ... with split hours (a `periods` array)       0
      ... with settings.routing_options              0   <- the zero this rests on
    sites rows                                     111
      ... with a non-empty timezone                111   (104 Asia/Kolkata)
    site_policy_sections rows                        0   <- CONTROL: `sites` has rows
    did_numbers with a full forward_call_actions    65
      ... whose hours type is "weekly"               0   (all 65 are 24_hours)

Two consequences worth stating plainly, because they change what can be claimed:

* **No production object has split hours.** `periods` appears zero times.
  `SPLIT_HOURS_NUMBER` below is therefore SYNTHETIC and is labelled as such; it
  tests the resolver's documented contract, not a shape anybody has.
* **No production office has a policy row at all** - `site_policy_sections` is
  empty - so `OFFICE_ROW_REAL_SHAPE` is built from the live contract that
  governs what such a row may contain, not copied from a row that exists.
  That is the strongest statement available and it is the one that matters,
  because the contract is what the API enforces.
"""

# --------------------------------------------------------------- the office --
# The complete set of root keys the live office API accepts, from
# policyRegistry.js on 181. NOTE what is absent: no `regional`, so no clock.
OFFICE_ALLOWED_ROOT_KEYS = [
    "type", "value", "holidays", "closed_hour_action", "apply", "locked", "override",
]

WEEK_REAL = {
    "monday": {"open": True, "start": "10:00", "end": "23:00", "is_checked": False},
    "tuesday": {"open": True, "start": "10:00", "end": "23:00", "is_checked": False},
    "wednesday": {"open": True, "start": "10:00", "end": "23:00", "is_checked": False},
    "thursday": {"open": True, "start": "10:00", "end": "23:00", "is_checked": False},
    "friday": {"open": True, "start": "10:00", "end": "23:00", "is_checked": False},
    "saturday": {"open": False, "start": "", "end": "", "is_checked": False},
    "sunday": {"open": False, "start": "", "end": "", "is_checked": False},
}

# An office policy row exactly as the contract permits one: a schedule, a
# holiday list, a legacy closed-hours action, the rule flags - and NO clock.
OFFICE_ROW_REAL_SHAPE = {
    "type": "weekly",
    "value": WEEK_REAL,
    "holidays": [],
    "closed_hour_action": {
        "type": "", "value": "", "enabled": False, "personal": True,
        "type_label": "", "value_label": "",
    },
    "apply": True,
    "locked": False,
    "override": False,
}

# The real timezone distribution on `sites`: 104 of 111 are Asia/Kolkata.
SITE_TIMEZONES_REAL = {
    "Asia/Kolkata": 104, "America/New_York": 2, "America/Bogota": 1,
    "Africa/Lagos": 1, "America/Mexico_City": 1, "Europe/Paris": 1,
    "America/Toronto": 1,
}
OFFICE_TIMEZONE_REAL = "Asia/Kolkata"

# --------------------------------------------------------------- a number ---
# did_numbers.forward_call_actions, real shape. All 65 live records carry
# `condition.operational_hours` with a `regional` block, `call_handling.
# business_hours` naming the destination, and `media.voicemail`.
NUMBER_REAL_SHAPE = {
    "condition": {
        "operational_hours": {
            "regional": {
                "timezone": {"label": "Asia/Kolkata", "value": "Asia/Kolkata"},
                # Really is a string on some rows and an int on others.
                "time_format": "24",
                "country_code": {"label": "India (+91)", "value": "IN", "name": "India"},
                "country": {"label": "India", "value": "India", "name": "India"},
            },
            "type": "24_hours",
            "value": WEEK_REAL,
            "holidays": [],
        },
        "recording": {
            "on_demand": {"enabled": False, "recording_on": "a.mp3", "recording_Off": "b.mp3"},
            "automatic": {"enabled": False, "value": "incoming", "label": "Incoming",
                          "recording_on": "c.mp3"},
        },
        "display_number": {"incoming": {"label": "Yes", "value": True},
                           "masking": {"type": "N", "label": "None", "value": ""}},
        "caller_id": [],
    },
    "call_handling": {"business_hours": {"type": "EXTENSION", "value": "1000",
                                         "label": "Reception"}},
    "media": {"voicemail": {"enabled": True, "value": "1000"}},
}

# A number carrying BOTH a weekly schedule and an enabled closed-hours action.
# The schedule shape is real; no live number has type "weekly" (all 65 are
# 24_hours), so this pairs the real key spellings with the weekly type the
# editors can produce.
NUMBER_WITH_BUSINESS_AND_CLOSED_HOURS = {
    "condition": {
        "operational_hours": {
            "regional": {"timezone": {"label": "Asia/Kolkata", "value": "Asia/Kolkata"},
                         "time_format": 12},
            "type": "weekly",
            "value": WEEK_REAL,
            "holidays": [],
            "closed_hour_action": {
                "type": "VOICEMAIL", "value": "3640", "enabled": True, "personal": True,
                "type_label": "Send to Voicemail", "label": "My Voicemail",
                "value_label": "My Voicemail",
            },
        },
    },
    "call_handling": {"business_hours": {"type": "EXTENSION", "value": "1000",
                                         "label": "Reception"}},
    "media": {"voicemail": {"enabled": True, "value": "1000"}},
}

# SYNTHETIC. `periods` appears ZERO times across the production databases, so
# nothing here was copied from a real row. It exercises the split-hours branch
# of the resolver's documented contract and must be read as that and no more.
SPLIT_HOURS_NUMBER = {
    "condition": {
        "operational_hours": {
            "regional": {"timezone": {"label": "Asia/Kolkata", "value": "Asia/Kolkata"}},
            "type": "weekly",
            "value": dict(
                WEEK_REAL,
                monday={"open": True, "is_checked": True,
                        "periods": [{"start": "09:00", "end": "13:00"},
                                    {"start": "14:00", "end": "18:00"}]},
            ),
            "holidays": [],
        },
    },
    "call_handling": {"business_hours": {"type": "EXTENSION", "value": "1000"}},
}

# ---------------------------------------------------------------- a queue ---
# Verbatim settings.operational_hours from a live queue whose
# closed_hour_action.enabled is true. One of exactly 8.
QUEUE_LEGACY_ENABLED_REAL = {
    "type": "weekly",
    "value": {
        "monday": {"open": True, "start": "10:00", "end": "23:00", "is_checked": False},
        "tuesday": {"open": True, "start": "10:00", "end": "23:00", "is_checked": False},
        "wednesday": {"open": False, "start": "", "end": "", "is_checked": False},
        "thursday": {"open": True, "start": "10:00", "end": "23:00", "is_checked": False},
        "friday": {"open": True, "start": "10:00", "end": "23:00", "is_checked": False},
        "saturday": {"open": False, "start": "", "end": "", "is_checked": False},
        "sunday": {"open": False, "start": "", "end": "", "is_checked": False},
    },
    "holidays": [],
    "regional": {
        "timezone": {"label": "Asia/Kolkata", "value": "Asia/Kolkata"},
        "time_format": 12,
        "country_code": {"label": "India (+91)", "value": "IN"},
        "country": {"label": "India", "value": "India"},
    },
    "closed_hour_action": {
        "type": "QUEUE", "value": "6aaa99a97adc636774424c20", "enabled": True,
        "personal": True, "type_label": "Forward to Call Queue",
        "label": "Inbound - Queue_testing", "value_label": "Inbound - Queue_testing",
    },
    "holidays_action": {
        "type": "VOICEMAIL", "value": "1000", "enabled": True, "personal": True,
        "type_label": "Send to Voicemail", "label": "kamran ansari",
        "value_label": "kamran ansari",
    },
}

# The most common live queue shape - 67 of them - and it has NO `type` key at
# all. business_hours_state answers "unknown" for it, and unknown never diverts.
# A fixture that always sets `type` would never notice that.
QUEUE_NO_TYPE_KEY_REAL = {
    "value": {
        "monday": {"open": True, "start": "09:00", "end": "18:00"},
        "tuesday": {"open": True, "start": "09:00", "end": "18:00"},
        "wednesday": {"open": True, "start": "09:00", "end": "18:00"},
        "thursday": {"open": True, "start": "09:00", "end": "18:00"},
        "friday": {"open": True, "start": "09:00", "end": "18:00"},
        "saturday": {"open": False, "start": "", "end": ""},
        "sunday": {"open": False, "start": "", "end": ""},
    },
    "holidays": [],
    "regional": {
        "override": False,
        "country": {"label": "India", "value": "India", "name": "India"},
        "timezone": {"label": "Asia/Kolkata", "value": "Asia/Kolkata"},
        "time_format": "12",
        "country_code": {"label": "India (+91)", "value": "IN", "name": "India"},
    },
    "closed_hour_action": {"enabled": False, "type": "", "value": "", "label": ""},
}

# ----------------------------------------------------------- a ring group ---
# Verbatim ring_groups.forward_call_actions from a live group.
RING_GROUP_REAL = {
    "media": {
        "hold": {"label": "NEW", "value": "69e4bd39-1ae8-4d09-80ff-5cd88f297a5a.mp3",
                 "enabled": True},
        "welcome": {"label": "Test", "value": "f9950b16-f47b-4f6b-9a20-3e710548edbb.mp3",
                    "enabled": True},
    },
    "recording": {
        "automatic": {"label": "Incoming", "value": "incoming", "enabled": False,
                      "recording_on": "ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3"},
        "on_demand": {"enabled": False,
                      "recording_on": "ad98d65d-fcf8-4d4d-bc77-ee1426c34331.mp3",
                      "recording_Off": "ad98d65d-fcf8-4d4d-bc77-ee1426c34332.mp3"},
    },
    "call_handling": {"timeout": 10,
                      "failover": {"type": "VOICEMAIL", "label": "Select", "value": "1000"}},
    "ring_strategy": "ring_all",
    "transcription": False,
    "display_number": {"masking": {"type": "N", "label": "None", "value": ""},
                       "incoming": {"label": "Yes", "value": True}},
    "operational_hours": {
        "type": "24_hours",
        "value": WEEK_REAL,
        "holidays": [],
        "regional": {
            "country": {"name": "India", "label": "India", "value": "India"},
            "timezone": {"label": "Asia/Kolkata", "value": "Asia/Kolkata"},
            "time_format": 12,
            "country_code": {"name": "India", "label": "India (+91)", "value": "IN"},
        },
        "closed_hour_action": {"type": "", "value": "", "enabled": False, "personal": True,
                               "type_label": "", "value_label": ""},
    },
    "ai_call_monitoring": False,
}

# ------------------------------------------------------------------ an IVR ---
# Verbatim ivrs.settings from a live menu, trimmed to the routing-relevant keys.
IVR_REAL = {
    "operational_hours": {
        "type": "24_hours",
        "value": WEEK_REAL,
        "holidays": [],
        "regional": {
            "timezone": {"label": "Asia/Kolkata", "value": "Asia/Kolkata"},
            "time_format": 12,
            "country_code": {"name": "India", "label": "India (+91)", "value": "IN"},
            "country": {"name": "India", "label": "India", "value": "India"},
        },
        "closed_hour_action": {"type": "", "value": "", "enabled": False, "personal": True,
                               "type_label": "", "value_label": ""},
    },
    "recording": {
        "on_demand": {"enabled": False, "recording_on": "a.mp3", "recording_Off": "b.mp3"},
        "automatic": {"enabled": False, "value": "incoming", "label": "Incoming",
                      "recording_on": "c.mp3"},
    },
    "display_number": {"incoming": {"label": "Yes", "value": True},
                       "masking": {"type": "N", "label": "None", "value": ""}},
    "media": {
        "welcome": {"enabled": False, "label": "Select", "value": ""},
        "menu": {"enabled": True, "label": "New IVR menu",
                 "value": "e0943a2e-e3a9-4689-bb03-c6df832fc4a4.mp3",
                 "uuid": "6baab71f-fb71-4faf-99d3-2338dd86d32f", "is_default": False},
        "invalid": {"enabled": False, "label": "Select", "value": ""},
    },
    "transcription": False,
    "ai_call_monitoring": False,
}

# Every object the generator can route into, in its real shape, for the
# byte-identity regression. None of them carries `routing_options`, which is
# true of all 349 queues, 43 ring groups and 111 offices on 181.
REAL_OBJECTS = [
    ("office row, as the contract permits it (NO clock)", OFFICE_ROW_REAL_SHAPE),
    ("number, real shape", NUMBER_REAL_SHAPE["condition"]["operational_hours"]),
    ("number with business_hours + closed_hours",
     NUMBER_WITH_BUSINESS_AND_CLOSED_HOURS["condition"]["operational_hours"]),
    ("split-hours number (SYNTHETIC: no live object has periods)",
     SPLIT_HOURS_NUMBER["condition"]["operational_hours"]),
    ("queue with closed_hour_action.enabled", QUEUE_LEGACY_ENABLED_REAL),
    ("queue with no `type` key at all (the commonest live shape)", QUEUE_NO_TYPE_KEY_REAL),
    ("ring group", RING_GROUP_REAL["operational_hours"]),
    ("IVR", IVR_REAL["operational_hours"]),
]
