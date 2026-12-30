"""Pesan error yang aman ditampilkan: token bot dan kunci API di dalam URL disensor.

Exception dari `requests` memuat URL lengkap, sehingga `str(exc)` bisa membocorkan token
Telegram atau kunci FRED/FMP ke layar, log cron, atau pesan peringatan.
"""
from __future__ import annotations

import re

_SECRETS = (
    (re.compile(r"(/bot)\d+(?::|%3A)[\w-]+", re.I), r"\1***"),
    (re.compile(r"((?:api_?key|token)=)[^&\s'\")]+", re.I), r"\1***"),
)


def scrub(text: str) -> str:
    for pattern, replacement in _SECRETS:
        text = pattern.sub(replacement, text)
    return text


def describe(exc: BaseException) -> str:
    """'NamaError: pesan' tanpa token atau kunci."""
    return scrub(f"{type(exc).__name__}: {exc}")
