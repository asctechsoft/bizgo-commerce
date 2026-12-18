import { Inject, Injectable, Logger } from '@nestjs/common';
import { AppError, MFA_REQUIRED_ROLES, type RoleCode } from '@bizgo/shared';
import { Clock } from '../common/clock';
import { bytes, randomToken, sha256 } from '../common/crypto';
import { APP_CONFIG, type AppConfig } from '../config/env';
import { AuditService } from '../infra/audit.service';
import { PrismaService } from '../infra/prisma.service';
import { RateLimiter } from '../infra/rate-limiter';
import { detectIdentityType, normalizeIdentity } from './identity';
import { MessageTransport } from './message-transport';
import { PasswordService } from './password.service';
import { SessionService } from './session.service';

const HOUR = 3_600_000;
/** A request that is never completed dies this long after it was made (ready time included). */
const LIFETIME_MS = 7 * 24 * HOUR;

export type MfaRecoveryState =
  | 'WAITING'
  | 'READY'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'INVALID';

export interface MfaRecoveryStatus {
  state: MfaRecoveryState;
  readyAt: string | null;
  expiresAt: string | null;
}

interface Meta {
  ip: string | null;
  requestId: string;
}

/**
 * Self-service recovery of a lost second factor (ADR-0031): e-mail + password start a request, a warning e-mail with
 * a cancel link goes out, the request becomes usable after a waiting period, and completing it (password again)
 * removes the authenticator and recovery codes so the next sign-in enrols a new one.
 */
@Injectable()
export class MfaRecoveryService {
  private readonly log = new Logger('MfaRecovery');

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly transport: MessageTransport,
    private readonly limiter: RateLimiter,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private get delayMs(): number {
    return this.config.MFA_RECOVERY_DELAY_HOURS * HOUR;
  }

  private ipLimit(n: number): number {
    return n * this.config.RATE_LIMIT_IP_MULTIPLIER;
  }

  private tokenHash(token: string) {
    return bytes(sha256(token));
  }

  private stateOf(r: {
    readyAt: Date;
    expiresAt: Date;
    cancelledAt: Date | null;
    completedAt: Date | null;
  }): MfaRecoveryState {
    if (r.completedAt) return 'COMPLETED';
    if (r.cancelledAt) return 'CANCELLED';
    const now = this.clock.now();
    if (now >= r.expiresAt) return 'EXPIRED';
    return now >= r.readyAt ? 'READY' : 'WAITING';
  }

  /** Always answers `{ accepted: true }` for well-formed input, so it cannot be used to find accounts. */
  async request(
    input: { identity: string; password: string },
    meta: Meta,
  ): Promise<{ accepted: true }> {
    this.transport.assertConfigured();
    let norm: string;
    try {
      const type = detectIdentityType(input.identity);
      this.transport.assertCanDeliver(type);
      if (type !== 'EMAIL') throw new Error('e-mail only');
      norm = normalizeIdentity(type, input.identity);
    } catch (e) {
      if (e instanceof AppError) throw e;
      await this.passwords.verifyDummy(input.password);
      return { accepted: true };
    }
    const ipHash = this.sessions.hashIp(meta.ip);
    await this.limiter.consume(`mfarec:req:ip:${ipHash ?? 'unknown'}`, this.ipLimit(10), 3600);
    await this.limiter.consume(`mfarec:req:id:${norm}`, 3, 3600);

    const identity = await this.prisma.identity.findUnique({
      where: { type_valueNorm: { type: 'EMAIL', valueNorm: norm } },
      include: {
        user: {
          include: {
            passwordCredential: true,
            roles: { include: { role: true } },
            mfaCredential: true,
          },
        },
      },
    });
    const user = identity?.user;
    const hash = user?.passwordCredential?.hash;
    const passwordOk = hash
      ? await this.passwords.verify(hash, input.password)
      : await this.passwords.verifyDummy(input.password);
    const roles = (user?.roles ?? []).map((r) => r.role.code as RoleCode);
    const eligible =
      !!user &&
      passwordOk &&
      !!identity?.verifiedAt &&
      user.status === 'ACTIVE' &&
      !user.deletedAt &&
      roles.some((r) => MFA_REQUIRED_ROLES.includes(r)) &&
      !!user.mfaCredential?.confirmedAt;
    if (!eligible || !user) {
      if (user) {
        await this.audit.record({
          actorId: user.id,
          action: 'auth.mfa_recovery_denied',
          entityType: 'user',
          entityId: user.id,
          requestId: meta.requestId,
          ipHash,
        });
      }
      return { accepted: true };
    }

    const now = this.clock.now();
    const token = randomToken(32);
    const readyAt = new Date(now.getTime() + this.delayMs);
    const row = await this.prisma.$transaction(async (tx) => {
      await tx.mfaRecoveryRequest.updateMany({
        where: { userId: user.id, cancelledAt: null, completedAt: null, expiresAt: { gt: now } },
        data: { cancelledAt: now, cancelReason: 'REPLACED' },
      });
      const created = await tx.mfaRecoveryRequest.create({
        data: {
          userId: user.id,
          tokenHash: this.tokenHash(token),
          requestedAt: now,
          readyAt,
          expiresAt: new Date(now.getTime() + LIFETIME_MS),
          ipHash,
        },
      });
      await this.audit.record(
        {
          actorId: user.id,
          action: 'auth.mfa_recovery_requested',
          entityType: 'user',
          entityId: user.id,
          after: { readyAt: readyAt.toISOString() },
          requestId: meta.requestId,
          ipHash,
        },
        tx,
      );
      return created;
    });
    try {
      await this.transport.send({
        kind: 'MFA_RECOVERY_REQUESTED',
        targetType: 'EMAIL',
        target: norm,
        recoveryToken: token,
        readyAt,
      });
    } catch (e) {
      // Nobody was warned, so the request must not exist: it would be a silent takeover path.
      await this.prisma.mfaRecoveryRequest.update({
        where: { id: row.id },
        data: { cancelledAt: this.clock.now(), cancelReason: 'MAIL_FAILED' },
      });
      throw e;
    }
    return { accepted: true };
  }

