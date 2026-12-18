import { Inject, Injectable, Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import type { IdentityType } from '@bizgo/db';
import { AppError } from '@bizgo/shared';
import { APP_CONFIG, type AppConfig } from '../config/env';
import { MessageTransport, type OutboundMessage } from './message-transport';
import { OTP_TTL_MS } from './otp.service';

/** Builds the nodemailer transport; replaced in tests so no network is touched. */
export abstract class MailerFactory {
  abstract create(config: AppConfig): Pick<Transporter, 'sendMail'>;
}

@Injectable()
export class NodemailerFactory extends MailerFactory {
  create(config: AppConfig): Pick<Transporter, 'sendMail'> {
    return createTransport({
      host: config.SMTP_HOST as string,
      port: config.SMTP_PORT,
      secure: config.SMTP_SECURE,
      requireTLS: !config.SMTP_SECURE, // never fall back to plain text on port 587
      auth: { user: config.SMTP_USER as string, pass: config.SMTP_PASSWORD as string },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
  }
}

export function smtpConfigured(config: AppConfig): boolean {
  return !!(config.SMTP_HOST && config.SMTP_USER && config.SMTP_PASSWORD && config.SMTP_FROM);
}

/**
 * Delivers OTP and recovery messages by e-mail (ADR-0022). SMS is not available (no provider, D15), so a phone
 * number is refused up front instead of creating a code nobody can receive. The code is only ever in the mail body:
 * never in an API response and never in a log line.
 */
@Injectable()
export class SmtpTransport extends MessageTransport {
  private readonly log = new Logger('SmtpTransport');
  private mailer: Pick<Transporter, 'sendMail'> | null = null;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly factory: MailerFactory,
  ) {
    super();
  }

  isConfigured(): boolean {
    return smtpConfigured(this.config);
  }

  override assertCanDeliver(type: IdentityType): void {
    this.assertConfigured();
    if (type !== 'EMAIL') {
      throw new AppError(
        'OTP_DELIVERY_NOT_CONFIGURED',
        'Hiện chỉ gửi được mã xác thực qua email. Vui lòng dùng email hoặc đăng nhập bằng Google.',
      );
    }
  }

  async send(message: OutboundMessage): Promise<void> {
    this.assertCanDeliver(message.targetType);
    this.mailer ??= this.factory.create(this.config);
    const { subject, text } = this.compose(message);
    try {
      await this.mailer.sendMail({
        from: this.config.SMTP_FROM,
        to: message.target,
        subject,
        text,
      });
    } catch (e) {
      // Log the failure class only: the SMTP error text can echo the recipient or credentials hints.
      this.log.error(
        `could not deliver ${message.kind}: ${(e as { code?: string }).code ?? 'SMTP error'}`,
      );
      throw new AppError(
        'OTP_DELIVERY_NOT_CONFIGURED',
        'Chưa gửi được email xác thực. Vui lòng thử lại sau hoặc liên hệ BizGo.',
      );
    }
  }

  private compose(m: OutboundMessage): { subject: string; text: string } {
    if (m.kind === 'OTP') {
      const minutes = OTP_TTL_MS / 60_000;
      return {
        subject: 'Mã xác thực BizGo',
        text:
          `Mã xác thực BizGo của bạn là: ${m.code}\n\n` +
          `Mã có hiệu lực trong ${minutes} phút. Không chia sẻ mã này với bất kỳ ai, ` +
          `kể cả người tự nhận là nhân viên BizGo.\n\n` +
          `Nếu bạn không yêu cầu mã này, hãy bỏ qua email này.\n`,
      };
    }
    const base = this.config.ADMIN_BASE_URL?.replace(/\/+$/, '');
    if (m.kind === 'MFA_RECOVERY_REQUESTED') {
      const link = base
        ? `${base}/admin/mfa-recovery?token=${m.recoveryToken}`
        : `Mã yêu cầu (dán vào trang khôi phục xác thực): ${m.recoveryToken}`;
      const when = m.readyAt
        ? m.readyAt.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
        : 'sau thời gian chờ';
      return {
        subject: 'Cảnh báo: yêu cầu khôi phục xác thực hai lớp BizGo',
        text:
          `Có người vừa yêu cầu đặt lại xác thực hai lớp cho tài khoản này (đã nhập đúng mật khẩu).\n\n` +
          `Yêu cầu chỉ có hiệu lực từ ${when}. Trước thời điểm đó chưa có gì thay đổi.\n\n` +
          `NẾU KHÔNG PHẢI BẠN: mở liên kết dưới đây và bấm "Huỷ yêu cầu", sau đó đổi mật khẩu ngay.\n` +
          `NẾU LÀ BẠN: đợi đến thời điểm trên, mở lại liên kết, nhập mật khẩu và xác nhận.\n\n` +
          `${link}\n\n` +
          `Đăng nhập thành công bằng ứng dụng xác thực hoặc mã khôi phục cũng tự huỷ yêu cầu này.\n`,
      };
    }
    if (m.kind === 'MFA_RECOVERY_COMPLETED') {
      return {
        subject: 'Xác thực hai lớp BizGo đã được đặt lại',
        text:
          `Xác thực hai lớp của tài khoản này vừa được đặt lại theo yêu cầu khôi phục. ` +
          `Mọi thiết bị đã bị đăng xuất; lần đăng nhập sau sẽ phải cài lại ứng dụng xác thực.\n\n` +
          `Nếu không phải bạn, hãy đổi mật khẩu và liên hệ BizGo ngay.\n`,
      };
    }
    const how = base
      ? `Đặt lại mật khẩu tại: ${base}/admin/reset-password?token=${m.resetToken}`
      : `Mã đặt lại mật khẩu (dán vào trang đặt lại mật khẩu): ${m.resetToken}`;
    return {
      subject: 'Đặt lại mật khẩu BizGo',
      text:
        `${how}\n\nLiên kết chỉ dùng được một lần và hết hạn sau 30 phút.\n` +
        `Nếu bạn không yêu cầu, hãy bỏ qua email này; mật khẩu của bạn không thay đổi.\n`,
    };
  }
}
