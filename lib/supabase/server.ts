import { createServerClient } from '@supabase/ssr';
import { cookies, headers } from 'next/headers';
import { BD_ONLY_MODE, normalizeVisitorCountry, resolveVisitorCountry } from '@/lib/visitor-country';

const FALLBACK_URL = 'https://ufxsthshyebahkwbmioe.supabase.co';
const FALLBACK_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJ1ZnhzdGhzaHllYmFoa3dibWlvZSIsInJvbGUiOiJhbm9uIiwiaWF0IjoxNzg4NDM2NjAwLCJleHAiOjIxMDQwMTI2MDB9.oU3ISPzKV6PQ3G0OXoCLHkrVa6qAEjSYoQF8D2Shf-M';

export async function createServerSupabase(country?: 'BD' | 'IN') {
  const cookieStore = await cookies();
  const headerStore = await headers();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || FALLBACK_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || FALLBACK_KEY;

  const visitorCountry = BD_ONLY_MODE
    ? 'BD'
    : country === 'IN' || country === 'BD'
      ? country
      : normalizeVisitorCountry(headerStore.get('x-gazi-route-country')) || resolveVisitorCountry({
      pathname: '/',
      manualOverride: cookieStore.get('gazi_country_override')?.value,
      vercelCountry: headerStore.get('x-vercel-ip-country'),
      cloudflareCountry: headerStore.get('cf-ipcountry'),
    });

  return createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // Server Components cannot write cookies. Middleware refreshes the
          // session on page requests; keep public rendering alive if a write
          // is attempted from a Server Component anyway.
        }
      },
    },
    global: {
      headers: {
        'x-gazi-country': visitorCountry,
      },
    },
  });
}
