import pytest

from app.core.errors import AppError
from app.geo import LatLng, destination_point
from app.models.enums import IssueStatus
from app.modules.reports.schemas import CreateReportInput
from app.modules.reports.service import create_or_merge_report
from app.modules.work_orders.service import AssignCommand, ResolveCommand, StartCommand, assign_and_resolve_work_order
from app.storage.images import IncomingFile
from tests.conftest import BASE_POINT, jpeg


def report(fx, point=BASE_POINT, **kw):
    return CreateReportInput(category_id=fx.category.id, latitude=point[0], longitude=point[1], **kw)


async def test_new_report_then_merge_within_radius(ctx, fx):
    first = await create_or_merge_report(ctx, fx.citizens[0], report(fx, description="Derin çukur var"))
    assert first.outcome == "CREATED" and first.issue.report_count == 1
    near = destination_point(LatLng(*BASE_POINT), 45, 30)
    second = await create_or_merge_report(ctx, fx.citizens[1], report(fx, (near.latitude, near.longitude)))
    assert second.outcome == "MERGED" and second.issue.id == first.issue.id
    assert second.issue.report_count == 2 and second.merge and 25 < second.merge.distance_m < 35
    again = await create_or_merge_report(ctx, fx.citizens[1], report(fx))
    assert again.outcome == "ALREADY_REPORTED" and again.issue.report_count == 2
    far = destination_point(LatLng(*BASE_POINT), 0, 120)
    third = await create_or_merge_report(ctx, fx.citizens[2], report(fx, (far.latitude, far.longitude)))
    assert third.outcome == "CREATED" and third.issue.id != first.issue.id


async def test_idempotency_and_service_area(ctx, fx):
    a = await create_or_merge_report(ctx, fx.citizens[0], report(fx, idempotency_key="abc-12345"))
    b = await create_or_merge_report(ctx, fx.citizens[0], report(fx, idempotency_key="abc-12345"))
    assert b.replayed and b.issue.id == a.issue.id
    with pytest.raises(AppError) as e:
        await create_or_merge_report(ctx, fx.citizens[0], report(fx, (41.0, 29.0)))
    assert e.value.code == "OUT_OF_SERVICE_AREA"


async def test_full_lifecycle_and_recurrence(ctx, fx):
    created = await create_or_merge_report(ctx, fx.citizens[0], report(fx, photos=[IncomingFile("a.jpg", jpeg())]))
    assert created.photo_count == 1
    assigned = await assign_and_resolve_work_order(ctx, fx.operator, AssignCommand(created.issue.id, fx.team.id))
    assert assigned.issue.status == IssueStatus.ASSIGNED and assigned.notified_staff_count == 1
    started = await assign_and_resolve_work_order(ctx, fx.agent, StartCommand(created.issue.id))
    assert started.issue.status == IssueStatus.IN_PROGRESS
    with pytest.raises(AppError) as e:
        await assign_and_resolve_work_order(ctx, fx.agent, ResolveCommand(created.issue.id, "Yama yapıldı tamam", []))
    assert e.value.code == "PHOTO_REQUIRED"
    resolved = await assign_and_resolve_work_order(
        ctx, fx.agent, ResolveCommand(created.issue.id, "Sıcak asfalt ile yamandı.", [IncomingFile("b.jpg", jpeg("#00aa00"))])
    )
    assert resolved.issue.status == IssueStatus.RESOLVED and resolved.attachments[0].kind == "AFTER"
    ctx.now.advance(days=10)
    again = await create_or_merge_report(ctx, fx.citizens[1], report(fx))
    assert again.outcome == "CREATED" and again.recurrence and again.recurrence.recurrence_index == 1


async def test_version_conflict_and_winter_actions(ctx, fx):
    created = await create_or_merge_report(ctx, fx.citizens[0], report(fx))
    with pytest.raises(AppError) as e:
        await assign_and_resolve_work_order(ctx, fx.operator, AssignCommand(created.issue.id, fx.team.id, expected_version=99))
    assert e.value.code == "VERSION_CONFLICT"
    snow = await create_or_merge_report(
        ctx,
        fx.citizens[1],
        CreateReportInput(category_id=fx.winter_category.id, latitude=BASE_POINT[0], longitude=BASE_POINT[1], description="Yol kapandı, mahsur kaldık"),
    )
    assert snow.triage and snow.triage.score >= 7