  async status(input: { token: string }, meta: Meta): Promise<MfaRecoveryStatus> {
    await this.limiter.consume(
      `mfarec:status:ip:${this.sessions.hashIp(meta.ip) ?? 'unknown'}`,
      this.ipLimit(60),
      900,
    );
    const r = await this.prisma.mfaRecoveryRequest.findUnique({
      where: { tokenHash: this.tokenHash(input.token) },
    });
    if (!r) return { state: 'INVALID', readyAt: null, expiresAt: null };
    return {
      state: this.stateOf(r),
      readyAt: r.readyAt.toISOString(),
      expiresAt: r.expiresAt.toISOString(),
    };
  }

  /** Cancelling is always safe, so anyone holding the link may do it. Idempotent. */
  async cancel(input: { token: string }, meta: Meta): Promise<{ cancelled: true }> {
    await this.limiter.consume(
      `mfarec:cancel:ip:${this.sessions.hashIp(meta.ip) ?? 'unknown'}`,
      this.ipLimit(30),
      900,
    );
    const r = await this.prisma.mfaRecoveryRequest.findUnique({
      where: { tokenHash: this.tokenHash(input.token) },
    });
    if (!r) throw new AppError('NOT_FOUND', 'Liên kết không hợp lệ hoặc đã hết hạn.');
    if (r.completedAt) {
      throw new AppError('INVALID_STATE_TRANSITION', 'Yêu cầu này đã được thực hiện.');
    }
    if (!r.cancelledAt) {
      const now = this.clock.now();
      const res = await this.prisma.mfaRecoveryRequest.updateMany({
        where: { id: r.id, cancelledAt: null, completedAt: null },
        data: { cancelledAt: now, cancelReason: 'LINK' },
      });
      if (res.count === 1) {
        await this.audit.record({
          actorId: r.userId,
          action: 'auth.mfa_recovery_cancelled',
          entityType: 'user',
          entityId: r.userId,
          after: { reason: 'LINK' },
          requestId: meta.requestId,
          ipHash: this.sessions.hashIp(meta.ip),
        });
      }
    }
    return { cancelled: true };
  }

  /** After the waiting period: password again, then the second factor is removed and every session ends. */
  async complete(input: { token: string; password: string }, meta: Meta): Promise<{ reset: true }> {
    const ipHash = this.sessions.hashIp(meta.ip);
    await this.limiter.consume(`mfarec:done:ip:${ipHash ?? 'unknown'}`, this.ipLimit(20), 900);
    const r = await this.prisma.mfaRecoveryRequest.findUnique({
      where: { tokenHash: this.tokenHash(input.token) },
      include: {
        user: {
          include: { passwordCredential: true, identities: { where: { type: 'EMAIL' } } },
        },
      },
    });
    if (!r) throw new AppError('NOT_FOUND', 'Liên kết không hợp lệ hoặc đã hết hạn.');
    const state = this.stateOf(r);
    if (state === 'WAITING') {
      throw new AppError(
        'INVALID_STATE_TRANSITION',
        'Chưa đến thời gian chờ. Vui lòng quay lại sau thời điểm ghi trong email.',
        [{ field: 'readyAt', message: r.readyAt.toISOString() }],
      );
    }
    if (state !== 'READY') {
      throw new AppError('INVALID_STATE_TRANSITION', 'Yêu cầu đã bị huỷ, đã hết hạn hoặc đã dùng.');
    }
    await this.limiter.consume(`mfarec:done:user:${r.userId}`, 5, 15 * 60);
    const hash = r.user.passwordCredential?.hash;
    const ok = hash
      ? await this.passwords.verify(hash, input.password)
      : await this.passwords.verifyDummy(input.password);
    if (!ok || r.user.status !== 'ACTIVE' || r.user.deletedAt) {
      throw new AppError('CREDENTIALS_INVALID', 'Mật khẩu không chính xác.');
    }

    const now = this.clock.now();
    await this.prisma.$transaction(async (tx) => {
      // Claim atomically: a request completes once, and a cancel that raced us wins.
      const claimed = await tx.mfaRecoveryRequest.updateMany({
        where: { id: r.id, cancelledAt: null, completedAt: null },
        data: { completedAt: now },
      });
      if (claimed.count !== 1) {
        throw new AppError('INVALID_STATE_TRANSITION', 'Yêu cầu đã bị huỷ hoặc đã dùng.');
      }
      await tx.mfaCredential.deleteMany({ where: { userId: r.userId } });
      await tx.session.updateMany({
        where: { userId: r.userId, revokedAt: null },
        data: { revokedAt: now, revokedReason: 'MFA_SELF_RECOVERY' },
      });
      await this.audit.record(
        {
          actorId: r.userId,
          action: 'auth.mfa_recovery_completed',
          entityType: 'user',
          entityId: r.userId,
          after: { mfaEnrolled: false },
          requestId: meta.requestId,
          ipHash,
        },
        tx,
      );
    });
    const email = r.user.identities[0]?.valueNorm;
    if (email) {
      // The reset already happened and is audited; a mail failure must not undo it or hide it from the caller.
      await this.transport
        .send({ kind: 'MFA_RECOVERY_COMPLETED', targetType: 'EMAIL', target: email })
        .catch((e: unknown) => this.log.error(`completion notice failed: ${String(e)}`));
    }
    return { reset: true };
  }
}
