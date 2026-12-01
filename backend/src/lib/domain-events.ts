import { EventEmitter } from "node:events";
import type { IssueStatus, NotificationType } from "../generated/prisma/enums.ts";

/**
 * Uygulama içi olay yolu. Olaylar yalnızca veritabanı işlemi (transaction) başarıyla
 * tamamlandıktan sonra yayınlanır. WebSocket yayını, e-posta gönderimi gibi yan etkiler
 * bu olaylara abone olur; böylece servis katmanı iletim kanallarını bilmez.
 */
export interface DomainEventMap {
  "issue.created": { issueId: string; trackingCode: string; departmentId: string; categoryId: string };
  "issue.merged": { issueId: string; reportId: string; reportCount: number; priorityScore: number };
  "issue.status_changed": {
    issueId: string;
    trackingCode: string;
    from: IssueStatus;
    to: IssueStatus;
    actorId: string;
  };
  "notification.created": { userIds: string[]; type: NotificationType; issueId: string };
}

export type DomainEventName = keyof DomainEventMap;

export class DomainEventBus {
  private readonly emitter = new EventEmitter({ captureRejections: true });

  emit<K extends DomainEventName>(name: K, payload: DomainEventMap[K]): void {
    this.emitter.emit(name, payload);
  }

  on<K extends DomainEventName>(name: K, listener: (payload: DomainEventMap[K]) => void): () => void {
    this.emitter.on(name, listener);
    return () => this.emitter.off(name, listener);
  }
}

/** İşlem içinde biriktirilen, commit sonrası yayınlanacak olaylar */
export class PendingEvents {
  private readonly queue: Array<() => void> = [];

  constructor(private readonly bus: DomainEventBus) {}

  add<K extends DomainEventName>(name: K, payload: DomainEventMap[K]): void {
    this.queue.push(() => this.bus.emit(name, payload));
  }

  flush(): void {
    for (const publish of this.queue.splice(0)) publish();
  }
}
