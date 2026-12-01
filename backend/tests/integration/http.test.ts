import argon2 from "argon2";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/app.ts";
import { config } from "../../src/config/env.ts";
import { UserRole } from "../../src/generated/prisma/enums.ts";
import { BASE_POINT, createTestEnv, makeJpeg, resetDatabase, seedFixtures, type Fixtures, type TestEnv } from "./helpers.ts";

let env: TestEnv;
let fx: Fixtures;
let app: FastifyInstance;
const PASSWORD = "Test!12345";

async function createLoginUser(email: string, role: UserRole, departmentId: string | null = null) {
  return env.prisma.user.create({
    data: {
      email,
      passwordHash: await argon2.hash(PASSWORD),
      fullName: email,
      role,
      departmentId,
      emailVerifiedAt: new Date(),
      kvkkConsentAt: new Date(),
    },
  });
}

async function login(email: string): Promise<string> {
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PASSWORD } });
  return res.json().data.accessToken as string;
}

function multipartBody(fields: Record<string, string>, files: Array<{ field: string; name: string; data: Buffer }>) {
  const boundary = "----kentgoz-test-boundary";
  const chunks: Buffer[] = [];
  for (const [key, value] of Object.entries(fields)) {
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`));
  }
  for (const file of files) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${file.field}"; filename="${file.name}"\r\nContent-Type: image/jpeg\r\n\r\n`,
      ),
      file.data,
      Buffer.from("\r\n"),
    );
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return { payload: Buffer.concat(chunks), headers: { "content-type": `multipart/form-data; boundary=${boundary}` } };
}

beforeAll(async () => {
  env = await createTestEnv();
  await resetDatabase(env.prisma);
  fx = await seedFixtures(env.prisma);
  await createLoginUser("vatandas@test.local", UserRole.CITIZEN);
  await createLoginUser("operator@test.local", UserRole.OPERATOR);
  await createLoginUser("analist@test.local", UserRole.ANALYST);
  const agent = await createLoginUser("saha@test.local", UserRole.FIELD_AGENT, fx.departmentId);
  await env.prisma.teamMember.create({ data: { teamId: fx.teamId, userId: agent.id } });
  app = await buildApp({ config, ctx: env.ctx, logger: false });
});

afterAll(async () => {
  await app.close();
  await env.close();
});

