import { createClient } from "@supabase/supabase-js";
import { getSupabaseServerConfig } from "../server/supabase-config.js";

const PAGE_SIZE = 1000;

function generateSlug(value) {
  if (!value) return "";
  return String(value)
    .toLowerCase()
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[–—]/g, "-")
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function escapeXml(value) {
  return String(value ?? "").replace(/[<>&'"]/g, (character) => {
    switch (character) {
      case "<": return "&lt;";
      case ">": return "&gt;";
      case "&": return "&amp;";
      case "'": return "&apos;";
      case '"': return "&quot;";
      default: return character;
    }
  });
}

function formatDateOnly(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).end("Method Not Allowed");
  }

  let baseUrl;
  try {
    const configuredUrl = new URL(
      process.env.NEXT_PUBLIC_SITE_URL ||
      process.env.SITE_URL ||
      "https://www.myjournalview.com",
    );
    if (!["https:", "http:"].includes(configuredUrl.protocol)) {
      throw new Error("Invalid site URL");
    }
    baseUrl = configuredUrl.origin;
  } catch {
    return res.status(500).end("Gallery sitemap configuration error.");
  }

  const { supabaseUrl, supabaseKey } = getSupabaseServerConfig();
  if (!supabaseUrl || !supabaseKey) {
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).send("Gallery sitemap service is temporarily unavailable.");
  }

  try {
    const supabase = createClient(supabaseUrl, supabaseKey);
    const places = [];
    const completedStatuses = ["done", "Done", "completed", "Completed", "visited", "Visited"];

    for (let page = 0; ; page += 1) {
      const from = page * PAGE_SIZE;
      const { data, error } = await supabase
        .from("travel_bucket_list")
        // Intentionally omit cover_photo_url and album_photos: this sitemap
        // advertises gallery pages without publishing a scrape-ready image list.
        .select("id, slug, place_name, created_at")
        .in("status", completedStatuses)
        .order("id", { ascending: true })
        .range(from, from + PAGE_SIZE - 1);

      if (error) throw error;
      if (!data?.length) break;
      places.push(...data);
      if (data.length < PAGE_SIZE) break;
    }

    const slugCounts = new Map();
    for (const place of places) {
      const slug = generateSlug(place.slug || place.place_name);
      if (slug) slugCounts.set(slug, (slugCounts.get(slug) || 0) + 1);
    }

    const urls = places.flatMap((place) => {
      const slug = generateSlug(place.slug || place.place_name);
      if (!slug || slugCounts.get(slug) !== 1) return [];
      const lastMod = formatDateOnly(place.created_at);
      return [`<url><loc>${escapeXml(`${baseUrl}/gallery/${slug}`)}</loc>${lastMod ? `<lastmod>${lastMod}</lastmod>` : ""}</url>`];
    });

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((url) => `  ${url}`).join("\n")}
</urlset>`;

    res.setHeader("Content-Type", "text/xml; charset=utf-8");
    res.setHeader("Cache-Control", "s-maxage=7200, stale-while-revalidate=86400");
    return res.status(200).send(xml);
  } catch (error) {
    console.error("Gallery Sitemap Generation Error:", error);
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    return res.status(500).send("Gallery sitemap generation failed.");
  }
}
