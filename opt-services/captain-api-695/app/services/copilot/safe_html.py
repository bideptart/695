"""Escaping for the two console fields that are injected as raw HTML.

`panel-column.tsx` renders a card body and a brief row value with
`dangerouslySetInnerHTML`:

    <div className="ac-body" dangerouslySetInnerHTML={{ __html: card.body }} />
    <div className="bv"      dangerouslySetInnerHTML={{ __html: row.v }} />

so those two strings are markup, not text. The console's own producers already
work that way — `buildCards()` calls `escapeHtml()` on live values and then
adds its own `<strong>` — which sets the convention this module follows: the
*producer* escapes untrusted text and adds any markup itself.

That matters more on this side than on theirs. Everything we put in those
fields is derived from a phone call: what the caller said, and a model's
summary of it. A caller only has to say something shaped like a tag for it to
reach the agent's browser, and a stored recap carries it into *later* calls.
Both fields are therefore built with `text()` around every value that came
from a transcript or a model, and `strong()` for the emphasis we add.
"""
from __future__ import annotations

from html import escape


def text(value: object) -> str:
    """Untrusted text, safe to place in a body or a brief row value."""
    return escape(str(value if value is not None else ""), quote=False)


def strong(value: object) -> str:
    """Emphasis we are adding ourselves, around escaped text."""
    return f"<strong>{text(value)}</strong>"
