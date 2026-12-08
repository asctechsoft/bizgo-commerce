import { Injectable } from '@nestjs/common';
import {
  AppError,
  PERMISSIONS,
  ROLE_CODES,
  ROLE_REALM,
  MFA_REQUIRED_ROLES,
  type Permission,
  type RoleCode,
} from '@bizgo/shared';
import type { AuthContext } from '../auth/auth.types';
import { maskIdentity, normalizeIdentity } from '../auth/identity';
import {
  assertPasswordPolicy,
  generateTemporaryPassword,
  PasswordService,
} from '../auth/password.service';
import { SessionService } from '../auth/session.service';
import { AuditService } from '../infra/audit.service';
import { PrismaService } from '../infra/prisma.service';

type Meta = { ip: string | null; ua: string | null; requestId: string };

/** Customer roles never belong to the staff directory. */
const CUSTOMER_ROLES: readonly RoleCode[] = ['CUSTOMER', 'WHOLESALE_CUSTOMER'];
export const STAFF_ROLE_CODES: readonly RoleCode[] = ROLE_CODES.filter(
  (r) => !CUSTOMER_ROLES.includes(r),
);

export interface StaffUserDto {
  id: string;
  email: string | null;
  displayName: string;
  status: string;
  role: RoleCode | null;
  roles: RoleCode[];
  realms: string[];
  lastLoginAt: Date | null;
  createdAt: Date;
  mustChangePassword: boolean;
  mfaEnrolled: boolean;
}

export interface StaffRoleDto {
  code: RoleCode;
  realm: string;
  mfaRequired: boolean;
  permissions: Permission[];
}

/**
 * Staff directory for the OWNER (ADR-0019): create staff with a temporary password, change role, lock and
 * unlock, hand out a new temporary password. Every write is audited and revokes the target's sessions where
 * their access changes. Guard rails keep the shop from locking itself out: nobody changes their own role or
 * status here and the last active OWNER cannot be demoted or locked.
 */
