'use client';

import { useTranslations } from 'next-intl';
import { Badge } from '@bizgo/ui-web';
import { AdminShell } from '@/components/AdminShell';
import { AuthGate, useBackoffice } from '@/components/AuthGate';
import { ChangePasswordForm } from '@/components/ChangePasswordForm';

function Account() {
  const t = useTranslations('account');
  const tr = useTranslations('accounts.roles');
  const { api, session } = useBackoffice();
  return (
    <AdminShell>
      <h1 className="m-0 text-2xl font-extrabold">{t('title')}</h1>
      <section className="mt-4 max-w-[520px] rounded-card border border-line bg-surface p-5">
        <p className="m-0 text-[16px] font-extrabold">{session.user.displayName}</p>
        <p className="m-0 mt-2 flex flex-wrap gap-2">
          {session.user.roles.map((r) => (
            <Badge key={r} tone="green">
              {tr(r)}
            </Badge>
          ))}
        </p>
      </section>
      <section className="mt-4 max-w-[520px] rounded-card border border-line bg-surface p-5">
        <h2 className="m-0 mb-1 text-lg font-extrabold">{t('passwordTitle')}</h2>
        <p className="mb-4 mt-0 text-[13px] text-muted">{t('passwordText')}</p>
        <ChangePasswordForm api={api} onDone={() => undefined} />
      </section>
    </AdminShell>
  );
}

export default function AccountPage() {
  return (
    <AuthGate realm="ADMIN">
      <Account />
    </AuthGate>
  );
}
