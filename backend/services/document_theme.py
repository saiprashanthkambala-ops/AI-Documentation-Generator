"""Theme metadata helpers for documentation rendering and export."""

from __future__ import annotations

import json
import re
from typing import Any

DEFAULT_THEME: dict[str, str] = {
    "primary": "#4f46e5",
    "secondary": "#3730a3",
    "accent": "#7c3aed",
    "text": "#243447",
    "muted": "#64748b",
    "surface": "#f8fafc",
    "surface_alt": "#eef2ff",
    "border": "#d8e0ea",
    "code_bg": "#101827",
    "code_text": "#e2e8f0",
    "font_family": "Arial, Helvetica, sans-serif",
    "heading_font": "Arial, Helvetica, sans-serif",
    "heading_color": "#243447",
    "font_size": "0.98rem",
    "heading_size": "normal",
    "paragraph_spacing": "1rem",
    "theme_mode": "light",
}

ALTERNATE_THEME: dict[str, str] = {
    "primary": "#0f766e",
    "secondary": "#115e59",
    "accent": "#14b8a6",
    "text": "#1f2937",
    "muted": "#4b5563",
    "surface": "#f0fdfa",
    "surface_alt": "#ccfbf1",
    "border": "#99f6e4",
    "code_bg": "#0f172a",
    "code_text": "#e2e8f0",
    "font_family": "Arial, Helvetica, sans-serif",
    "heading_font": "Arial, Helvetica, sans-serif",
    "heading_color": "#0f766e",
    "font_size": "0.98rem",
    "heading_size": "normal",
    "paragraph_spacing": "1rem",
    "theme_mode": "light",
}

DARK_THEME: dict[str, str] = {
    "primary": "#60a5fa",
    "secondary": "#93c5fd",
    "accent": "#38bdf8",
    "text": "#f1f5f9",
    "muted": "#94a3b8",
    "surface": "#0f172a",
    "surface_alt": "#1e293b",
    "border": "#334155",
    "code_bg": "#020617",
    "code_text": "#e2e8f0",
    "font_family": "Arial, Helvetica, sans-serif",
    "heading_font": "Arial, Helvetica, sans-serif",
    "heading_color": "#93c5fd",
    "font_size": "0.98rem",
    "heading_size": "normal",
    "paragraph_spacing": "1rem",
    "theme_mode": "dark",
}

CORPORATE_THEME: dict[str, str] = {
    "primary": "#1e3a8a",
    "secondary": "#1e40af",
    "accent": "#3b82f6",
    "text": "#1e293b",
    "muted": "#64748b",
    "surface": "#ffffff",
    "surface_alt": "#f8fafc",
    "border": "#cbd5e1",
    "code_bg": "#0f172a",
    "code_text": "#f1f5f9",
    "font_family": "Arial, Helvetica, sans-serif",
    "heading_font": "Arial, Helvetica, sans-serif",
    "heading_color": "#1e3a8a",
    "font_size": "0.98rem",
    "heading_size": "normal",
    "paragraph_spacing": "1rem",
    "theme_mode": "corporate",
}

LIGHT_BLUE_THEME: dict[str, str] = {
    "primary": "#0284c7",
    "secondary": "#0369a1",
    "accent": "#38bdf8",
    "text": "#0f172a",
    "muted": "#475569",
    "surface": "#f0f9ff",
    "surface_alt": "#e0f2fe",
    "border": "#bae6fd",
    "code_bg": "#0f172a",
    "code_text": "#e2e8f0",
    "font_family": "Arial, Helvetica, sans-serif",
    "heading_font": "Arial, Helvetica, sans-serif",
    "heading_color": "#0369a1",
    "font_size": "0.98rem",
    "heading_size": "normal",
    "paragraph_spacing": "1rem",
    "theme_mode": "light_blue",
}

EMERALD_THEME: dict[str, str] = {
    "primary": "#059669",
    "secondary": "#047857",
    "accent": "#10b981",
    "text": "#064e3b",
    "muted": "#374151",
    "surface": "#f0fdf4",
    "surface_alt": "#dcfce7",
    "border": "#bbf7d0",
    "code_bg": "#0f172a",
    "code_text": "#e2e8f0",
    "font_family": "Arial, Helvetica, sans-serif",
    "heading_font": "Arial, Helvetica, sans-serif",
    "heading_color": "#065f46",
    "font_size": "0.98rem",
    "heading_size": "normal",
    "paragraph_spacing": "1rem",
    "theme_mode": "emerald",
}

COLOR_KEYS = (
    "primary",
    "secondary",
    "accent",
    "text",
    "muted",
    "surface",
    "surface_alt",
    "border",
    "code_bg",
    "code_text",
    "heading_color",
)

THEME_KEYS = tuple(DEFAULT_THEME.keys())
THEME_PATTERN = re.compile(r"<!--\s*DOC_THEME:\s*(\{[\s\S]*?\})\s*-->")
HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")

THEME_PRESETS: dict[str, dict[str, str]] = {
    "default": DEFAULT_THEME,
    "light": DEFAULT_THEME,
    "alternate": ALTERNATE_THEME,
    "dark": DARK_THEME,
    "corporate": CORPORATE_THEME,
    "light_blue": LIGHT_BLUE_THEME,
    "lightblue": LIGHT_BLUE_THEME,
    "light blue": LIGHT_BLUE_THEME,
    "blue": LIGHT_BLUE_THEME,
    "emerald": EMERALD_THEME,
    "green": EMERALD_THEME,
}

