import { NextRequest, NextResponse } from 'next/server';

const FALLBACK_URL = 'https://ufxsthshyebahkwbmioe.supabase.co';
const FALLBACK_KEY = 'sb_publishable_vCaz5OGrHocUTgpOXmE9xg_QVsuUJc0';

function getCountry(): 'BD' {
  // Ignore query, browser headers, cookies and IP country while BD-only mode is active.
  return 'BD';
}

async function fetchCategories(url: URL, key: string, country: 'BD' | 'IN') {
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
    const configuredKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '';
    const country = getCountry();

    const url = new URL(`${supabaseUrl}/rest/v1/categories`);
    url.search = new URLSearchParams({
      select: '*',
      is_active: 'eq.true',
      country_code: `eq.${country}`,
      order: 'display_order.asc',
    }).toString();

    let response = await fetchCategories(url, configuredKey || FALLBACK_KEY, country);

    // If the Vercel environment key is stale/invalid, retry with the current
    // Supabase publishable key verified for this project.
    if (!response.ok && [401, 403].includes(response.status)) {
      response = await fetchCategories(url, FALLBACK_KEY, country);
    }

    if (!response.ok) {
      const detail = await response.text();
      return NextResponse.json({ error: 'Failed to load categories', detail }, { status: response.status });
    }

    const categories = await response.json();
    return NextResponse.json(categories, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}
