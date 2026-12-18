import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { APP_CONFIG, type AppConfig } from '../config/env';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { DevConsoleTransport, MessageTransport, UnconfiguredTransport } from './message-transport';
import { FirebaseKeySource, FirebaseTokenService, GoogleKeySource } from './firebase-token.service';
import { MfaRecoveryService } from './mfa-recovery.service';
import { MfaService } from './mfa.service';
import { OtpService } from './otp.service';
import { MailerFactory, NodemailerFactory, SmtpTransport } from './smtp-transport';
import { PasswordService } from './password.service';
import { SessionService } from './session.service';

@Module({
  controllers: [AuthController],
  providers: [
    PasswordService,
    SessionService,
    OtpService,
    MfaService,
    MfaRecoveryService,
    AuthService,
    FirebaseTokenService,
    { provide: FirebaseKeySource, useClass: GoogleKeySource },
    DevConsoleTransport,
    UnconfiguredTransport,
    SmtpTransport,
    { provide: MailerFactory, useClass: NodemailerFactory },
    {
      // Real e-mail when SMTP is configured (ADR-0022). Otherwise the dev console, only when explicitly enabled
      // outside production. Otherwise nothing: fail closed. SMS is still blocked on D15.
      provide: MessageTransport,
      inject: [APP_CONFIG, SmtpTransport, DevConsoleTransport, UnconfiguredTransport],
      useFactory: (
        config: AppConfig,
        smtp: SmtpTransport,
        dev: DevConsoleTransport,
        none: UnconfiguredTransport,
      ) => {
        if (smtp.isConfigured()) return smtp;
        return config.DEV_OTP_CONSOLE && !config.isProduction ? dev : none;
      },
    },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [SessionService, PasswordService, AuthService, MessageTransport, DevConsoleTransport],
})
export class AuthModule {}
