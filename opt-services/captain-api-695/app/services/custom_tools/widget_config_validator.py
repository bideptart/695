"""Single source of truth for ``config['widget']`` validity.

Ported from Chatwoot's ``Captain::CustomTools::WidgetConfigValidator`` — shared by
the custom-tool CRUD path and the widget AI builder so an AI-generated widget is
held to the exact same rules as a hand-built one. A widget renders straight to a
customer, so its shape is checked on save rather than trusted.

``validate_widget_config(config, kind)`` returns a list of human-readable error
strings; an empty list means the config is valid.
"""

import re

NODE_TYPES = ["card", "form", "text", "button", "options"]
FUNCTION_TYPES = ["submit", "send_message", "navigate", "call_tool", "dismiss"]
FIELD_TYPES = ["text", "email", "text_area", "select"]
VISIBILITY_OPS = ["eq", "neq", "gt", "lt", "contains", "not_contains", "is_empty", "is_not_empty"]
VISIBILITY_OPS_WITHOUT_VALUE = ["is_empty", "is_not_empty"]
VISIBILITY_COMBINATORS = ["and", "or"]
# Schemes a navigate button may open in the customer's browser.
NAVIGATE_URL_SCHEMES = ["http", "https", "mailto", "tel"]
# Accepts hex (#fff, #3b82f6), a bare CSS color keyword (blue), or rgb()/rgba().
COLOR_PATTERN = re.compile(r"\A(#[0-9a-fA-F]{3,8}|[a-zA-Z]+|rgba?\([\d\s.,%]+\))\Z")
# A fixed width ("160px", "50%", "20rem"), "auto"/"full" (our keywords), or the
# genuine CSS intrinsic-sizing keywords.
WIDTH_PATTERN = re.compile(
    r"\A(auto|full|fit-content|min-content|max-content|\d+(\.\d+)?(px|%|rem|em|vw))\Z"
)
LABEL_FONT_SIZES = ["sm", "base", "lg", "xl"]
BUTTON_ALIGNMENTS = ["left", "center", "right"]
# Generic cosmetic escape hatch — real CSS property names in camelCase.
# Deliberately excludes layout/positioning keys.
STYLE_KEYS = [
    "color", "backgroundColor", "borderColor", "borderWidth", "borderStyle", "borderRadius",
    "fontSize", "fontWeight", "fontStyle", "textAlign", "textDecoration", "letterSpacing",
    "lineHeight", "opacity", "boxShadow", "padding",
]
UNSAFE_STYLE_VALUE_PATTERN = re.compile(r"url\(|expression\(|javascript:", re.IGNORECASE)
SIZE_STYLE_KEYS = ["fontSize", "borderWidth", "borderRadius", "letterSpacing", "lineHeight", "padding", "opacity"]
CSS_SIZE_KEYWORDS = [
    "xx-small", "x-small", "small", "medium", "large", "x-large", "xx-large", "smaller", "larger",
    "thin", "thick", "normal", "auto", "inherit", "initial", "unset",
]


def validate_widget_config(config, kind=None):
    errs = []
    schema_keys = _validate_schema(errs, config, kind)
    _validate_layout(errs, config, schema_keys)
    return errs


# ── schema ────────────────────────────────────────────────────────────────────

def _validate_schema(errs, config, kind):
    schema = _arr((config or {}).get("schema"))
    keys = [f.get("key") for f in schema if isinstance(f, dict) and f.get("key") is not None]
    if len(set(keys)) != len(keys):
        errs.append("schema field keys must be unique")

    if kind == "button" and schema:
        errs.append("button widget schema must be empty — button tools cannot have input fields")

    for field in schema:
        _validate_schema_field(errs, field if isinstance(field, dict) else {}, keys)
    return keys


def _validate_schema_field(errs, field, schema_keys):
    if not field.get("key"):
        errs.append("schema field missing a key")
    if str(field.get("type")) not in FIELD_TYPES:
        errs.append("schema field type must be one of " + ", ".join(FIELD_TYPES))
    _validate_label_font_size(errs, field)
    _validate_width(errs, field.get("inputWidth"), "schema field inputWidth")
    _validate_color(errs, field.get("color"), "schema field color")
    _validate_color(errs, field.get("borderColor"), "schema field borderColor")
    _validate_style(errs, field.get("style"), "schema field style")
    _validate_style(errs, field.get("labelStyle"), "schema field labelStyle")
    _validate_select_options(errs, field)
    _validate_visibility(errs, field, schema_keys)


def _validate_select_options(errs, field):
    if str(field.get("type")) != "select":
        return
    options = field.get("options")
    if not isinstance(options, list) or not options:
        errs.append("select schema field must include at least one option")
        return
    if all(isinstance(o, dict) and str(o.get("value", "")).strip() for o in options):
        return
    errs.append("select schema field options must each have a value")


def _validate_label_font_size(errs, field):
    size = field.get("labelFontSize")
    if size in (None, ""):
        return
    if str(size) not in LABEL_FONT_SIZES:
        errs.append("schema field labelFontSize must be one of " + ", ".join(LABEL_FONT_SIZES))


# ── layout ────────────────────────────────────────────────────────────────────

def _validate_layout(errs, config, schema_keys):
    layout = _arr((config or {}).get("layout"))
    if not layout:
        errs.append("must include at least one layout node")
    for node in layout:
        _validate_node(errs, node, schema_keys)


