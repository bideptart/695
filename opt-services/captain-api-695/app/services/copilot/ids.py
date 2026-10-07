"""One place that decides what a call id looks like to the Copilot store.

Every side of this feature derives `sipCallId` differently:

* esl-manager publishes `payload.sipCallId` verbatim, straight off the channel.
* fs-xml-api exports it to the browser as the `X-cid` SIP header
  (`export sip_h_X-cid=${sip_call_id}` in dialplan/outbound.go).
* the console reads `liveCallData.sip_call_id`, else `x-cid`, else `call-id`
  (`sipCallIdOf` in copilot-client.ts) and only trims it.
* dialpad-context's own matcher (`getNormalizedSipCallIds`) trims *and*
  lowercases before comparing.
* the console's *push* listener (`useCopilotSuggestions` in copilot-client.ts)
  drops any card whose id does not match the session's, comparing with
  `.trim()` only:

      if (String(data.sipCallId || '').trim() !== sipCallId) return;


Three of those four are the same string; the fourth tells us the platform's
existing convention for comparing them. So the store follows the console's
convention — trim and lowercase — applied on both write and read. Getting this
wrong is silent: lookups simply miss and the panel stays empty, which is why
it is a named function rather than an inline `.strip()` in six places.

RFC 3261 does make Call-ID case-sensitive, so in principle two calls could
differ only in case. FreeSWITCH generates lowercase alphanumeric ids
(see esl-manager/src/tests/transcript.integration.test.ts), and matching the
console matters more here than a collision that cannot occur in practice.

REQUIRED with this convention: because suggestions are published under the
normalised id, that push-path comparison must be made case-insensitive when
the console is wired up, or a session whose id carries any uppercase will have
every card silently dropped by the guard above — no error, just an empty
panel. Compared with storing the raw id as well, changing one comparison in a
file that is being edited anyway is the smaller change; it is written down
here because the failure it prevents is invisible.
"""
from __future__ import annotations


def normalize_sip_call_id(value: object) -> str:
    """The canonical form of a call id, for storing and for looking up."""
    return str(value or "").strip().lower()
