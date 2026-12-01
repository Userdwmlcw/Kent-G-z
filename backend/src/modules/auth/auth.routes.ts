import argon2 from "argon2";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ok } from "../../lib/api-response.ts";
import { UserRole } from "../../generated/prisma/enums.ts";
import { AppError, notFound } from "../../lib/errors.ts";
import type { ServiceContext } from "../../lib/service-context.ts";

const loginSchema = z.object({
  email: z.email().max(254).transform((v) => v.toLowerCase().trim()),
  password: z.string().min(1).max(256),
});

const registerSchema = z.object({
  fullName: z.string().trim().min(3).max(120),
  email: z.email().max(254).transform((v) => v.toLowerCase().trim()),
  password: z
    .string()
    .min(10, "Şifre en az 10 karakter olmalı")
    .max(256)
    .regex(/[A-Za-zÇĞİÖŞÜçğıöşü]/, "Şifre en az bir harf içermeli")
    .regex(/\d/, "Şifre en az bir rakam içermeli"),
  kvkkConsent: z.literal(true, { error: "KVKK aydınlatma metnini onaylamanız gerekir" }),
});

/** Kullanıcı yoksa da aynı sürede yanıt vermek için sahte özet (hesap numaralandırmaya karşı) */
const DUMMY_HASH = await argon2.hash("kentgoz-timing-equaliser");

export async function authRoutes(app: FastifyInstance, ctx: ServiceContext): Promise<void> {
  app.post(
    "/auth/login",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (request) => {
      const body = loginSchema.parse(request.body);
      const user = await ctx.prisma.user.findUnique({
        where: { email: body.email },
        include: { department: { select: { id: true, name: true } } },
      });
      const valid = await argon2.verify(user?.passwordHash ?? DUMMY_HASH, body.password);
      if (!user || !valid || !user.isActive || user.deletedAt) {
        throw new AppError("INVALID_CREDENTIALS", "E-posta veya şifre hatalı.");
      }
      await ctx.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: ctx.now() } });
      const accessToken = app.jwt.sign({ sub: user.id, role: user.role, dept: user.departmentId });
      return ok({
        accessToken,
        tokenType: "Bearer" as const,
        user: {
          id: user.id,
          fullName: user.fullName,
          email: user.email,
          role: user.role,
          department: user.department,
        },
      });
    },
  );

  /** Vatandaş kaydı */
  app.post(
    "/auth/register",
    { config: { rateLimit: { max: 5, timeWindow: "10 minutes" } } },
    async (request, reply) => {
      const body = registerSchema.parse(request.body);
      const existing = await ctx.prisma.user.findUnique({ where: { email: body.email }, select: { id: true } });
      if (existing) throw new AppError("CONFLICT", "Bu e-posta adresiyle zaten bir hesap var.");
      const now = ctx.now();
      const user = await ctx.prisma.user.create({
        data: {
          email: body.email,
          fullName: body.fullName,
          passwordHash: await argon2.hash(body.password),
          role: UserRole.CITIZEN,
          kvkkConsentAt: now,
          emailVerifiedAt: ctx.config.AUTO_VERIFY_EMAIL ? now : null,
        },
      });
      const accessToken = app.jwt.sign({ sub: user.id, role: user.role, dept: null });
      void reply.status(201);
      return ok({
        accessToken,
        tokenType: "Bearer" as const,
        user: { id: user.id, fullName: user.fullName, email: user.email, role: user.role, department: null },
        emailVerificationRequired: user.emailVerifiedAt === null,
      });
    },
  );

  app.get("/auth/me", { preHandler: [app.authenticate] }, async (request) => {
    const user = await ctx.prisma.user.findUnique({
      where: { id: request.user.id },
      select: {
        id: true,
        fullName: true,
        email: true,
        role: true,
        emailVerifiedAt: true,
        department: { select: { id: true, name: true } },
        teamMemberships: { select: { isLead: true, team: { select: { id: true, name: true } } } },
      },
    });
    if (!user) throw notFound("Kullanıcı");
    return ok(user);
  });
}
