import secrets
from datetime import datetime

# Karışıklık yaratan karakterler (0/O, 1/I/L) çıkarılmış alfabe
ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"


def generate_tracking_code(now: datetime) -> str:
    """Vatandaşa gösterilen takip kodu: KG-26-7QF3KM2A (≈8,5×10^11 kombinasyon/yıl; ayrıca UNIQUE kısıtı var)"""
    body = "".join(secrets.choice(ALPHABET) for _ in range(8))
    return f"KG-{now:%y}-{body}"
