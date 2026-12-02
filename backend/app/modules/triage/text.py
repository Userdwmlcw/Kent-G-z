"""Türkçe metin normalizasyonu — eşleştirmeyi yazım farklarına dayanıklı yapar.

"Çukur", "ÇUKUR", "cukur" → "cukur"; "ı/i", "ş/s" vb. farklar kaldırılır."""

import re
import unicodedata
from dataclasses import dataclass

_MAP = str.maketrans({"ç": "c", "ğ": "g", "ı": "i", "ö": "o", "ş": "s", "ü": "u", "â": "a", "î": "i", "û": "u"})
_NON_ALNUM = re.compile(r"[^a-z0-9]+")
STOPWORDS = frozenset(
    [
        "ve",
        "ile",
        "bir",
        "bu",
        "su",
        "o",
        "da",
        "de",
        "ki",
        "mi",
        "mu",
        "icin",
        "gibi",
        "ama",
        "fakat",
        "ya",
        "en",
        "olan",
        "olarak",
        "var",
        "cok",
        "daha",
        "her",
        "ne",
        "nasil",
        "lutfen",
        "acaba",
        "yani",
        "hem",
        "veya",
    ]
)
NEGATIONS = frozenset({"yok", "degil", "yoktur", "degildir"})


def tr_lower(text: str) -> str:
    return text.replace("I", "ı").replace("İ", "i").lower()


def tr_upper(text: str) -> str:
    return text.replace("i", "İ").replace("ı", "I").upper()


def normalize_tr(text: str) -> str:
    s = tr_lower(text).translate(_MAP)
    s = "".join(ch for ch in unicodedata.normalize("NFKD", s) if not unicodedata.combining(ch))
    return _NON_ALNUM.sub(" ", s).strip()


def tokenize(text: str) -> list[str]:
    return [t for t in normalize_tr(text).split(" ") if len(t) >= 2]


def stems(text: str) -> set[str]:
    """Hafif gövdeleme: ilk 5 harf çoğu çekimi aynı gövdeye indirir ("cukurlar", "cukurda" → "cukur")."""
    return {t[:5] for t in tokenize(text) if t not in STOPWORDS and len(t) >= 3}


def jaccard(a: set[str], b: set[str]) -> float:
    if not a or not b:
        return 0.0
    inter = len(a & b)
    return inter / (len(a) + len(b) - inter)


@dataclass(frozen=True, slots=True)
class PhraseMatch:
    phrase: str
    index: int


def find_phrase(tokens: list[str], phrase: str) -> PhraseMatch | None:
    """İfadedeki her kelime ardışık belirteçlerin BAŞINA uymalıdır ("su bas" → "su basti").
    "$" ile biten kelime tam eşleşir ("kar$" ≠ "karanlik"). Ardından "yok/değil" gelirse olumsuz sayılır."""
    words = phrase.split(" ")
    for i in range(len(tokens) - len(words) + 1):
        if all((tokens[i + k] == w[:-1]) if w.endswith("$") else tokens[i + k].startswith(w) for k, w in enumerate(words)):
            nxt = tokens[i + len(words)] if i + len(words) < len(tokens) else None
            if nxt and nxt in NEGATIONS:
                continue
            return PhraseMatch(phrase, i)
    return None
