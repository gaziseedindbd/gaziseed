import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { resolveVisitorCountry } from '@/lib/visitor-country';

export async function middleware(request: NextRequest) {
  // Stop India storefront pages before their Server Components can query Supabase.
  if (/^\/(?:india(?:\/|$)|in\/product(?:\/|$))/i.test(request.nextUrl.pathname)) {
    return NextResponse.redirect(new URL('/', request.url), 307);
  }

  const visitorCountry = resolveVisitorCountry({
    pathname: request.nextUrl.pathname,
    manualOverride: request.cookies.get('gazi_country_override')?.value,
    vercelCountry: request.headers.get('x-vercel-ip-country'),
    cloudflareCountry: request.headers.get('cf-ipcountry'),
  });
  const forwardedHeaders = new Headers(request.headers);
  // Use one edge-resolved country for server rendering and server data calls.
  // Middleware overwrites any client-supplied value.
  forwardedHeaders.set('x-gazi-route-country', visitorCountry);

  let response = NextResponse.next({ request: { headers: forwardedHeaders } });
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY;

  if (supabaseUrl && supabaseAnonKey) {
    const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          const updatedHeaders = new Headers(request.headers);
          updatedHeaders.set('x-gazi-route-country', visitorCountry);
          response = NextResponse.next({ request: { headers: updatedHeaders } });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    });

    // Refresh a stale session before Server Components read it. This is not an
    // authorization check; protected APIs and pages still verify the user.
    try {
      await supabase.auth.getClaims();
    } catch {
      // Public pages, including the Messenger payment handoff, must remain
      // available if the Auth service is temporarily unreachable.
    }
  }

  return response;
}

export const config = {
  matcher: [
    '/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
