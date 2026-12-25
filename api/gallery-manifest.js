import { createClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import { getSupabaseServerConfig } from "../server/supabase-config.js";
import { getPlaceCoverPhoto, getPlaceGalleryPhotos } from "../src/utils/galleryMedia.js";

const PAGE_SIZE = 1000;
const PUBLISHED_STATUSES = ["done", "Done", "completed", "Completed", "visited", "Visited"];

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

  const { supabaseUrl, supabaseKey } = getSupabaseServerConfig();
  if (!supabaseUrl || !supabaseKey) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({ error: "Gallery image manifest service is unavailable." });
  }

  try {
    const supabase = createClient(supabaseUrl, supabaseKey);
    const rows = [];
    const requestedId = Array.isArray(req.query?.id) ? req.query.id[0] : req.query?.id;
    if (requestedId) {
      const { data, error } = await supabase
        .from("travel_bucket_list")
        .select("id,slug,place_name,cover_photo_url,album_photos,supabase_album_photos,supabase_album_sync_attempted_at")
        .eq("id", requestedId)
        .in("status", PUBLISHED_STATUSES)
        .limit(1);
      if (error) throw error;
      rows.push(...(data || []));
    } else {
      for (let page = 0; ; page += 1) {
        const from = page * PAGE_SIZE;
        const { data, error } = await supabase
          .from("travel_bucket_list")
          .select("id,slug,place_name,cover_photo_url,album_photos,supabase_album_photos,supabase_album_sync_attempted_at")
          .in("status", PUBLISHED_STATUSES)
          .order("id", { ascending: true })
          .range(from, from + PAGE_SIZE - 1);
        if (error) throw error;
        if (!data?.length) break;
        rows.push(...data);
        if (data.length < PAGE_SIZE) break;
      }
    }

    const slugCounts = new Map();
    for (const row of rows) {
      const slug = generateSlug(row.slug || row.place_name);
      if (slug) slugCounts.set(slug, (slugCounts.get(slug) || 0) + 1);
    }

    const locations = rows.flatMap((row) => {
      const slug = generateSlug(row.slug || row.place_name);
      if (!slug || slugCounts.get(slug) !== 1) return [];
      const photos = getPlaceGalleryPhotos(row);
      const photoUrls = photos.flatMap((photo, index) => (
        isSupportedImageSource(photo)
          ? [`/gallery/${encodeURIComponent(slug)}/photo-${String(index + 1).padStart(2, "0")}.jpg?v=${getPhotoVersion(photo)}`]
          : []
      ));
      return [{
        id: row.id,
        hasCover: isSupportedImageSource(getPlaceCoverPhoto(row)),
        photos: photoUrls,
      }];
    });

    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=1800");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.status(200).json({ locations });
  } catch (error) {
    console.error("Gallery image manifest failed:", error);
    res.setHeader("Cache-Control", "no-store");
    return res.status(500).json({ error: "Gallery image manifest could not be loaded." });
  }
}
