import { validateAccountSlug } from '@domain/ledger';
import type {
  LedgerRepositoryPort,
  NotificationDriverPort,
} from '@domain/ports';
import type { Account } from '@domain/types';
import { runWriteAlertCheck } from './commitTransaction';
import { syncNotifications } from './syncNotifications';

export async function createProject(params: {
  repo: LedgerRepositoryPort;
  name: string;
  slug: string;
  lowBalanceFloorMillimes?: bigint | null;
  budgetAlertPct?: number | null;
  generateId: () => string;
  nowIso?: string;
}): Promise<Account> {
  const cleanName = params.name.trim();
  if (!cleanName) {
    throw new Error('Project name cannot be empty.');
  }
  const normalizedSlug = validateAccountSlug(params.slug);
  const existingAccounts = await params.repo.listAccountsWithBalances(true);
  if (existingAccounts.some((acc) => acc.slug.toLowerCase() === normalizedSlug)) {
    throw new Error(
      `A project with handle @${normalizedSlug} already exists. Choose a different handle.`
    );
  }
  if (
    params.budgetAlertPct !== undefined &&
    params.budgetAlertPct !== null &&
    (params.budgetAlertPct < 1 || params.budgetAlertPct > 100)
  ) {
    throw new Error('Budget alert percentage must be between 1 and 100.');
  }

  return params.repo.createProjectAccount({
    id: params.generateId(),
    name: cleanName,
    slug: normalizedSlug,
    lowBalanceFloorMillimes: params.lowBalanceFloorMillimes ?? null,
    budgetAlertPct: params.budgetAlertPct ?? null,
    nowIso: params.nowIso ?? new Date().toISOString(),
  });
}

export async function updateAccountThresholds(params: {
  repo: LedgerRepositoryPort;
  notifications?: NotificationDriverPort;
  accountId: string;
  patch: {
    name?: string;
    slug?: string;
    lowBalanceFloorMillimes?: bigint | null;
    budgetAlertPct?: number | null;
  };
  nowDate?: Date;
}): Promise<Account> {
  const nowDate = params.nowDate ?? new Date();
  const normalizedPatch: Parameters<LedgerRepositoryPort['updateAccount']>[1] = {
    updatedAt: nowDate.toISOString(),
  };

  if (params.patch.name !== undefined) normalizedPatch.name = params.patch.name.trim();
  if (params.patch.slug !== undefined) {
    const nextSlug = validateAccountSlug(params.patch.slug);
    const existingAccounts = await params.repo.listAccountsWithBalances(true);
    const conflict = existingAccounts.find(
      (acc) => acc.slug.toLowerCase() === nextSlug && acc.id !== params.accountId
    );
    if (conflict) {
      throw new Error(
        `A project with handle @${nextSlug} already exists. Choose a different handle.`
      );
    }
    normalizedPatch.slug = nextSlug;
  }
  if (params.patch.lowBalanceFloorMillimes !== undefined) {
    normalizedPatch.lowBalanceFloorMillimes = params.patch.lowBalanceFloorMillimes;
  }
  if (params.patch.budgetAlertPct !== undefined) {
    normalizedPatch.budgetAlertPct = params.patch.budgetAlertPct;
    // Immediately re-arm when threshold is modified; write-check below calibrates state
    normalizedPatch.budgetAlertArmed = true;
  }

  const updated = await params.repo.updateAccount(params.accountId, normalizedPatch);

  await runWriteAlertCheck({
    repo: params.repo,
    notifications: params.notifications,
    accountId: updated.id,
    triggerSource: 'setting_edit',
    nowDate,
  });

  return (await params.repo.getAccountById(updated.id)) ?? updated;
}

export async function archiveProject(params: {
  repo: LedgerRepositoryPort;
  notifications?: NotificationDriverPort;
  projectId: string;
  archive: boolean;
  nowDate?: Date;
}): Promise<Account> {
  const nowDate = params.nowDate ?? new Date();
  const updated = await params.repo.updateAccount(params.projectId, {
    archivedAt: params.archive ? nowDate.toISOString() : null,
    updatedAt: nowDate.toISOString(),
  });

  if (params.notifications) {
    await syncNotifications({
      repo: params.repo,
      notifications: params.notifications,
    });
  }

  return updated;
}
