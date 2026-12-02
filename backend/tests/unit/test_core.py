from datetime import UTC, datetime, timedelta

from app.core.security import device_secret_matches, new_device_key, parse_device_key
from app.geo import LatLng, cells_covering_radius, destination_point, haversine_m
from app.models.enums import AlertSeverity, MobilityImpact, Priority
from app.modules.analytics.scoring import gi_confidence, gi_star, level_from_score
from app.modules.issues.priority import PriorityInput, compute_priority, more_severe_mobility, priority_from_score
from app.modules.issues.status import allowed_transitions, lifecycle_of, urgency_of
from app.modules.triage.classifier import TriageCategory, triage
from app.modules.triage.text import find_phrase, normalize_tr, tokenize
from app.modules.waste.service import container_state, estimate_fill_rate, predict_full_at, should_dispatch


def test_haversine_and_destination_roundtrip() -> None:
    a = LatLng(39.9055, 41.2715)
    b = destination_point(a, 90, 250)
    assert abs(haversine_m(a, b) - 250) < 0.5
    assert len(cells_covering_radius(a, 50, 7)) >= 1


def test_priority_is_explainable_and_capped() -> None:
    r = compute_priority(PriorityInput(10, 40, 50, 3, True, AlertSeverity.RED, 5, MobilityImpact.BLOCKED, 10))
    assert r.score == 100 and r.priority == Priority.P1
    low = compute_priority(PriorityInput(2, 1, 0, 1, False, None, 0))
    assert low.priority == Priority.P4 and low.breakdown.category == 8
    assert priority_from_score(55) == Priority.P2
    assert more_severe_mobility(MobilityImpact.SLOWED, MobilityImpact.BLOCKED) == MobilityImpact.BLOCKED


def test_status_machine_and_map_classes() -> None:
    from app.models.enums import IssueStatus, UserRole

    assert IssueStatus.ASSIGNED in allowed_transitions(IssueStatus.NEW, UserRole.OPERATOR)
    assert IssueStatus.RESOLVED not in allowed_transitions(IssueStatus.NEW, UserRole.FIELD_AGENT)
    assert lifecycle_of(IssueStatus.NEW, 2) == "RECURRING"
    assert urgency_of(Priority.P1, IssueStatus.ASSIGNED) == "CRITICAL"


def test_turkish_normalization_and_phrases() -> None:
    assert normalize_tr("ÇUKUR Işık") == "cukur isik"
    toks = tokenize("Su bastı ama kar yok")
    assert find_phrase(toks, "su bas") is not None
    assert find_phrase(toks, "kar$") is None  # "kar yok" olumsuz


def test_triage_scores_life_safety_and_suggests_category() -> None:
    r = triage("Okulun önündeki ÇUKUR çok derin, dün bir çocuk düştü!!", TriageCategory("ROAD.POTHOLE", 6, False))
    assert r.score == 10 and r.level == "CRITICAL"
    s = triage("Konteyner taşmış, çöpler toplanmamış", TriageCategory("ROAD.POTHOLE", 6, False))
    assert s.suggested_category and s.suggested_category.code == "WASTE.CONTAINER_OVERFLOW"
    m = triage("Yol kapandı, araçlar patinaj yapıyor", TriageCategory("WEATHER.SNOW_ACCUMULATION", 8, True))
    assert m.detected_mobility_impact == MobilityImpact.BLOCKED


def test_waste_math() -> None:
    t0 = datetime(2026, 12, 1, tzinfo=UTC)
    rate = estimate_fill_rate([(t0 + timedelta(hours=h), 10 + 2 * h) for h in range(6)])
    assert rate == 2.0
    assert predict_full_at(75, 85, 2.0, t0) == t0 + timedelta(hours=5)
    assert predict_full_at(50, 85, 0.1, t0) is None
    assert container_state(90, 85, 70, t0, t0) == "FULL"
    assert container_state(90, 85, 70, t0 - timedelta(hours=7), t0) == "OFFLINE"
    go, reason = should_dispatch(72, 85, 70, t0 + timedelta(hours=2), t0, 3)
    assert go and "önleyici" in reason
    assert should_dispatch(72, 85, 70, t0 + timedelta(hours=5), t0, 3)[0] is False


def test_gi_star_flags_cluster() -> None:
    import h3

    center = h3.latlng_to_cell(39.9055, 41.2715, 9)
    counts = {c: 6 for c in h3.grid_disk(center, 1)}
    far = h3.latlng_to_cell(39.95, 41.15, 9)
    counts[far] = 1
    z = gi_star(counts)
    assert z[center] > z[far]
    assert gi_confidence(z[center]) is not None
    assert level_from_score(80) == "CRITICAL"


def test_device_key_format_and_verification() -> None:
    key, prefix, digest = new_device_key()
    parsed = parse_device_key(key)
    assert parsed and parsed[0] == prefix and device_secret_matches(parsed[1], digest)
    assert parse_device_key("kgd_bad") is None
    assert not device_secret_matches("wrong-secret-wrong-secret-wrong-secret", digest)
