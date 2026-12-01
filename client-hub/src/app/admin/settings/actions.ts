'use server';
import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth';
import { parseMoney, text } from '@/lib/format';

const KEY = /^[a-z0-9_]{2,60}$/;

/** Catalog edits change DEFAULTS only. Sent contracts are frozen text and never change. */
export async function updatePackage(fd: FormData) {
  const me = await requireAdmin();
  const key = String(fd.get('key'));
  if (!KEY.test(key)) return;
  const months = Number(fd.get('min_months'));
  await me.supabase
    .from('catalog_packages')
    .update({
      name: text(fd, 'name', 120) || key,
      description: text(fd, 'description', 400),
      contract_text: text(fd, 'contract_text', 1000),
      setup_cents: parseMoney(fd.get('setup')),
      monthly_cents: parseMoney(fd.get('monthly')),
      min_months: Number.isInteger(months) ? Math.min(24, Math.max(0, months)) : 0,
      active: fd.get('active') === 'on',
    })
    .eq('key', key);
  revalidatePath('/admin/settings');
}

export async function updateItem(fd: FormData) {
  const me = await requireAdmin();
  const key = String(fd.get('key'));
  if (!KEY.test(key)) return;
  await me.supabase
    .from('catalog_items')
    .update({
      label: text(fd, 'label', 120) || key,
      contract_text: text(fd, 'contract_text', 1000) || key,
      included: fd.get('included') === 'on',
      price_cents: parseMoney(fd.get('price')),
      default_on: fd.get('default_on') === 'on',
      active: fd.get('active') === 'on',
    })
    .eq('key', key);
  revalidatePath('/admin/settings');
}

function slug(s: string) {
  return s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .join('_');
}

export async function addItem(fd: FormData) {
  const me = await requireAdmin();
  const family = String(fd.get('package_key'));
  const label = text(fd, 'label', 120);
  if (!KEY.test(family) || !label) return;
  const candidate = `${family}_${slug(label)}`.slice(0, 60);
  await me.supabase.from('catalog_items').insert({
    key: KEY.test(candidate) ? candidate : `${family}_${Date.now()}`,
    package_key: family,
    label,
    contract_text: text(fd, 'contract_text', 1000) || label,
    included: fd.get('included') === 'on',
    price_cents: parseMoney(fd.get('price')),
    unit: fd.get('unit') === 'monthly' ? 'monthly' : 'one_time',
    sort: 500,
  });
  revalidatePath('/admin/settings');
}