describe("HTTP API", () => {
  it("hatalı giriş standart hata zarfı döner", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "vatandas@test.local", password: "yanlis" },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({
      success: false,
      error: { code: "INVALID_CREDENTIALS", message: "E-posta veya şifre hatalı." },
    });
  });

  it("oturumsuz istek 401 UNAUTHORIZED", async () => {
    const res = await app.inject({ method: "POST", url: "/api/v1/reports", payload: {} });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe("UNAUTHORIZED");
  });

  it("geçersiz gövde 422 VALIDATION_ERROR ve alan ayrıntısı döner", async () => {
    const token = await login("vatandas@test.local");
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/reports",
      headers: { authorization: `Bearer ${token}` },
      payload: { categoryId: "abc", latitude: 200 },
    });
    expect(res.statusCode).toBe(422);
    const body = res.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.details.map((d: { field: string }) => d.field)).toEqual(
      expect.arrayContaining(["categoryId", "latitude", "longitude"]),
    );
  });

  it("uçtan uca: bildirim → atama → çözüm → vatandaş bildirimi → kör nokta raporu", async () => {
    const citizenToken = await login("vatandas@test.local");
    const operatorToken = await login("operator@test.local");
    const agentToken = await login("saha@test.local");

    const photo = await makeJpeg();
    const reportForm = multipartBody(
      { categoryId: fx.potholeCategoryId, latitude: String(BASE_POINT.latitude), longitude: String(BASE_POINT.longitude), isAnonymous: "false" },
      [{ field: "photos", name: "cukur.jpg", data: photo }],
    );
    const created = await app.inject({
      method: "POST",
      url: "/api/v1/reports",
      headers: { authorization: `Bearer ${citizenToken}`, "idempotency-key": "http-test-0001", ...reportForm.headers },
      payload: reportForm.payload,
    });
    expect(created.statusCode).toBe(201);
    const createdBody = created.json();
    expect(createdBody.success).toBe(true);
    expect(createdBody.data.outcome).toBe("CREATED");
    expect(createdBody.data.photoCount).toBe(1);
    const issueId = createdBody.data.issue.id as string;

    const assigned = await app.inject({
      method: "POST",
      url: `/api/v1/work-orders/${issueId}/assign`,
      headers: { authorization: `Bearer ${operatorToken}` },
      payload: { teamId: fx.teamId },
    });
    expect(assigned.statusCode).toBe(200);
    expect(assigned.json().data.issue.status).toBe("ASSIGNED");

    const forbidden = await app.inject({
      method: "POST",
      url: `/api/v1/work-orders/${issueId}/assign`,
      headers: { authorization: `Bearer ${citizenToken}` },
      payload: { teamId: fx.teamId },
    });
    expect(forbidden.statusCode).toBe(403);

    const mine = await app.inject({ method: "GET", url: "/api/v1/work-orders/mine", headers: { authorization: `Bearer ${agentToken}` } });
    expect(mine.json().data.items).toHaveLength(1);

    const resolveForm = multipartBody({ resolutionNote: "Çukur sıcak asfalt ile kapatıldı." }, [
      { field: "afterPhotos", name: "sonra.jpg", data: await makeJpeg("#222222") },
    ]);
    const resolved = await app.inject({
      method: "POST",
      url: `/api/v1/work-orders/${issueId}/resolve`,
      headers: { authorization: `Bearer ${agentToken}`, ...resolveForm.headers },
      payload: resolveForm.payload,
    });
    expect(resolved.statusCode).toBe(200);
    const resolvedBody = resolved.json();
    expect(resolvedBody.data.issue.status).toBe("RESOLVED");
    const photoUrl = resolvedBody.data.attachments[0].url as string;

    const media = await app.inject({ method: "GET", url: photoUrl, headers: { authorization: `Bearer ${citizenToken}` } });
    expect(media.statusCode).toBe(200);
    expect(media.headers["content-type"]).toBe("image/webp");

    const notifications = await app.inject({
      method: "GET",
      url: "/api/v1/notifications",
      headers: { authorization: `Bearer ${citizenToken}` },
    });
    const types = notifications.json().data.items.map((n: { type: string }) => n.type);
    expect(types).toEqual(expect.arrayContaining(["ISSUE_CREATED", "ISSUE_STATUS_CHANGED", "ISSUE_RESOLVED"]));

    const analystToken = await login("analist@test.local");
    const blind = await app.inject({
      method: "GET",
      url: "/api/v1/analytics/blind-spots?days=30&resolution=9&groups=ROAD&minScore=0",
      headers: { authorization: `Bearer ${analystToken}` },
    });
    expect(blind.statusCode).toBe(200);
    expect(blind.json().data.summary.totalIssues).toBe(1);

    const citizenAnalytics = await app.inject({
      method: "GET",
      url: "/api/v1/analytics/blind-spots",
      headers: { authorization: `Bearer ${citizenToken}` },
    });
    expect(citizenAnalytics.statusCode).toBe(403);
  });

  it("vatandaş kaydı, herkese açık takip ve komuta listesi", async () => {
    const weak = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { fullName: "Yeni Vatandaş", email: "yeni@test.local", password: "kisa", kvkkConsent: true },
    });
    expect(weak.statusCode).toBe(422);

    const reg = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { fullName: "Yeni Vatandaş", email: "yeni@test.local", password: "GuvenliSifre2026", kvkkConsent: true },
    });
    expect(reg.statusCode).toBe(201);
    const token = reg.json().data.accessToken as string;

    const dup = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { fullName: "Yeni Vatandaş", email: "yeni@test.local", password: "GuvenliSifre2026", kvkkConsent: true },
    });
    expect(dup.statusCode).toBe(409);

    const categories = await app.inject({ method: "GET", url: "/api/v1/public/categories" });
    expect(categories.json().data.items.length).toBeGreaterThan(0);

    // AUTO_VERIFY_EMAIL kapalıysa doğrulanmamış hesap bildirim yapamaz
    await env.prisma.user.update({ where: { email: "yeni@test.local" }, data: { emailVerifiedAt: new Date() } });
    const created = await app.inject({
      method: "POST",
      url: "/api/v1/reports",
      headers: { authorization: `Bearer ${token}` },
      payload: { categoryId: fx.lightCategoryId, latitude: 39.9195, longitude: 41.2235 },
    });
    expect(created.statusCode).toBe(201);
    const code = created.json().data.issue.trackingCode as string;

    const tracked = await app.inject({ method: "GET", url: `/api/v1/public/track/${code.toLowerCase()}` });
    expect(tracked.statusCode).toBe(200);
    const t = tracked.json().data;
    expect(t.statusLabel).toBe("Yeni");
    expect(t.lifecycle).toBe("FIRST_TIME");
    expect(t.timeline).toHaveLength(1);
    expect(JSON.stringify(t)).not.toContain("yeni@test.local");

    const missing = await app.inject({ method: "GET", url: "/api/v1/public/track/KG-26-ZZZZZZZZ" });
    expect(missing.statusCode).toBe(404);

    const operatorToken = await login("operator@test.local");
    const list = await app.inject({ method: "GET", url: "/api/v1/issues", headers: { authorization: `Bearer ${operatorToken}` } });
    const body = list.json().data;
    expect(body.items.find((i: { trackingCode: string }) => i.trackingCode === code)).toMatchObject({
      lifecycle: "FIRST_TIME",
      urgency: expect.any(String),
    });
    const detail = await app.inject({
      method: "GET",
      url: `/api/v1/issues/${created.json().data.issue.id}`,
      headers: { authorization: `Bearer ${operatorToken}` },
    });
    expect(detail.json().data.geo.directionsUrl).toContain("39.919500%2C41.223500");
    const citizenList = await app.inject({ method: "GET", url: "/api/v1/issues", headers: { authorization: `Bearer ${token}` } });
    expect(citizenList.statusCode).toBe(403);
  });

  it("bilinmeyen rota standart 404 zarfı döner", async () => {
    const res = await app.inject({ method: "GET", url: "/api/v1/yok" });
    expect(res.statusCode).toBe(404);
    expect(res.json().success).toBe(false);
    expect(res.json().error.code).toBe("NOT_FOUND");
  });
});
