import argon2 from "argon2";
import { randomBytes } from "node:crypto";
import { UserRole } from "../../generated/prisma/enums.ts";
import type { Actor, ServiceContext } from "../../lib/service-context.ts";

let cached: { email: string; actor: Actor } | null = null;

/**
 * Sensör ve drone kaynaklı otomatik kayıtları açan "KentGöz Otomasyon" kullanıcısı.
 * Yoksa oluşturulur; şifresi rastgele olduğundan bu hesapla giriş yapılamaz.
 */
export async function systemActor(ctx: ServiceContext): Promise<Actor> {
  const email = ctx.config.SYSTEM_USER_EMAIL;
  if (cached?.email === email) {
    const exists = await ctx.prisma.user.count({ where: { id: cached.actor.id } });
    if (exists) return cached.actor;
  }
  const now = ctx.now();
  const user = await ctx.prisma.user.upsert({
    where: { email },
    update: {},
    create: {
      email,
      fullName: "KentGöz Otomasyon",
      role: UserRole.OPERATOR,
      passwordHash: await argon2.hash(randomBytes(32).toString("hex")),
      emailVerifiedAt: now,
      kvkkConsentAt: now,
    },
    select: { id: true, role: true, departmentId: true },
  });
  const actor: Actor = { id: user.id, role: user.role, departmentId: user.departmentId };
  cached = { email, actor };
  return actor;
}
