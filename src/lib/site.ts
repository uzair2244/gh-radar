import type { Metadata } from "next";

export const SITE_NAME = "GH Radar";
export const FALLBACK_SITE_URL = "https://gh-radars.vercel.app";

export function siteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  const value = raw && /^https?:\/\//.test(raw) ? raw : FALLBACK_SITE_URL;
  return value.replace(/\/+$/, "");
}

export function pageMetadata(input: {
  title: string;
  description: string;
  path: string;
}): Metadata {
  const url = `${siteUrl()}${input.path}`;
  return {
    title: input.title,
    description: input.description,
    alternates: { canonical: url },
    openGraph: {
      title: input.title,
      description: input.description,
      url,
      siteName: SITE_NAME,
      type: "website",
    },
    twitter: {
      card: "summary",
      title: input.title,
      description: input.description,
    },
  };
}
