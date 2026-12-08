import type { PrismaClient } from '@bizgo/db';
import { AppError } from '@bizgo/shared';
import { normalizeIdentity } from './identity';

/**
 * Break-glass reset of one staff account's second factor, run by whoever has server access (CLI only,
 * never an HTTP route): used when the OWNER lost both the authenticator and the recovery codes and no other
 * OWNER can reset it (ADR-0027). It removes the authenticator and recovery codes and signs the account out;
 * the password is untouched. The next sign-in forces a fresh enrolment. Recorded in the audit log.
 */
export async function resetMfaByCli(
  prisma: PrismaClient,
  input: { email: string },
): Promise<{ userId: string; hadMfa: boolean }> {
  const email = normalizeIdentity('EMAIL', input.email);
  const identity = await prisma.identity.findUnique({
    where: { type_valueNorm: { type: 'EMAIL', valueNorm: email } },
    include: { user: { include: { roles: { include: { role: true } } } } },
  });
  const user = identity?.user;
  if (!user || user.deletedAt) throw new AppError('NOT_FOUND', 'No account with that email.');
  const staff = user.roles.some(
    (r) => r.role.code !== 'CUSTOMER' && r.role.code !== 'WHOLESALE_CUSTOMER',
  );
  if (!staff) {
    throw new AppError('INVALID_STATE_TRANSITION', 'Only staff accounts have a second factor.');
  }
  const existing = await prisma.mfaCredential.findUnique({ where: { userId: user.id } });
  await prisma.$transaction(async (tx) => {
    await tx.mfaCredential.deleteMany({ where: { userId: user.id } });
    await tx.session.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: 'MFA_RESET_BY_CLI' },
    });
    await tx.auditLog.create({
      data: {
        action: 'auth.mfa_reset_cli',
        entityType: 'user',
        entityId: user.id,
        actorRole: 'SYSTEM_CLI',
        before: { mfaEnrolled: !!existing?.confirmedAt },
        after: { mfaEnrolled: false },
      },
    });
  });
  return { userId: user.id, hadMfa: !!existing };
}
