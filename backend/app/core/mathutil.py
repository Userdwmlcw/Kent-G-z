"""Sayısal yardımcılar (JS ile aynı yuvarlama davranışı: .5 yukarı)."""

import math


def round_half_up(value: float, digits: int = 0) -> float:
    factor = 10**digits
    return float(math.floor(value * factor + 0.5) / factor)


def iround(value: float) -> int:
    return math.floor(value + 0.5)


def clamp(value: float, lo: float, hi: float) -> float:
    return min(hi, max(lo, value))
