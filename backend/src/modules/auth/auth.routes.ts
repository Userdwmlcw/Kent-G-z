import argon2 from "argon2";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ok } from "../../lib/api-response.ts";
import { AppError, notFound } from "../../lib/errors.ts";
import type { ServiceContext } from "../../lib/service-context.ts";

const loginSchema = z.object({
  email: z.email().max(254).transform((v) => v.toLowerCase().trim()),
  password: z.string().min(1).max(256),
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