def _validate_node(errs, node, schema_keys):
    if not isinstance(node, dict) or str(node.get("type")) not in NODE_TYPES:
        errs.append("layout node type must be one of " + ", ".join(NODE_TYPES))
        return

    if node.get("type") in ("form", "options"):
        _validate_field_refs(errs, node, schema_keys)

    node_type = node.get("type")
    if node_type == "button":
        _validate_button_node(errs, node)
    elif node_type == "form":
        _validate_style(errs, node.get("style"), "form style")
    elif node_type == "card":
        _validate_width(errs, node.get("width"), "card width")
        _validate_style(errs, node.get("style"), "card style")
        _validate_style(errs, node.get("titleStyle"), "card titleStyle")

    _validate_visibility(errs, node, schema_keys)
    for child in _arr(node.get("children")):
        _validate_node(errs, child, schema_keys)


def _validate_field_refs(errs, node, schema_keys):
    fields = _arr(node.get("fields"))
    if not fields:
        errs.append(f"{node.get('type')} node must reference at least one schema field")
    if not all(f in schema_keys for f in fields):
        errs.append(f"{node.get('type')} node references an unknown schema field")


def _validate_button_node(errs, node):
    _validate_onclick(errs, node)
    _validate_color(errs, node.get("color"), "button color")
    _validate_color(errs, node.get("borderColor"), "button borderColor")
    _validate_color(errs, node.get("textColor"), "button textColor")
    _validate_width(errs, node.get("width"), "button width")
    align = node.get("align")
    if align not in (None, "") and str(align) not in BUTTON_ALIGNMENTS:
        errs.append("button align must be one of " + ", ".join(BUTTON_ALIGNMENTS))
    _validate_style(errs, node.get("style"), "button style")


def _validate_onclick(errs, node):
    on_click = node.get("onClick")
    if not isinstance(on_click, dict) or str(on_click.get("type")) not in FUNCTION_TYPES:
        errs.append("button node onClick type must be one of " + ", ".join(FUNCTION_TYPES))
        return
    if on_click.get("type") == "call_tool" and not on_click.get("tool_slug"):
        errs.append("call_tool onClick must include a tool_slug")
    _validate_navigate_url(errs, on_click)


def _validate_navigate_url(errs, on_click):
    if on_click.get("type") != "navigate":
        return
    url = str(on_click.get("url") or "").strip()
    if not url:
        errs.append("navigate onClick must include a url")
        return
    match = re.match(r"\A([a-zA-Z][a-zA-Z\d+\-.]*):", url)
    if match is None:
        return
    if match.group(1).lower() not in NAVIGATE_URL_SCHEMES:
        errs.append("navigate onClick url scheme must be one of " + ", ".join(NAVIGATE_URL_SCHEMES))


# ── shared: style / color / width / visibility ────────────────────────────────

def _validate_style(errs, style, label):
    if not style:
        return
    if not isinstance(style, dict):
        errs.append(f"{label} must be an object")
        return
    for key, value in style.items():
        if key not in STYLE_KEYS:
            errs.append(f"{label} key {key} must be one of " + ", ".join(STYLE_KEYS))
            continue
        if UNSAFE_STYLE_VALUE_PATTERN.search(str(value)):
            errs.append(f"{label} value for {key} is unsafe")
        _validate_size_style_value(errs, key, value, label)


def _validate_size_style_value(errs, key, value, label):
    if key not in SIZE_STYLE_KEYS:
        return
    text = str(value).strip()
    if re.search(r"\d", text) or text.lower() in CSS_SIZE_KEYWORDS:
        return
    errs.append(f"{label} value for {key} must be a real CSS size (e.g. 18px, 1.5, 50%), not {text}")


def _validate_color(errs, color, label):
    if color in (None, ""):
        return
    if not COLOR_PATTERN.match(str(color)):
        errs.append(f"{label} must be a hex value, CSS color name, or rgb()/rgba()")


def _validate_width(errs, width, label):
    if width in (None, ""):
        return
    if not WIDTH_PATTERN.match(str(width)):
        errs.append(f"{label} must be a CSS length (e.g. 160px, 50%), or auto/full")


def _validate_visibility(errs, node, schema_keys):
    visibility = node.get("visibleWhen")
    if not visibility:
        return
    _validate_visibility_node(errs, visibility, schema_keys)


def _validate_visibility_node(errs, visibility, schema_keys):
    if not isinstance(visibility, dict):
        errs.append("visibleWhen must be a condition or a condition group")
        return
    if "combinator" in visibility:
        _validate_visibility_group(errs, visibility, schema_keys)
    else:
        _validate_visibility_condition(errs, visibility, schema_keys)


def _validate_visibility_group(errs, group, schema_keys):
    conditions = group.get("conditions")
    if str(group.get("combinator")) not in VISIBILITY_COMBINATORS or not isinstance(conditions, list) or not conditions:
        errs.append("visibleWhen group must have a valid combinator and at least one condition")
        return
    for condition in conditions:
        _validate_visibility_node(errs, condition, schema_keys)


def _validate_visibility_condition(errs, condition, schema_keys):
    op = str(condition.get("op"))
    if condition.get("field") not in schema_keys or op not in VISIBILITY_OPS:
        errs.append("visibleWhen must reference a known schema field and a valid operator")
        return
    value = condition.get("value")
    if op not in VISIBILITY_OPS_WITHOUT_VALUE and (value is None or str(value).strip() == ""):
        errs.append("visibleWhen condition must include a value")


def _arr(value):
    return value if isinstance(value, list) else []
