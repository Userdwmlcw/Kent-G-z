"""Simülatör yardımcıları: API adresi ve cihaz anahtarları."""

import json
import os
from pathlib import Path

API = os.environ.get("KENTGOZ_API", "http://localhost:8000/api/v1")
KEYS_FILE = Path(__file__).resolve().parent.parent / ".device-keys.json"


def device_key(code: str) -> str:
    env = os.environ.get(f"DEVICE_KEY_{code.replace('-', '_')}")
    if env:
        return env
    if not KEYS_FILE.exists():
        raise SystemExit(f"{KEYS_FILE.name} yok — önce `uv run python -m scripts.seed` çalıştırın veya DEVICE_KEY_{code.replace('-', '_')} tanımlayın.")
    keys: dict[str, str] = json.loads(KEYS_FILE.read_text())
    if code not in keys:
        raise SystemExit(f"{code} için anahtar bulunamadı.")
    return keys[code]
