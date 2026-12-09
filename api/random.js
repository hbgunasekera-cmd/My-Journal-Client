import { createClient } from "@supabase/supabase-js";
import { getSupabaseServerConfig } from "../server/supabase-config.js";

const PAGE_SIZE = 1000;
const DESTINATION_CACHE_MS = 5 * 60 * 1000;
const UTM_SOURCE = "scan_qr_random";
const CATEGORY_WEIGHTS = {
  article: 25,
  gallery: 50,
  video: 25,
};

let cachedDestinations = null;
let cachedAt = 0;
let destinationLoadPromise = null;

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

function getPhotoUrl(photo) {
  if (typeof photo === "string") return photo.trim();
  return String(photo?.url || photo?.src || photo?.image_url || "").trim();
}

function hasGalleryImages(place) {
  const albumPhotos = Array.isArray(place.album_photos) ? place.album_photos : [];
  return Boolean(
    getPhotoUrl(place.cover_photo_url) ||
    albumPhotos.some((photo) => getPhotoUrl(photo)),
  );
}

function getYouTubeId(value) {
  if (!value) return null;
  const input = String(value).trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(input)) return input;

  let parsed;
  try {
    parsed = new URL(input.includes("://") ? input : `https://${input}`);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  let candidate = "";
  if (host === "youtu.be") {
    candidate = parsed.pathname.split("/").filter(Boolean)[0] || "";
  } else if (["youtube.com", "m.youtube.com", "youtube-nocookie.com"].includes(host)) {
    candidate = parsed.searchParams.get("v") || "";
    if (!candidate) {
      const [kind, id] = parsed.pathname.split("/").filter(Boolean);
      if (["embed", "shorts", "live", "v"].includes(kind?.toLowerCase())) {
        candidate = id || "";
      }
    }
  }

  return /^[A-Za-z0-9_-]{11}$/.test(candidate) ? candidate : null;
}

async function loadRows(queryFactory) {
  const rows = [];
  for (let page = 0; ; page += 1) {
    const from = page * PAGE_SIZE;
    const { data, error } = await queryFactory().order("id", { ascending: true }).range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    if (!data?.length) break;
    rows.push(...data);
    if (data.length < PAGE_SIZE) break;
  }
  return rows;
}

async function fetchDestinations() {
  if (cachedDestinations && Date.now() - cachedAt < DESTINATION_CACHE_MS) {
    return cachedDestinations;
  }
  if (destinationLoadPromise) return destinationLoadPromise;

  destinationLoadPromise = (async () => {
    const { supabaseUrl, supabaseKey } = getSupabaseServerConfig();
    if (!supabaseUrl || !supabaseKey) {
      throw new Error("Supabase server configuration is unavailable.");
    }

    const supabase = createClient(supabaseUrl, supabaseKey);
    const [places, videos] = await Promise.all([
      loadRows(() => supabase
        .from("travel_bucket_list")
        .select("id, slug, place_name, cover_photo_url, album_photos, status")
        .in("status", ["done", "Done", "completed", "Completed", "visited", "Visited"])),
      loadRows(() => supabase
        .from("hub_videos")
        .select("id, url, title, is_active")
        .eq("is_active", true)),
    ]);

    const publishedPlaces = places
      .filter((place) => ["done", "completed", "visited"].includes(String(place.status || "").trim().toLowerCase()))
      .map((place) => ({ ...place, slug: generateSlug(place.slug || place.place_name) }))
      .filter((place) => place.slug);

    const slugCounts = new Map();
    for (const place of publishedPlaces) {
      slugCounts.set(place.slug, (slugCounts.get(place.slug) || 0) + 1);
    }

    const uniquePlaces = publishedPlaces.filter((place) => slugCounts.get(place.slug) === 1);
    const destinations = {
      article: uniquePlaces.map((place) => `/place/${place.slug}`),
      gallery: uniquePlaces
        .filter(hasGalleryImages)
        .map((place) => `/gallery/${place.slug}`),
      video: videos
        .filter((video) =>
          video?.id &&
          getYouTubeId(video.url) &&
          (video.title == null || String(video.title).trim().length > 0)
        )
        .map((video) => {
          const title = String(video.title || `Sri Lanka Backcountry Video ${video.id}`).trim();
          const titleSlug = generateSlug(title) || "video";
          const idSlug = generateSlug(video.id);
          return `/videos/${idSlug ? `${titleSlug}-${idSlug}` : titleSlug}`;
        }),
    };

    cachedDestinations = destinations;
    cachedAt = Date.now();
    return destinations;
  })();

  try {
    return await destinationLoadPromise;
  } finally {
    destinationLoadPromise = null;
  }
}

function chooseWeightedCategory(destinations) {
  const available = Object.entries(CATEGORY_WEIGHTS)
    .filter(([category]) => destinations[category]?.length)
    .map(([category, weight]) => ({ category, weight }));
  const totalWeight = available.reduce((total, item) => total + item.weight, 0);
  if (!totalWeight) return null;

  let choice = Math.random() * totalWeight;
  for (const item of available) {
    choice -= item.weight;
    if (choice < 0) return item.category;
  }
  return available[available.length - 1]?.category || null;
}

function getCanonicalBaseUrl() {
  const configured = process.env.NEXT_PUBLIC_SITE_URL || process.env.SITE_URL || "https://www.myjournalview.com";
  const parsed = new URL(configured);
  if (!["https:", "http:"].includes(parsed.protocol)) throw new Error("Invalid site URL configuration.");

  // Keep production QR destinations on the site's canonical lowercase host.
  if (/^(?:www\.)?myjournalview\.com$/i.test(parsed.hostname)) {
    return "https://www.myjournalview.com";
  }
  return parsed.origin;
}

function setNoStoreHeaders(res) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0");
  res.setHeader("CDN-Cache-Control", "no-store");
  res.setHeader("Vercel-CDN-Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
}

export default async function handler(req, res) {
  setNoStoreHeaders(res);
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return res.status(405).end("Method Not Allowed");
  }

  try {
    const destinations = await fetchDestinations();
    const category = chooseWeightedCategory(destinations);
    const routes = category ? destinations[category] : [];
    if (!routes.length) {
      return res.status(503).end("No public destinations are available right now.");
    }

    const selectedPath = routes[Math.floor(Math.random() * routes.length)];
    const target = new URL(selectedPath, getCanonicalBaseUrl());
    target.searchParams.set("utm_source", UTM_SOURCE);

    res.setHeader("Location", target.href);
    return res.status(302).end();
  } catch (error) {
    console.error("Random destination redirect failed:", error);
    return res.status(503).end("Random destination service is temporarily unavailable.");
  }
}
