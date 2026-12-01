import type { AppConfig } from "../config/env.ts";
import type { PrismaClient } from "../generated/prisma/client.ts";
import type { UserRole } from "../generated/prisma/enums.ts";
import type { StorageDriver } from "../modules/media/storage.ts";
import type { DomainEventBus } from "./domain-events.ts";

/** Servislerin ihtiyaç duyduğu bağımlılıklar — testlerde kolayca değiştirilebilir */
export interface ServiceContext {
  prisma: PrismaClient;
  storage: StorageDriver;
  events: DomainEventBus;
  config: AppConfig;
  now: () => Date;
}

/** Kimliği doğrulanmış, işlemi yapan kullanıcı */
export interface Actor {
  id: string;
  role: UserRole;
  departmentId: string | null;
}

export type TransactionClient = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];
