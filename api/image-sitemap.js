import { createClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import { getSupabaseServerConfig } from "../server/supabase-config.js";
import { getPlaceGalleryPhotos } from "../src/utils/galleryMedia.js";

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

function getPhotoSource(photo) {
  if (typeof photo === "string") return photo.trim();
  return String(photo?.url || photo?.src || photo?.image_url || "").trim();
}

function getPhotoVersion(photo) {
  return createHash("sha256").update(getPhotoSource(photo)).digest("hex").slice(0, 16);
}

function isSupportedImageSource(photo) {
  const source = getPhotoSource(photo);
  if (!source) return false;
  try {
    const url = new URL(source);
    const host = url.hostname.toLowerCase();
    return url.protocol === "https:" && (
      host === "googleusercontent.com" ||
      host.endsWith(".googleusercontent.com") ||
      host.endsWith(".supabase.co")
    );
  } catch {
    return false;
  }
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
        .select("id, slug, place_name, created_at, album_photos, supabase_album_photos, supabase_album_sync_attempted_at")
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
      const photos = getPlaceGalleryPhotos(place);
      const imageEntries = photos.flatMap((photo, index) => {
        if (!isSupportedImageSource(photo)) return [];
        const imagePath = `${baseUrl}/gallery/${slug}/photo-${String(index + 1).padStart(2, "0")}.jpg?v=${getPhotoVersion(photo)}`;
        const record = photo && typeof photo === "object" ? photo : {};
        const title = record.title || record.alt || record.alt_text || `${place.place_name || "Sri Lanka destination"} photo ${index + 1}`;
        const caption = record.caption || record.description || "";
        return [`<image:image><image:loc>${escapeXml(imagePath)}</image:loc><image:title>${escapeXml(title)}</image:title>${caption ? `<image:caption>${escapeXml(caption)}</image:caption>` : ""}</image:image>`];
      }).join("");
      return [`<url><loc>${escapeXml(`${baseUrl}/gallery/${slug}`)}</loc>${lastMod ? `<lastmod>${lastMod}</lastmod>` : ""}${imageEntries}</url>`];
    });

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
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
