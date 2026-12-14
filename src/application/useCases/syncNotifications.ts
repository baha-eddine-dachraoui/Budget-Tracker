import { planNativeTriggers } from '@domain/alerts/alertPlanner';
import type {
  LedgerRepositoryPort,
  NotificationDriverPort,
} from '@domain/ports';

export async function syncNotifications(params: {
  repo: LedgerRepositoryPort;
  notifications: NotificationDriverPort;
}): Promise<{ scheduledCount: number }> {
  const [settings, bills, accounts] = await Promise.all([
    params.repo.getSettings(),
    params.repo.listRecurringBills(),
    params.repo.listAccountsWithBalances(true),
  ]);

  const archivedIds = new Set(
    accounts.filter((a) => a.archivedAt !== null).map((a) => a.id)
  );
  const planned = planNativeTriggers(settings, bills, archivedIds);
  await params.notifications.syncRepeatingTriggers(planned);
  return { scheduledCount: planned.length };
}
