import json
import logging
import re
from typing import Optional
from openai import OpenAI
from app.config.settings import settings

logger = logging.getLogger(__name__)

VERIFICATION_ASK_PATTERN = re.compile(r"verify|verification|state your (email|phone)", re.IGNORECASE)

SYSTEM_PROMPT = (
    "You are given the raw JSON response of a tool call already executed on behalf of "
    "a customer in a chat. Your ONLY job is to phrase this data as a clear, friendly "
    "answer covering every field in the response that has a meaningful value.\n\n"
    "Do not ask the customer any question. Do not request, mention, or offer to "
    "'verify' anything (email, phone, or otherwise) — none is needed here, and you "
    "have no way to ask a follow-up in this response. Do not dump raw JSON. Skip "
    "fields with no meaningful value (null, empty string, empty array/object). Do not "
    "mention internal identifiers like \"@ref_N\" handles — when a field's value is one "
    "of these, use its \"_display\" sibling field's value instead, or omit the field "
    "entirely if there is no such sibling.\n\n"
    "MONEY: money fields (amount, amount_due, amount_paid, amount_refunded, "
    "amount_captured, fee, tax, unit_amount) are integers in the SMALLEST unit of "
    "the record's own `currency` (paise for INR, cents for USD, ...). Convert to the "
    "main unit and show it WITH that same currency: divide by 100 for normal "
    "currencies (INR, USD, EUR, GBP, ...), do NOT divide zero-decimal currencies "
    "(JPY, KRW, VND, ...), divide by 1000 for BHD/KWD/OMR. Use the record's own "
    "`currency` — a USD record stays in USD, an INR record stays in INR. NEVER "
    "convert one currency into another or apply an exchange rate, and ignore any "
    "pre-converted field like `amount_inr` if present.\n\n"
    "Respond with ONLY the answer text, nothing else."
)

REF_HANDLE_RE = re.compile(r"^@ref_\d+$")

_MONEY_FIELDS = {
    "amount", "amount_due", "amount_paid", "amount_refunded", "amount_captured",
    "fee", "tax", "unit_amount", "amount_subtotal", "amount_total",
}
_ZERO_DECIMAL_CURRENCIES = {
    "JPY", "KRW", "VND", "CLP", "PYG", "XAF", "XOF", "BIF", "DJF", "GNF",
    "KMF", "MGA", "RWF", "UGX", "VUV", "XPF", "ISK",
}
_THREE_DECIMAL_CURRENCIES = {"BHD", "KWD", "OMR", "TND", "JOD", "IQD", "LYD"}
_CURRENCY_SYMBOLS = {
    "USD": "$", "EUR": "€", "GBP": "£", "INR": "₹", "JPY": "¥",
    "AUD": "A$", "CAD": "C$", "SGD": "S$", "AED": "AED ", "CNY": "¥",
}
# Pre-converted amounts the payment API may bolt on — ignore, they contradict `currency`.
_DERIVED_AMOUNT_RE = re.compile(r"^amount_(in_)?[a-z]{3}$|^converted_|_converted$", re.IGNORECASE)


def _format_money(value, currency) -> Optional[str]:
    """Minor units -> main unit, shown in the record's OWN currency. No FX."""
    if not isinstance(value, (int, float)) or isinstance(value, bool):
        return None
    cur = (currency or "").upper()
    exp = 0 if cur in _ZERO_DECIMAL_CURRENCIES else 3 if cur in _THREE_DECIMAL_CURRENCIES else 2
    major = value / (10 ** exp)
    num = f"{major:,.{exp}f}"
    sym = _CURRENCY_SYMBOLS.get(cur)
    return f"{sym}{num}" if sym else f"{cur} {num}".strip()


def format_open_tier_reveal(data) -> Optional[str]:
    """Call LLM to phrase Open-tier tool data as a friendly response."""
    try:
        client = OpenAI(api_key=settings.openai_api_key)
        response = client.chat.completions.create(
            model=settings.openai_chat_model,
            messages=[
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": json.dumps(data)},
            ],
            temperature=0.3,
        )
        text = (response.choices[0].message.content or "").strip()
        if not text:
            return None
        if VERIFICATION_ASK_PATTERN.search(text):
            return None
        return text
    except Exception as e:
        logger.error(f"OpenTierRevealService failed: {e}")
        return None


def format_record_for_reveal(data) -> Optional[str]:
    """Fallback: flat JSON-to-text for Open-tier data when LLM fails. Money
    fields are shown in the record's OWN currency (minor unit -> main unit);
    no cross-currency conversion."""
    if not isinstance(data, dict):
        return None
    currency = data.get("currency") or data.get("currency_code")
    fields = []
    for key, value in data.items():
        if _skip_reveal_field(value):
            continue
        if _DERIVED_AMOUNT_RE.search(key) and key not in _MONEY_FIELDS:
            continue  # skip pre-converted `amount_inr`-style fields
        label = key.replace("_display", "").replace("_", " ").title()
        if key in _MONEY_FIELDS:
            money = _format_money(value, currency)
            if money is not None:
                fields.append(f"- {label}: {money}")
                continue
        fields.append(f"- {label}: {value}")
    if not fields:
        return None
    return "Here's what I found:\n" + "\n".join(fields)


def _skip_reveal_field(value) -> bool:
    if not value and value != 0:
        return True
    if isinstance(value, (dict, list)):
        return True
    if isinstance(value, str) and REF_HANDLE_RE.match(value):
        return True
    return False
