from app.models.enums import UserRole
from tests.conftest import BASE_POINT, PASSWORD, bearer, jpeg


async def login(client, email):
    r = await client.post("/api/v1/auth/login", json={"email": email, "password": PASSWORD})
    assert r.status_code == 200, r.text
    return r


async def test_envelope_and_auth_errors(client, fx):
    r = await client.get("/api/v1/issues")
    assert r.status_code == 401 and r.json() == {
        "success": False,
        "error": {"code": "UNAUTHORIZED", "message": "Oturum açmanız gerekiyor veya oturumunuzun süresi doldu."},
    }
    bad = await client.post("/api/v1/auth/login", json={"email": "operator@test.local", "password": "yanlis"})
    assert bad.status_code == 401 and bad.json()["error"]["code"] == "INVALID_CREDENTIALS"
    v = await client.post("/api/v1/auth/register", json={"fullName": "A", "email": "x", "password": "kisa", "kvkkConsent": True})
    assert v.status_code == 422 and v.json()["error"]["code"] == "VALIDATION_ERROR"


async def test_refresh_rotation_detects_reuse(client, fx):
    r = await login(client, "vatandas0@test.local")
    old = r.cookies.get("kg_refresh")
    assert old and r.json()["data"]["user"]["role"] == "CITIZEN"
    r2 = await client.post("/api/v1/auth/refresh")
    assert r2.status_code == 200 and r2.cookies.get("kg_refresh") != old
    newest = r2.cookies.get("kg_refresh")
    client.cookies.clear()
    stolen = await client.post("/api/v1/auth/refresh", cookies={"kg_refresh": old})
    assert stolen.status_code == 401
    client.cookies.clear()
    assert (await client.post("/api/v1/auth/refresh", cookies={"kg_refresh": newest})).status_code == 401  # aile iptal edildi


async def test_report_multipart_assign_and_media_access(client, ctx, fx):
    citizen = bearer(ctx, fx.citizens[0])
    files = [("photos", ("a.jpg", jpeg(), "image/jpeg"))]
    data = {"categoryId": str(fx.category.id), "latitude": str(BASE_POINT[0]), "longitude": str(BASE_POINT[1]), "description": "Okul önünde çukur var"}
    r = await client.post("/api/v1/reports", data=data, files=files, headers={**citizen, "Idempotency-Key": "http-test-0001"})
    assert r.status_code == 201, r.text
    issue_id = r.json()["data"]["issue"]["id"]
    op = bearer(ctx, fx.operator)
    lst = await client.get("/api/v1/issues", headers=op)
    assert lst.json()["data"]["items"][0]["lifecycle"] == "FIRST_TIME"
    sug = await client.get(f"/api/v1/work-orders/{issue_id}/team-suggestions", headers=op)
    top = sug.json()["data"]["suggestions"][0]
    assert top["recommended"] and top["team"]["name"] == "Asfalt Ekibi 2" and top["source"] == "FIELD"
    detail = await client.get(f"/api/v1/issues/{issue_id}", headers=op)
    url = detail.json()["data"]["attachments"][0]["url"]
    assert (await client.get(url, headers=citizen)).status_code == 200
    other = bearer(ctx, fx.citizens[1])
    assert (await client.get(url, headers=other)).status_code == 403
    track = await client.get(f"/api/v1/public/track/{r.json()['data']['issue']['trackingCode']}")
    assert track.status_code == 200 and "reporter" not in track.text
    mine = await client.get("/api/v1/reports/mine", headers=citizen)
    assert len(mine.json()["data"]["items"]) == 1


async def test_analytics_endpoints(client, ctx, fx):
    from app.modules.reports.schemas import CreateReportInput
    from app.modules.reports.service import create_or_merge_report

    for i, c in enumerate(fx.citizens):
        await create_or_merge_report(ctx, c, CreateReportInput(category_id=fx.category.id, latitude=BASE_POINT[0] + i * 0.001, longitude=BASE_POINT[1]))
    op = bearer(ctx, fx.operator)
    bs = await client.get("/api/v1/analytics/blind-spots?days=30&minScore=0", headers=op)
    body = bs.json()["data"]
    assert bs.status_code == 200 and body["summary"]["totalIssues"] == 4 and body["heatmap"]["points"]
    assert all("giStar" in f["properties"] for f in body["hexagons"]["features"])
    ch = await client.get("/api/v1/analytics/city-health?days=30", headers=op)
    assert ch.status_code == 200 and ch.json()["data"]["kpis"]["total"] == 4
    cit = bearer(ctx, fx.citizens[0])
    assert (await client.get("/api/v1/analytics/blind-spots", headers=cit)).status_code == 403
    assert fx.operator.role == UserRole.OPERATOR


async def test_mobile_client_gets_refresh_token_in_body(client, fx):
    r = await client.post("/api/v1/auth/login", json={"email": "saha@test.local", "password": PASSWORD}, headers={"X-Client": "mobile"})
    data = r.json()["data"]
    assert data["refreshToken"] and "kg_refresh" not in r.cookies
    client.cookies.clear()
    r2 = await client.post("/api/v1/auth/refresh", json={"refreshToken": data["refreshToken"]}, headers={"X-Client": "mobile"})
    assert r2.status_code == 200 and r2.json()["data"]["refreshToken"] != data["refreshToken"]
    reuse = await client.post("/api/v1/auth/refresh", json={"refreshToken": data["refreshToken"]}, headers={"X-Client": "mobile"})
    assert reuse.status_code == 401
    web = await client.post("/api/v1/auth/login", json={"email": "saha@test.local", "password": PASSWORD})
    assert web.json()["data"]["refreshToken"] is None and web.cookies.get("kg_refresh")
