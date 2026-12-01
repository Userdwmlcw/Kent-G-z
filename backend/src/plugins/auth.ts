import fastifyJwt from "@fastify/jwt";
import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from "fastify";
import fp from "fastify-plugin";
import { UserRole } from "../generated/prisma/enums.ts";
import { AppError } from "../lib/errors.ts";
import type { Actor } from "../lib/service-context.ts";

export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  dept: string | null;
}

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: AccessTokenPayload;
    user: Actor;
  }
}

declare module "fastify" {
  interface FastifyInstance {
    authenticate: preHandlerHookHandler;
  }
}

const ROLES = new Set<string>(Object.values(UserRole));

export const authPlugin = fp(
  async (app: FastifyInstance, opts: { secret: string; accessTtl: string }) => {
    await app.register(fastifyJwt, {
      secret: opts.secret,
      sign: { expiresIn: opts.accessTtl, algorithm: "HS256" },
      verify: { algorithms: ["HS256"] },
      formatUser: (payload) => {
        if (typeof payload.sub !== "string" || !ROLES.has(payload.role)) {
          throw new AppError("UNAUTHORIZED", "Geçersiz oturum anahtarı.");
        }
        return { id: payload.sub, role: payload.role, departmentId: payload.dept ?? null };
      },
    });

    app.decorate("authenticate", async function authenticate(request: FastifyRequest, _reply: FastifyReply) {
      try {
        await request.jwtVerify();
      } catch {
        throw new AppError("UNAUTHORIZED", "Oturum açmanız gerekiyor veya oturumunuzun süresi doldu.");
      }
    });
  },
  { name: "auth" },
);

/** Rol kontrolü — `authenticate` sonrasında kullanılır */
export function requireRoles(...roles: UserRole[]): preHandlerHookHandler {
  return async function roleGuard(request: FastifyRequest) {
    if (!roles.includes(request.user.role)) {
      throw new AppError("FORBIDDEN", "Bu işlem için yetkiniz yok.");
    }
  };
}
