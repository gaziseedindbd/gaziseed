import { PRODUCT_SAFE_SELECT } from '@/lib/supabase/product-select';
import type { Metadata } from 'next';
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { createServerSupabase } from '@/lib/supabase/server';
import { normalizeVisitorCountry, resolveVisitorCountry } from '@/lib/visitor-country';

export type SeoCountry = 'BD' | 'IN';
export type SeoLanguage = 'bn' | 'en' | 'hi';

export async function getSeoLanguage(country?: SeoCountry): Promise<SeoLanguage> {
  const cookieStore = await cookies();
  const savedLanguage = cookieStore.get('gazi_lang')?.value;
  if (savedLanguage === 'bn' || savedLanguage === 'en' || savedLanguage === 'hi') {
    return savedLanguage;
  }
  const resolvedCountry = country || await getSeoCountry();
  return resolvedCountry === 'IN' ? 'en' : 'bn';
}

export function getSeoLocale(language: SeoLanguage, country: SeoCountry): string {
  return `${language}_${country}`;
}

export async function getSeoCountry(): Promise<SeoCountry> {
  const [cookieStore, requestHeaders] = await Promise.all([cookies(), headers()]);
  return normalizeVisitorCountry(requestHeaders.get('x-gazi-route-country')) || resolveVisitorCountry({
    pathname: '/',
    manualOverride: cookieStore.get('gazi_country_override')?.value,
    vercelCountry: requestHeaders.get('x-vercel-ip-country'),
    cloudflareCountry: requestHeaders.get('cf-ipcountry'),
  });
}

export function localizedSeoText(value: unknown, country: SeoCountry, fallback = ''): string {
  if (typeof value !== 'string' || !value.trim()) return fallback;
  const raw = value.trim();
  if (raw.startsWith('{')) {
    try {
      const translations = JSON.parse(raw) as Record<string, unknown>;
      for (const language of country === 'IN' ? ['en', 'hi', 'bn'] : ['bn', 'en', 'hi']) {
        const candidate = translations[language];
        if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
      }
    } catch {
      // Keep the original text when it only resembles JSON.
    }
  }
  return raw;
}

export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/[<>&]/g, (character) => {
    const escapes: Record<string, string> = {
      '<': '\\u003c',
      '>': '\\u003e',
      '&': '\\u0026',
    };
    return escapes[character] || character;
  });
}
export function cleanSeoDescription(value: unknown, fallback: string, maxLength = 160): string {
  const text = (typeof value === 'string' ? value : fallback).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const result = text || fallback;
  return result.length > maxLength ? result.slice(0, maxLength - 1).trimEnd() + '…' : result;
}

const configuredSiteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
export const SITE_URL = configuredSiteUrl
  ? configuredSiteUrl.replace(/\/$/, '')
  : 'https://www.gaziseed.com';

export const FALLBACK_IMAGE = `${SITE_URL}/favicon.svg`;

function absoluteUrl(value?: string | null) {
  if (!value) return FALLBACK_IMAGE;
  const url = /^https?:\/\//i.test(value)
    ? value
    : `${SITE_URL}${value.startsWith('/') ? '' : '/'}${value}`;

  // Facebook/Meta previews are more reliable with a JPEG/PNG asset.
  // Keep the actual site image untouched and transcode WebP/SVG only for social crawlers.
  if (/\.(?:webp|svg)(?:$|[?#])/i.test(url)) {
    return `https://wsrv.nl/?url=${encodeURIComponent(url)}&w=1200&h=630&fit=cover&cbg=ffffff&output=jpg&q=88`;
  }

  return url;
}

function normalizeBrand(value: string) {
  return value.replace(/SUPER KING SEED/gi, 'GAZI SEED');
}

export function pageMetadata({
  title,
  description,
  image,
  path,
  languages,
  type = 'website',
  locale = 'bn_BD',
}: {
  title: string;
  description?: string;
  image?: string | null;
  path: string;
  languages?: Record<string, string>;
  type?: 'website' | 'article';
  locale?: string;
}): Metadata {
  const cleanTitle = normalizeBrand(title.trim() || 'GAZI SEED');
  const cleanDescription = normalizeBrand((description || 'GAZI SEED — বীজ, গাছ ও কৃষি পণ্যের অনলাইন স্টোর।').trim());
  const url = `${SITE_URL}${path.startsWith('/') ? '' : '/'}${path}`;
  const ogImage = absoluteUrl(image);
  const isJpegPreview = ogImage.startsWith('https://wsrv.nl/');

  return {
    title: cleanTitle,
    description: cleanDescription,
    metadataBase: new URL(SITE_URL),
    alternates: {
      canonical: url,
      ...(languages ? { languages } : {}),
    },
    openGraph: {
      title: cleanTitle,
      description: cleanDescription,
      url,
      siteName: 'GAZI SEED',
      type,
      locale,
      images: [{
        url: ogImage,
        width: 1200,
        height: 630,
        alt: cleanTitle,
        ...(isJpegPreview ? { type: 'image/jpeg' } : {}),
      }],
    },
    twitter: {
      card: 'summary_large_image',
      title: cleanTitle,
      description: cleanDescription,
      images: [ogImage],
    },
  };
}

export const getServerRow = cache(async (table: string, slugColumn: string, slug: string, country?: 'BD' | 'IN') => {
  const supabase = await createServerSupabase(country);
  let query = supabase.from(table).select('*').eq(slugColumn, slug);
  if (country) query = query.eq('country_code', country);
  const { data } = await query.maybeSingle();
  return data as any;
});

export async function getServerProductById(id?: string | null, country?: SeoCountry) {
  if (!id) return null;
  const supabase = await createServerSupabase(country);
  const { data } = await supabase.from('products').select(PRODUCT_SAFE_SELECT).eq('id', id).maybeSingle();
  return data as any;
}
