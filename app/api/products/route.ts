import { NextRequest, NextResponse } from 'next/server';
import { PRODUCT_SAFE_SELECT } from '@/lib/supabase/product-select';

const FALLBACK_URL = 'https://ufxsthshyebahkwbmioe.supabase.co';
const FALLBACK_KEY = 'sb_publishable_vCaz5OGrHocUTgpOXmE9xg_QVsuUJc0';

function getCountry(req: NextRequest): 'BD' | 'IN' {
  const queryCountry = req.nextUrl.searchParams.get('country')?.toUpperCase();
  const headerCountry = req.headers.get('x-gazi-country')?.toUpperCase();
  const cookieCountry = req.cookies.get('gazi_country_override')?.value?.toUpperCase();
  const platformCountry = (
    req.headers.get('x-vercel-ip-country') ||
    req.headers.get('cf-ipcountry') ||
    'BD'
  ).toUpperCase();

  if (queryCountry === 'IN' || queryCountry === 'BD') return queryCountry;
  if (headerCountry === 'IN' || headerCountry === 'BD') return headerCountry;
  if (cookieCountry === 'IN' || cookieCountry === 'BD') return cookieCountry;
  return platformCountry === 'IN' ? 'IN' : 'BD';
}

async function fetchProducts(url: URL, key: string, country: 'BD' | 'IN') {
  return fetch(url, {
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'x-gazi-country': country,
    },
    // Cache public catalog data server-side for five minutes; country is part of the cache key.
    next: { revalidate: 300 },
  });
}

export async function GET(req: NextRequest) {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || FALLBACK_URL;
    const configuredKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || '';
    const country = getCountry(req);

    const params = new URLSearchParams({
      // `products` grants only storefront-safe columns to browser roles. An
      // unrestricted `*` includes internal fields and fails after cost access
      // is revoked, even though this endpoint only needs public catalog data.
      select: PRODUCT_SAFE_SELECT,
      is_active: 'eq.true',
      is_ads_only: 'eq.false',
      country_code: `eq.${country}`,
      order: 'created_at.desc',
    });

    const url = new URL(`${supabaseUrl}/rest/v1/products`);
    url.search = params.toString();

    let response = await fetchProducts(url, configuredKey || FALLBACK_KEY, country);

    // If the Vercel environment key is stale/invalid, retry with the current
    // Supabase publishable key verified for this project.
    if (!response.ok && [401, 403].includes(response.status)) {
      response = await fetchProducts(url, FALLBACK_KEY, country);
    }

    if (!response.ok) {
      // Keep upstream database details out of the public response.
      console.error('[api/products] Supabase catalog request failed', {
        status: response.status,
      });
      return NextResponse.json(
        { error: 'Products are temporarily unavailable.' },
        { status: 502, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const products = await response.json();
    return NextResponse.json(products, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    console.error('[api/products] Catalog request failed', {
      errorType: error instanceof Error ? error.name : 'unknown',
    });
    return NextResponse.json(
      { error: 'Products are temporarily unavailable.' },
      { status: 502, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
