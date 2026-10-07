"""Answer an agent's typed question while they are on a call.

WHY THIS EXISTS RATHER THAN THE ASK SOCKET

The console's Ask box was built against the AI360 service: fetch a per-agent
token, open a socket to `<tenant>ai.mycountrymobile.com`, `emit('question')`,
wait for `on('answer')`. Every part of that is unavailable — the token endpoint
and the agent list both live behind port 8443, whose origin has been returning
Cloudflare 521 since at least 10 Sep 2026 and is unreachable from the platform's
own servers too, and the browser's token call is a stub that returns `''`. So
the box could never authenticate and never asked anything.

This answers the same question from the service that already backs the rest of
the console's Copilot panel, using the model captain-api is already configured
with. No token, no socket, no agent selection.

WHY IT IS NOT THE ASSISTANT ORCHESTRATOR

A question typed during a live call must not be able to *do* anything. The
assistant pipeline can call custom actions — real outbound HTTP — and the
playground path additionally unlocks tools their owner has disabled. This is a
plain chat completion with no tools bound, so the worst a bad answer can do is
read badly. It follows `recap_service._llm_prose` for exactly that reason.

DEGRADING

`_is_llm_available` is shared with the recap so the two can never disagree about
whether a model is configured: with no key both return empty rather than
fabricating. A call with no stored transcript still answers — on the call facts
the console sends — because the console's Transcribe button and the ASR pipeline
are a separate concern, and an Ask box that stayed dark until transcription
worked would be useless on every call that has none.
"""
from __future__ import annotations

import logging

from sqlalchemy.orm import Session

from app.config.settings import settings
from app.models import CopilotCall
from app.services.copilot.ids import normalize_sip_call_id
from app.services.copilot.recap_service import (
    _is_llm_available,
    get_turns,
    transcript_text,
)

logger = logging.getLogger(__name__)

# The agent is mid-call: a long answer cannot be read in time to be useful.
MAX_ANSWER_TOKENS = 400
# Bound the request. Long enough for a real question, short enough that a
# pasted document cannot turn one keystroke into an unbounded prompt.
MAX_QUESTION_CHARS = 1000
# The console composes its own call facts (caller, queue, campaign, recent
# turns) because it holds the dialpad session and this service does not.
MAX_CONTEXT_CHARS = 4000
# Fewer turns than the recap uses: the recap summarises a finished call, this
# answers about the last minute or two of a live one.
MAX_ASK_TURNS = 40

ASK_SYSTEM_PROMPT = (
    "You are assisting a support agent who is on a live phone call with a customer. "
    "Answer the agent, never the customer. "
    "Be brief and directly usable: at most three short sentences, or a short list "
    "when steps are genuinely needed. "
    "If you are given a suggested phrasing to say, give it plainly with no preamble. "
    "Use only the call facts and transcript provided. If they do not contain the "
    "answer, say what you do not know and what the agent could ask to find out — "
    "never invent an account detail, price, policy or promise."
)


def _build_prompt(question: str, context: str, transcript: str) -> str:
    parts: list[str] = []
    if context:
        parts.append(context)
    if transcript:
        parts.append(f"Recent transcript:\n{transcript}")
    else:
        # Said explicitly so the model answers generally instead of inventing
        # what it thinks was said.
        parts.append("No transcript has been captured for this call.")
    parts.append(f"The agent asks:\n{question}")
    return "\n\n".join(parts)


def answer_question(
    db: Session,
    sip_call_id: str,
    question: str,
    company_uuid: str,
    context: str = "",
) -> dict:
    """Return `{"answer": str, "usedTranscript": bool}`.

    Raises nothing for an ordinary failure: a model that is not configured or a
    request that fails comes back with an empty answer and a reason, which the
    console renders in the thread. The agent is on a call — an error toast they
    have to dismiss is worse than a sentence telling them it is unavailable.
    """
    asked = str(question or "").strip()
    if not asked:
        return {"answer": "", "usedTranscript": False, "reason": "empty_question"}
    asked = asked[:MAX_QUESTION_CHARS]

    if not _is_llm_available():
        return {
            "answer": "",
            "usedTranscript": False,
            "reason": "llm_unavailable",
        }

    transcript = ""
    normalized = normalize_sip_call_id(sip_call_id)
    if normalized:
        try:
            # Scoped to company_uuid for the same reason build_recap is: a call
            # id is a random FreeSWITCH string but it is not a secret, so it
            # must not be usable to read another tenant's call. No row for this
            # company means no transcript — the question is still answered, on
            # the call facts alone.
            call = (
                db.query(CopilotCall)
                .filter(
                    CopilotCall.sip_call_id == normalized,
                    CopilotCall.company_uuid == company_uuid,
                )
                .first()
            )
            if call:
                turns = get_turns(db, normalized)
                transcript = transcript_text(turns, limit=MAX_ASK_TURNS)
        except Exception:
            # A transcript we cannot read is the same as one that is not there:
            # answer on the call facts rather than failing the question.
            logger.exception("copilot ask: could not read turns for %s", normalized)
            transcript = ""

    prompt = _build_prompt(asked, str(context or "").strip()[:MAX_CONTEXT_CHARS], transcript)

    try:
        from openai import OpenAI

        client = OpenAI(api_key=settings.openai_api_key)
        response = client.chat.completions.create(
            model=settings.openai_chat_model,
            messages=[
                {"role": "system", "content": ASK_SYSTEM_PROMPT},
                {"role": "user", "content": prompt},
            ],
            temperature=0.3,
            max_completion_tokens=MAX_ANSWER_TOKENS,
        )
        answer = str(response.choices[0].message.content or "").strip()
    except Exception:
        logger.exception("copilot ask: model call failed for %s", normalized or "(no call)")
        return {"answer": "", "usedTranscript": bool(transcript), "reason": "llm_failed"}

    return {"answer": answer, "usedTranscript": bool(transcript)}