COLOR_NAMES: dict[str, str] = {
    "blue": "#2563eb",
    "dark blue": "#1e3a8a",
    "navy": "#1e3a8a",
    "navy blue": "#1e3a8a",
    "light blue": "#0284c7",
    "sky blue": "#0284c7",
    "cyan": "#0891b2",
    "teal": "#0f766e",
    "green": "#16a34a",
    "dark green": "#15803d",
    "emerald": "#059669",
    "purple": "#7c3aed",
    "violet": "#7c3aed",
    "red": "#dc2626",
    "dark red": "#991b1b",
    "crimson": "#991b1b",
    "orange": "#ea580c",
    "amber": "#d97706",
    "gray": "#4b5563",
    "grey": "#4b5563",
    "dark gray": "#1f2937",
    "dark grey": "#1f2937",
    "black": "#0f172a",
    "white": "#ffffff",
}


def sanitize_color(val: Any) -> str | None:
    if not isinstance(val, str):
        return None
    val_clean = val.strip().lower()
    if HEX_RE.fullmatch(val_clean):
        return val_clean
    if re.fullmatch(r"^#[0-9a-fA-F]{3}$", val_clean):
        return f"#{val_clean[1]*2}{val_clean[2]*2}{val_clean[3]*2}"
    if val_clean in COLOR_NAMES:
        return COLOR_NAMES[val_clean]
    return None

FONT_ALIASES: dict[str, str] = {
    "arial": "Arial, Helvetica, sans-serif",
    "helvetica": "Helvetica, Arial, sans-serif",
    "century": "Century Gothic, Century, sans-serif",
    "century gothic": "Century Gothic, Century, sans-serif",
    "inter": "Inter, Arial, Helvetica, sans-serif",
    "times": "Times New Roman, Georgia, serif",
    "times new roman": "Times New Roman, Georgia, serif",
    "serif": "Georgia, Times New Roman, serif",
    "sans-serif": "Arial, Helvetica, sans-serif",
    "sans": "Arial, Helvetica, sans-serif",
    "roboto": "Roboto, Arial, sans-serif",
    "georgia": "Georgia, serif",
    "courier": "Courier New, monospace",
    "monospace": "SFMono-Regular, Consolas, monospace",
    "mono": "SFMono-Regular, Consolas, monospace",
}


def sanitize_font(font_str: str) -> str:
    cleaned = str(font_str or "").strip().strip("'\"")
    if not cleaned:
        return "Arial, Helvetica, sans-serif"
    alias = FONT_ALIASES.get(cleaned.lower())
    if alias:
        return alias
    if re.fullmatch(r"^[a-zA-Z0-9\s,\-_]+$", cleaned):
        return cleaned
    return "Arial, Helvetica, sans-serif"


def normalize_theme(value: Any, current: Any = None) -> dict[str, str]:
    """Validate a theme and merge it over the current or default palette."""
    candidate = value if isinstance(value, dict) else {}
    preset_key = str(candidate.get("theme_mode") or candidate.get("theme") or candidate.get("preset") or "").lower().strip()
    preset = THEME_PRESETS.get(preset_key)

    base = dict(preset or DEFAULT_THEME)
    if isinstance(current, dict):
        base.update({k: v for k, v in current.items() if k in THEME_KEYS})
    if preset:
        base.update(preset)

    normalized = dict(base)

    for key in COLOR_KEYS:
        raw = candidate.get(key)
        color = sanitize_color(raw)
        if color:
            normalized[key] = color

    if "heading_color" not in candidate and "primary" in candidate:
        color = sanitize_color(candidate["primary"])
        if color:
            normalized["heading_color"] = color

    if "font_family" in candidate and isinstance(candidate["font_family"], str):
        normalized["font_family"] = sanitize_font(candidate["font_family"])
    if "heading_font" in candidate and isinstance(candidate["heading_font"], str):
        normalized["heading_font"] = sanitize_font(candidate["heading_font"])
    elif "font_family" in candidate:
        normalized["heading_font"] = normalized["font_family"]

    for key in ("font_size", "heading_size", "paragraph_spacing", "theme_mode"):
        val = candidate.get(key)
        if isinstance(val, str) and val.strip() and len(val.strip()) <= 40:
            if re.fullmatch(r"^[a-zA-Z0-9\s._\-]+$", val.strip()):
                normalized[key] = val.strip().lower()

    return normalized


def extract_theme(markdown: str) -> dict[str, str]:
    """Read theme metadata embedded in generated Markdown."""
    if not markdown:
        return dict(DEFAULT_THEME)
    match = THEME_PATTERN.search(markdown)
    if not match:
        return dict(DEFAULT_THEME)
    try:
        data = json.loads(match.group(1))
    except (ValueError, TypeError, json.JSONDecodeError):
        return dict(DEFAULT_THEME)
    return normalize_theme(data)


def strip_theme_metadata(markdown: str) -> str:
    """Remove the hidden theme comment before human-facing Markdown rendering."""
    return THEME_PATTERN.sub("", markdown, count=1).lstrip("\r\n \t")


def ensure_distinct_theme(theme: Any, current_theme: Any) -> dict[str, str]:
    """Return a validated theme that is visibly different from the current theme."""
    candidate = normalize_theme(theme)
    current = normalize_theme(current_theme)
    if candidate != current:
        return candidate
    alternate = normalize_theme(ALTERNATE_THEME)
    return alternate if alternate != current else dict(DEFAULT_THEME)


def apply_theme(markdown: str, theme: Any) -> str:
    """Replace or update existing theme metadata with a validated palette."""
    current_theme = extract_theme(markdown)
    cleaned = strip_theme_metadata(markdown).rstrip()
    normalized = normalize_theme(theme, current=current_theme)
    payload = json.dumps(normalized, ensure_ascii=False, separators=(",", ":"))
    return f"<!-- DOC_THEME: {payload} -->\n\n{cleaned}\n"
