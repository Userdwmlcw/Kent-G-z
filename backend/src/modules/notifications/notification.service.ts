import type { Prisma } from "../../generated/prisma/client.ts";
import type { NotificationType } from "../../generated/prisma/enums.ts";
import type { TransactionClient } from "../../lib/service-context.ts";

export interface NotificationMessage {
  type: NotificationType;
  title: string;
  body: string;
  payload: Prisma.InputJsonObject;
}

/** Bir sorunu takip eden vatandaşlar: bildirim yapanlar + "ben de gördüm" diyenler (tekil) */
export async function findIssueFollowers(tx: TransactionClient, issueId: string): Promise<string[]> {
  const [reporters, supporters] = await Promise.all([
    tx.report.findMany({ where: { issueId }, select: { reporterId: true }, distinct: ["reporterId"] }),
    tx.issueSupport.findMany({ where: { issueId }, select: { userId: true } }),
  ]);
  return [...new Set([...reporters.map((r) => r.reporterId), ...supporters.map((s) => s.userId)])];
}

export async function notifyUsers(
  tx: TransactionClient,
  userIds: readonly string[],
  message: NotificationMessage,
): Promise<string[]> {
  const recipients = [...new Set(userIds)];
  if (recipients.length === 0) return [];
  await tx.notification.createMany({
    data: recipients.map((userId) => ({
      userId,
      type: message.type,
      title: message.title,
      body: message.body,
      payload: message.payload,
    })),
  });
  return recipients;
}

/** Sorunu takip eden tüm vatandaşlara uygulama içi bildirim düşer (işlemi yapan hariç) */
export async function notifyIssueFollowers(
  tx: TransactionClient,
  issueId: string,
  message: NotificationMessage,
  excludeUserIds: readonly string[] = [],
): Promise<string[]> {
  const followers = await findIssueFollowers(tx, issueId);
  const excluded = new Set(excludeUserIds);
  return notifyUsers(
    tx,
    followers.filter((id) => !excluded.has(id)),
    message,
  );
}
