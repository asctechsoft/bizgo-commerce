import { createInterface } from 'node:readline';
import { PrismaClient } from '@bizgo/db';
import { resetMfaByCli } from '../auth/mfa-reset';

function ask(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const email = (
    process.env.MFA_RESET_EMAIL ?? (await ask('Staff email to reset MFA for: '))
  ).trim();
  const prisma = new PrismaClient();
  try {
    const { userId, hadMfa } = await resetMfaByCli(prisma, { email });
    console.log(
      hadMfa
        ? `MFA removed for ${userId} and all sessions revoked. Sign in with the password and enrol a new authenticator.`
        : `${userId} had no second factor enrolled; sessions revoked. Nothing else changed.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