@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<StaffUserDto[]> {
    const users = await this.prisma.user.findMany({
      where: {
        deletedAt: null,
        roles: { some: { role: { code: { in: [...STAFF_ROLE_CODES] } } } },
      },
      include: {
        roles: { include: { role: true } },
        identities: true,
        mfaCredential: true,
      },
      orderBy: { createdAt: 'asc' },
    });
    return users.map((u) => this.toDto(u));
  }

  /** Staff roles with the permissions the database grants them today (the runtime source of truth). */
  async roles(): Promise<StaffRoleDto[]> {
    const rows = await this.prisma.role.findMany({
      where: { code: { in: [...STAFF_ROLE_CODES] } },
      include: { permissions: { include: { permission: true } } },
    });
    const known = new Set<string>(PERMISSIONS);
    return STAFF_ROLE_CODES.flatMap((code) => {
      const row = rows.find((r) => r.code === code);
      if (!row) return [];
      return [
        {
          code,
          realm: ROLE_REALM[code],
          mfaRequired: MFA_REQUIRED_ROLES.includes(code),
          permissions: row.permissions
            .map((p) => p.permission.code)
            .filter((c): c is Permission => known.has(c))
            .sort(),
        },
      ];
    });
  }

  async create(
    actor: AuthContext,
    input: { email: string; displayName: string; roleCode: RoleCode },
    meta: Meta,
  ): Promise<{ user: StaffUserDto; temporaryPassword: string }> {
    this.assertStaffRole(input.roleCode);
    const email = normalizeIdentity('EMAIL', input.email);
    const displayName = input.displayName.trim();
    if (displayName.length < 2) {
      throw new AppError('VALIDATION_ERROR', 'Tên hiển thị cần ít nhất 2 ký tự.');
    }
    const taken = await this.prisma.identity.findUnique({
      where: { type_valueNorm: { type: 'EMAIL', valueNorm: email } },
    });
    if (taken) throw new AppError('EMAIL_OR_PHONE_TAKEN', 'Email này đã được sử dụng.');
    const role = await this.prisma.role.findUniqueOrThrow({ where: { code: input.roleCode } });
    const temporaryPassword = generateTemporaryPassword(email);
    const hash = await this.passwords.hash(temporaryPassword);
    const created = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.create({
        data: {
          displayName,
          status: 'ACTIVE',
          mustChangePassword: true,
          identities: { create: { type: 'EMAIL', valueNorm: email, verifiedAt: new Date() } },
          passwordCredential: { create: { hash } },
          roles: { create: { roleId: role.id } },
        },
        include: { roles: { include: { role: true } }, identities: true, mfaCredential: true },
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          actorRole: actor.roles.join(','),
          action: 'staff.created',
          entityType: 'user',
          entityId: u.id,
          after: { role: input.roleCode, email: maskIdentity('EMAIL', email) },
          requestId: meta.requestId,
        },
        tx,
      );
      return u;
    });
    return { user: this.toDto(created), temporaryPassword };
  }

  async update(
    actor: AuthContext,
    id: string,
    input: { displayName?: string; roleCode?: RoleCode },
    meta: Meta,
  ): Promise<StaffUserDto> {
    const target = await this.staffOrThrow(id);
    const current = this.primaryRole(target.roles.map((r) => r.role.code));
    const displayName = input.displayName?.trim();
    if (displayName !== undefined && displayName.length < 2) {
      throw new AppError('VALIDATION_ERROR', 'Tên hiển thị cần ít nhất 2 ký tự.');
    }
    const roleChanges = input.roleCode !== undefined && input.roleCode !== current;
    if (roleChanges) {
      if (!actor.permissions.has('role:manage')) {
        throw new AppError('FORBIDDEN', 'Bạn không có quyền thay đổi vai trò.');
      }
      this.assertStaffRole(input.roleCode as RoleCode);
      if (id === actor.userId) {
        throw new AppError('ACCOUNT_PROTECTED', 'Bạn không thể tự đổi vai trò của chính mình.');
      }
      if (current === 'OWNER') await this.assertNotLastOwner(id);
    }
    const role = roleChanges
      ? await this.prisma.role.findUniqueOrThrow({ where: { code: input.roleCode as RoleCode } })
      : null;
    await this.prisma.$transaction(async (tx) => {
      if (displayName !== undefined && displayName !== target.displayName) {
        await tx.user.update({ where: { id }, data: { displayName } });
      }
      if (role) {
        await tx.userRole.deleteMany({
          where: { userId: id, role: { code: { in: [...STAFF_ROLE_CODES] } } },
        });
        await tx.userRole.create({ data: { userId: id, roleId: role.id } });
      }
      await this.audit.record(
        {
          actorId: actor.userId,
          actorRole: actor.roles.join(','),
          action: 'staff.updated',
          entityType: 'user',
          entityId: id,
          before: { role: current, displayName: target.displayName },
          after: {
            role: roleChanges ? input.roleCode : current,
            displayName: displayName ?? target.displayName,
          },
          requestId: meta.requestId,
        },
        tx,
      );
    });
    // A different role may mean a different realm or permission set: sign the person out everywhere.
    if (roleChanges) await this.sessions.revokeAllForUser(id, 'ROLE_CHANGED');
    return this.toDto(await this.staffOrThrow(id));
  }

  async setStatus(
    actor: AuthContext,
    id: string,
    status: 'ACTIVE' | 'SUSPENDED',
    meta: Meta,
  ): Promise<StaffUserDto> {
    const target = await this.staffOrThrow(id);
    if (id === actor.userId) {
      throw new AppError('ACCOUNT_PROTECTED', 'Bạn không thể tự khóa tài khoản của chính mình.');
    }
    const allowedFrom = status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED';
    if (target.status !== allowedFrom) {
      throw new AppError(
        'INVALID_STATE_TRANSITION',
        status === 'SUSPENDED'
          ? 'Chỉ khóa được tài khoản đang hoạt động.'
          : 'Chỉ mở khóa được tài khoản đang bị khóa.',
      );
    }
    if (status === 'SUSPENDED' && this.hasRole(target, 'OWNER')) {
      await this.assertNotLastOwner(id);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { status } });
      await this.audit.record(
        {
          actorId: actor.userId,
          actorRole: actor.roles.join(','),
          action: status === 'SUSPENDED' ? 'staff.locked' : 'staff.unlocked',
          entityType: 'user',
          entityId: id,
          before: { status: target.status },
          after: { status },
          requestId: meta.requestId,
        },
        tx,
      );
    });
    if (status === 'SUSPENDED') await this.sessions.revokeAllForUser(id, 'ACCOUNT_LOCKED');
    return this.toDto(await this.staffOrThrow(id));
  }

  /** New temporary password for someone locked out or who forgot theirs; shown once to the OWNER. */
  async resetPassword(
    actor: AuthContext,
    id: string,
    meta: Meta,
  ): Promise<{ temporaryPassword: string }> {
    const target = await this.staffOrThrow(id);
    if (id === actor.userId) {
      throw new AppError(
        'ACCOUNT_PROTECTED',
        'Hãy dùng chức năng đổi mật khẩu cho tài khoản của chính bạn.',
      );
    }
    if (target.status !== 'ACTIVE') {
      throw new AppError(
        'INVALID_STATE_TRANSITION',
        'Chỉ cấp lại mật khẩu cho tài khoản đang hoạt động. Hãy mở khóa trước.',
      );
    }
    const email = target.identities.find((i) => i.type === 'EMAIL')?.valueNorm;
    const temporaryPassword = generateTemporaryPassword(email);
    assertPasswordPolicy(temporaryPassword, email);
    const hash = await this.passwords.hash(temporaryPassword);
    await this.prisma.$transaction(async (tx) => {
      await tx.passwordCredential.upsert({
        where: { userId: id },
        update: { hash },
        create: { userId: id, hash },
      });
      await tx.user.update({ where: { id }, data: { mustChangePassword: true } });
      // A reset link requested earlier must not outlive the new temporary password.
      await tx.passwordResetToken.updateMany({
        where: { userId: id, usedAt: null },
        data: { usedAt: new Date() },
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          actorRole: actor.roles.join(','),
          action: 'staff.password_reset',
          entityType: 'user',
          entityId: id,
          requestId: meta.requestId,
        },
        tx,
      );
    });
    await this.sessions.revokeAllForUser(id, 'PASSWORD_RESET_BY_OWNER');
    return { temporaryPassword };
  }

  /**
   * Remove someone's authenticator and recovery codes so they enrol again at next sign-in (lost phone, lost
   * recovery codes). OWNER only, fresh MFA required at the route. Not for yourself: an OWNER who lost the
   * device uses the server-side break-glass command instead (ADR-0027).
   */
  async resetMfa(actor: AuthContext, id: string, meta: Meta): Promise<StaffUserDto> {
    const target = await this.staffOrThrow(id);
    if (id === actor.userId) {
      throw new AppError(
        'ACCOUNT_PROTECTED',
        'Không tự đặt lại xác thực của chính bạn được. Nếu mất thiết bị, hãy dùng lệnh khẩn cấp trên máy chủ.',
      );
    }
    const enrolled = target.mfaCredential;
    if (!enrolled) {
      throw new AppError('INVALID_STATE_TRANSITION', 'Tài khoản này chưa cài xác thực hai lớp.');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.mfaCredential.delete({ where: { userId: id } });
      await this.audit.record(
        {
          actorId: actor.userId,
          actorRole: actor.roles.join(','),
          action: 'staff.mfa_reset',
          entityType: 'user',
          entityId: id,
          before: { mfaEnrolled: !!enrolled.confirmedAt },
          after: { mfaEnrolled: false },
          requestId: meta.requestId,
        },
        tx,
      );
    });
    // Sessions that passed the old second factor must not outlive it.
    await this.sessions.revokeAllForUser(id, 'MFA_RESET_BY_OWNER');
    return this.toDto(await this.staffOrThrow(id));
  }

  // ───────────────────────────── helpers ─────────────────────────────

  private assertStaffRole(code: RoleCode): void {
    if (!STAFF_ROLE_CODES.includes(code)) {
      throw new AppError('VALIDATION_ERROR', 'Vai trò không hợp lệ cho tài khoản nhân viên.');
    }
  }

  private async staffOrThrow(id: string) {
    const user = await this.prisma.user.findFirst({
      where: {
        id,
        deletedAt: null,
        roles: { some: { role: { code: { in: [...STAFF_ROLE_CODES] } } } },
      },
      include: { roles: { include: { role: true } }, identities: true, mfaCredential: true },
    });
    if (!user) throw new AppError('NOT_FOUND', 'Không tìm thấy tài khoản nhân viên.');
    return user;
  }

  private hasRole(user: { roles: { role: { code: string } }[] }, code: RoleCode): boolean {
    return user.roles.some((r) => r.role.code === code);
  }

  /** The OWNER being demoted or locked must not be the only active one left. */
  private async assertNotLastOwner(excludeUserId: string): Promise<void> {
    const others = await this.prisma.user.count({
      where: {
        id: { not: excludeUserId },
        status: 'ACTIVE',
        deletedAt: null,
        roles: { some: { role: { code: 'OWNER' } } },
      },
    });
    if (others === 0) {
      throw new AppError(
        'ACCOUNT_PROTECTED',
        'Đây là tài khoản chủ sở hữu duy nhất đang hoạt động, không thể hạ quyền hoặc khóa.',
      );
    }
  }

  private primaryRole(codes: string[]): RoleCode | null {
    const staff = codes.filter((c): c is RoleCode =>
      (STAFF_ROLE_CODES as readonly string[]).includes(c),
    );
    return staff[0] ?? null;
  }

  private toDto(u: {
    id: string;
    displayName: string;
    status: string;
    lastLoginAt: Date | null;
    createdAt: Date;
    mustChangePassword: boolean;
    roles: { role: { code: string } }[];
    identities: { type: string; valueNorm: string }[];
    mfaCredential: { confirmedAt: Date | null } | null;
  }): StaffUserDto {
    const roles = u.roles
      .map((r) => r.role.code)
      .filter((c): c is RoleCode => (ROLE_CODES as readonly string[]).includes(c));
    const staffRoles = roles.filter((r) => STAFF_ROLE_CODES.includes(r));
    const email = u.identities.find((i) => i.type === 'EMAIL')?.valueNorm ?? null;
    return {
      id: u.id,
      email,
      displayName: u.displayName,
      status: u.status,
      role: staffRoles[0] ?? null,
      roles,
      realms: [...new Set(roles.map((r) => ROLE_REALM[r]))],
      lastLoginAt: u.lastLoginAt,
      createdAt: u.createdAt,
      mustChangePassword: u.mustChangePassword,
      mfaEnrolled: !!u.mfaCredential?.confirmedAt,
    };
  }
}
