"""Mobil uygulamanın çevrimdışı demo verisini çalışan API'den üretir.

Kullanım (API localhost:8000'de, seed yüklenmiş olarak):
    uv run python -m scripts.refresh_field
    uv run python -m scripts.export_mobile_demo [--api http://localhost:8000]

Çıktı:
    mobile/src/lib/demo/fixture.json  — API yanıtlarının anlık görüntüsü (tarihler uygulamada "şimdi"ye kaydırılır)
    mobile/src/lib/demo/lexicon.json  — akıllı ön değerlendirme sözlüğü (backend ile birebir)

Sunucudaki fotoğraflar pakete alınmaz (attachments/imageUrl boşaltılır)."""

import argparse
import json
import urllib.request
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from app.modules.issues.priority import MOBILITY_RANK
from app.modules.triage import classifier, lexicon
from scripts import seed_data as D

OUT = Path(__file__).resolve().parents[2] / "mobile" / "src" / "lib" / "demo"
PASSWORD = "KentGoz!2026"


class Client:
    def __init__(self, base: str) -> None:
        self.base = base.rstrip("/") + "/api/v1"

    def call(self, path: str, token: str | None = None, body: Any = None) -> Any:
        headers = {"Content-Type": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        data = json.dumps(body).encode() if body is not None else None
        with urllib.request.urlopen(urllib.request.Request(self.base + path, data=data, headers=headers)) as r:
            payload = json.load(r)
        if not payload["success"]:
            raise RuntimeError(f"{path}: {payload['error']}")
        return payload["data"]

    def token(self, email: str) -> str:
        return str(self.call("/auth/login", body={"email": email, "password": PASSWORD})["accessToken"])


def detail(c: Client, token: str, issue_id: str) -> Any:
    d = c.call(f"/issues/{issue_id}", token)
    d["attachments"] = []
    return d


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--api", default="http://localhost:8000")
    c = Client(ap.parse_args().api)
    op, fa, ci = c.token("operator@kentgoz.test"), c.token("saha6.1@kentgoz.test"), c.token("vatandas1@kentgoz.test")

    issues = c.call("/issues?resolvedWithinDays=3&limit=400", op)["items"]
    details = {i["id"]: detail(c, op, i["id"]) for i in issues}
    field_tasks = c.call("/work-orders/mine", fa)["items"]
    my_reports = c.call("/reports/mine?limit=50", ci)["items"]
    for issue_id in [t["id"] for t in field_tasks] + [r["issue"]["id"] for r in my_reports]:
        if issue_id not in details:
            details[issue_id] = detail(c, op, issue_id)

    detections = [d for s in ("PENDING_REVIEW", "CONFIRMED", "DISMISSED") for d in c.call(f"/drones/detections?status={s}&limit=60", op)["items"]]
    for d in detections:
        d["imageUrl"] = None

    fixture = {
        "exportedAt": datetime.now(UTC).isoformat(),
        "categories": c.call("/public/categories")["items"],
        "details": details,
        "teams": c.call("/teams", op)["items"],
        "waste": c.call("/waste/overview", op),
        "containers": c.call("/waste/containers", op)["items"],
        "drones": c.call("/drones", op)["items"],
        "detections": detections,
        "fieldStatus": c.call("/field/me", fa),
        "myReports": my_reports,
        "users": {"op": c.call("/auth/me", op), "fa": c.call("/auth/me", fa), "ci": c.call("/auth/me", ci)},
        "notifications": {k: c.call("/notifications?limit=30", t)["items"] for k, t in (("op", op), ("fa", fa), ("ci", ci))},
        "baseWeights": {x["code"]: x["baseWeight"] for x in D.CATEGORIES},
        "neighbourhoods": [{"name": n["name"], "latitude": n["latitude"], "longitude": n["longitude"]} for n in D.NEIGHBOURHOODS],
        "criticalFacilities": [{"name": n["name"], "latitude": n["latitude"], "longitude": n["longitude"]} for n in D.CRITICAL_FACILITIES],
    }
    lex = {
        "categoryTerms": lexicon.CATEGORY_TERMS,
        "urgencySignals": [[s.phrase, s.points, s.kind, s.label] for s in lexicon.URGENCY_SIGNALS],
        "kindCap": lexicon.KIND_CAP,
        "mobilityTerms": [[p, m.value] for p, m in lexicon.MOBILITY_TERMS],
        "mobilityPoints": {k.value: v for k, v in classifier.MOBILITY_POINTS.items()},
        "mobilityRank": {k.value: v for k, v in MOBILITY_RANK.items()},
    }
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "fixture.json").write_text(json.dumps(fixture, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (OUT / "lexicon.json").write_text(json.dumps(lex, ensure_ascii=False, indent=0), encoding="utf-8")
    print(f"✅ {len(details)} iş, {len(fixture['containers'])} konteyner, {len(detections)} drone tespiti → {OUT}")


if __name__ == "__main__":
    main()
