#!/usr/bin/env node
/**
 * Scaffold a Development Package (docs/process/DEV_WORKFLOW.md).
 *   node scripts/dev-package.mjs new <slug> "<Title>"
 * Creates docs/dev-packages/DP-NNN-<slug>/ from docs/dev-packages/_templates (NNN = next free number).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [cmd, slug, ...titleParts] = process.argv.slice(2);
if (cmd !== 'new' || !slug || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
  console.error('usage: node scripts/dev-package.mjs new <kebab-slug> "<Title>"');
  process.exit(2);
}
const title = titleParts.join(' ').trim() || slug;

const root = path.join('docs', 'dev-packages');
const templates = path.join(root, '_templates');
if (!existsSync(templates)) throw new Error(`Missing ${templates}`);

const used = readdirSync(root)
  .map((d) => /^DP-(\d+)-/.exec(d)?.[1])
  .filter(Boolean)
  .map(Number);
const id = `DP-${String((used.length ? Math.max(...used) : 0) + 1).padStart(3, '0')}`;
const dir = path.join(root, `${id}-${slug}`);
mkdirSync(dir);

const today = new Date().toISOString().slice(0, 10);
for (const file of readdirSync(templates)) {
  const text = readFileSync(path.join(templates, file), 'utf-8')
    .replaceAll('{{ID}}', id)
    .replaceAll('{{TITLE}}', title)
    .replaceAll('{{DATE}}', today);
  writeFileSync(path.join(dir, file), text);
}
console.log(
  `Created ${dir}\nNext: fill PLAN.md, get it approved, then CONTEXT.md. See docs/process/DEV_WORKFLOW.md.`,
);
