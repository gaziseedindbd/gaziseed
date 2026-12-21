/**
 * One-time optimizer for oversized legacy homepage assets.
 *
 * Safe by default: without --apply this only downloads, optimizes in memory,
 * and reports the resulting byte sizes. It never uploads or changes database rows.
 *
 * To apply after reviewing the dry-run report:
 *   node scripts/optimize-legacy-homepage-images.mjs --apply
 *
 * Required env:
 *   SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY
 */
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';

const LIMIT = 450 * 1024;
const APPLY = process.argv.includes('--apply');
const ALLOWLIST = new Set([
  'site-logo-1788753475810.png',
  '1790929959815-vwh1s.webp',
  '1790931720542-m1y2.webp',
  '1790934104465-7morkn.webp',
  '1790934299971-vsnw3j.webp',
  '1790934484530-ihwxap.webp',
  '1790934686410-1c7i5v.webp',
  '1790934869437-ek0348.webp',
  '1790935130625-i49ls.webp',
  '1794409381956-u36oks.webp',
  '1793468686879-2p3is.webp',
  '1791348221391-oyz0u.webp',
  '1794406466893-a56xk41.webp',
  '1794402986035-vme.webp',
  '1794410358806-aqqmlr.webp',
  '1791389448437-ipo6t8f.webp',
  '1791117073420-993lg.webp',
  '1790352740660-3ioiob.webp',
  'purple-aster-ful.webp',
]);

const supabaseUrl = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceKey) {
  throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
}
const supabase = createClient(supabaseUrl, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const allowedHost = new URL(supabaseUrl).hostname;

function parseStorageUrl(value) {
  try {
    const url = new URL(value);
    if (url.hostname !== allowedHost) return null;
    const match = url.pathname.match(/^\/storage\/v1\/object\/public\/([^/]+)\/(.+)$/);
    if (!match) return null;
    return {
      bucket: decodeURIComponent(match[1]),
      objectPath: match[2].split('/').map(decodeURIComponent).join('/'),
      fileName: decodeURIComponent(match[2].split('/').pop()),
    };
  } catch {
    return null;
  }
}

async function optimize(bytes) {
  let pipeline = sharp(bytes, { limitInputPixels: 40_000_000, animated: false })
    .rotate()
    .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true });
  let quality = 84;
  let output = await pipeline.webp({ quality, effort: 6 }).toBuffer();
  while (output.length > LIMIT && quality > 68) {
    quality -= 4;
    output = await sharp(bytes, { limitInputPixels: 40_000_000, animated: false })
      .rotate()
      .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality, effort: 6 }).toBuffer();
  }
  if (output.length > LIMIT) {
    output = await sharp(bytes, { limitInputPixels: 40_000_000, animated: false })
      .rotate()
      .resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 68, effort: 6 }).toBuffer();
  }
  if (output.length > LIMIT) throw new Error('Still above 450 KB after fallback compression.');
  return output;
}

const targets = [];
const add = (table, id, field, value, index = null) => {
  if (typeof value !== 'string' || !value) return;
  const parsed = parseStorageUrl(value);
  if (!parsed || !ALLOWLIST.has(parsed.fileName)) return;
  targets.push({ table, id, field, value, index, ...parsed });
};

for (const { table, fields } of [
  { table: 'categories', fields: ['image', 'banner'] },
  { table: 'products', fields: ['image', 'images'] },
  { table: 'site_settings', fields: ['logo'] },
]) {
  const select = table === 'products'
    ? 'id,image,images'
    : table === 'categories'
      ? 'id,image,banner'
      : 'id,logo';
  const { data, error } = await supabase.from(table).select(select);
  if (error) throw new Error(`Failed to read ${table}: ${error.message}`);
  for (const row of data || []) {
    for (const field of fields) {
      const value = row[field];
      if (Array.isArray(value)) {
        value.forEach((url, index) => add(table, row.id, field, url, index));
      } else {
        add(table, row.id, field, value);
      }
    }
  }
}

const unique = new Map();
for (const target of targets) {
  const key = target.value;
  if (!unique.has(key)) unique.set(key, { ...target, refs: [] });
  unique.get(key).refs.push({ table: target.table, id: target.id, field: target.field, index: target.index });
}

console.log(`Mode: ${APPLY ? 'APPLY (uploads + DB reference updates)' : 'DRY RUN (no writes)'}`);
console.log(`Matched allowlisted references: ${targets.length}; unique source images: ${unique.size}`);

for (const item of unique.values()) {
  try {
    const response = await fetch(item.value);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const source = Buffer.from(await response.arrayBuffer());
    if (source.length <= LIMIT) {
      console.log(JSON.stringify({ file: item.fileName, sourceKB: +(source.length / 1024).toFixed(2), result: 'ALREADY_WITHIN_LIMIT', refs: item.refs.length }));
      continue;
    }
    const output = await optimize(source);
    console.log(JSON.stringify({ file: item.fileName, sourceKB: +(source.length / 1024).toFixed(2), optimizedKB: +(output.length / 1024).toFixed(2), refs: item.refs.length, result: APPLY ? 'READY_TO_UPDATE' : 'DRY_RUN' }));

    if (!APPLY) continue;

    const newPath = `optimized/legacy-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.webp`;
    const { error: uploadError } = await supabase.storage.from(item.bucket).upload(newPath, output, {
      contentType: 'image/webp',
      cacheControl: '31536000',
      upsert: false,
    });
    if (uploadError) throw new Error(`Storage upload failed: ${uploadError.message}`);
    const { data: publicData } = supabase.storage.from(item.bucket).getPublicUrl(newPath);
    const newUrl = publicData.publicUrl;

    for (const ref of item.refs) {
      const { data: row, error: readError } = await supabase.from(ref.table).select(ref.field).eq('id', ref.id).single();
      if (readError) throw new Error(`Could not re-read ${ref.table}/${ref.id}: ${readError.message}`);
      let patchValue = row[ref.field];
      if (Array.isArray(patchValue)) {
        patchValue = [...patchValue];
        if (patchValue[ref.index] !== item.value) throw new Error(`Concurrent change detected for ${ref.table}/${ref.id}/${ref.field}[${ref.index}]`);
        patchValue[ref.index] = newUrl;
      } else {
        if (patchValue !== item.value) throw new Error(`Concurrent change detected for ${ref.table}/${ref.id}/${ref.field}`);
        patchValue = newUrl;
      }
      const { error: updateError } = await supabase.from(ref.table).update({ [ref.field]: patchValue }).eq('id', ref.id);
      if (updateError) throw new Error(`DB update failed for ${ref.table}/${ref.id}: ${updateError.message}`);
    }
    console.log(JSON.stringify({ file: item.fileName, newUrl, updatedReferences: item.refs.length, result: 'APPLIED' }));
  } catch (error) {
    console.error(JSON.stringify({ file: item.fileName, result: 'ERROR', message: error instanceof Error ? error.message : String(error) }));
  }
}
