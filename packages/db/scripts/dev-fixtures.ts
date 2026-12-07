/**
 * DEV ONLY: loads clearly-marked TEST SKUs for ALL 82 source products so the whole shop can be clicked through
 * locally. Prices come from `src/fixtures/demo-prices.json` (editable; DEMO numbers, not commercial prices) and are
 * only applied to SKUs that are still at the demo price (prices edited in the back-office are kept; FIXTURES_REPRICE=1
 * forces the demo prices back). One SKU per unit listed in the source (e.g. "Kg / Bao / Bì"), 200 in stock, cost = 65%.
 *   pnpm --filter @bizgo/db dev:fixtures
 * Refused when APP_ENV=production. Never part of the real seed (ADR-0009/0013/0014).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import {
  createTestSku,
  unlockCheckoutForTests,
  assertFixturesAllowed,
} from '../src/fixtures/test-fixtures';
import { loadContentFixtures } from '../src/fixtures/content-fixtures';

const PRICES = JSON.parse(
  readFileSync(join(__dirname, '../src/fixtures/demo-prices.json'), 'utf8'),
) as { prices: Record<string, number>; compareAt?: Record<string, number> };

/** FIXTURES_REPRICE=1 re-applies demo prices over prices that were changed in the back-office. Off by default. */
const REPRICE = process.env.FIXTURES_REPRICE === '1';

const asciiCode = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^A-Za-z0-9]+/g, '')
    .toUpperCase();

async function main() {
  assertFixturesAllowed();
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const prisma = new PrismaClient();
  try {
    const products = await prisma.product.findMany({ orderBy: { sourceIndex: 'asc' } });
    let created = 0;
    let repriced = 0;
    let discounted = 0;
    for (const p of products) {
      const price = PRICES.prices[String(p.sourceIndex)];
      if (price === undefined) continue;
      const compareAt = PRICES.compareAt?.[String(p.sourceIndex)];
      const units = [
        ...new Set(
          p.sourceUnitText
            .split('/')
            .map((u) => u.trim())
            .filter(Boolean),
        ),
      ];
      for (const unit of units.length ? units : ['Gói']) {
        const sku = `TEST-BIZ-${String(p.sourceIndex).padStart(3, '0')}-${asciiCode(unit)}`;
        const existing = await prisma.productVariant.findUnique({ where: { sku } });
        if (!existing) {
          await createTestSku(prisma, {
            productId: p.id,
            sku,
            packLabel: unit,
            priceVnd: BigInt(price),
            ...(compareAt === undefined ? {} : { compareAtVnd: BigInt(compareAt) }),
            costVnd: BigInt(Math.round(price * 0.65)),
            stock: 200n,
          });
          created++;
          continue;
        }
        const now = new Date();
        const current = await prisma.priceRule.findFirst({
          where: {
            variantId: existing.id,
            channel: 'RETAIL',
            validFrom: { lte: now },
            OR: [{ validTo: null }, { validTo: { gt: now } }],
          },
          orderBy: { validFrom: 'desc' },
        });
        if (
          current &&
          current.unitPriceVnd === BigInt(price) &&
          current.compareAtVnd === null &&
          compareAt !== undefined
        ) {
          // still the demo price and no discount yet: add the demo original price in place
          await prisma.priceRule.update({
            where: { id: current.id },
            data: { compareAtVnd: BigInt(compareAt) },
          });
          discounted++;
          continue;
        }
        // A price changed in the back-office is the owner's data: only overwrite it when explicitly asked.
        if (current && !REPRICE) continue;
        if (!current || current.unitPriceVnd !== BigInt(price)) {
          await prisma.$transaction(async (tx) => {
            if (current)
              await tx.priceRule.update({
                where: { id: current.id },
                data: { validTo: new Date(now.getTime() - 1000) },
              });
            await tx.priceRule.create({
              data: {
                variantId: existing.id,
                channel: 'RETAIL',
                minQty: 1,
                unitPriceVnd: BigInt(price),
                ...(compareAt === undefined ? {} : { compareAtVnd: BigInt(compareAt) }),
                validFrom: now,
              },
            });
          });
          repriced++;
        }
      }
    }
    // legacy 3-sample fixtures (pre-ADR-0014) are superseded by the per-unit SKUs above
    await prisma.productVariant.updateMany({
      where: { sku: { startsWith: 'TEST-DEMO-' }, status: 'ACTIVE' },
      data: { status: 'ARCHIVED' },
    });
    await unlockCheckoutForTests(prisma, {
      provinces: ['Hà Nội', 'Hồ Chí Minh'],
      shipping: 'MANUAL_QUOTE',
    });
    const content = await loadContentFixtures(prisma);
    console.log(
      `TEST content: ${content.articles} sample articles, site info ${content.siteInfo ? 'seeded (placeholders)' : 'left as configured'}.`,
    );
    console.log(
      `TEST fixtures: ${created} new TEST SKUs, ${repriced} repriced, ${discounted} given a demo original price (demo-prices.json; back-office prices are kept unless FIXTURES_REPRICE=1); checkout unlocked for Hà Nội / Hồ Chí Minh (COD, phí ship báo sau).`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
