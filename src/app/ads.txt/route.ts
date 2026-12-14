export const dynamic = "force-dynamic";

/**
 * Authorized seller line for Google AdSense. It stays off until a real
 * publisher id is configured, so no invented id can ever be published.
 */
export function GET() {
  const raw = process.env.ADSENSE_PUBLISHER_ID?.trim() ?? "";
  const digits = raw.replace(/^pub-/i, "");
  if (!/^\d{10,}$/.test(digits)) {
    return new Response("Not configured\n", {
      status: 404,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }
  return new Response(`google.com, pub-${digits}, DIRECT, f08c47fec0942fa0\n`, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
    },
  });
}
