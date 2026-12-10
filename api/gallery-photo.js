import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { getSupabaseServerConfig } from "../server/supabase-config.js";

const PUBLISHED_STATUSES = ["done", "Done", "completed", "Completed", "visited", "Visited"];
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const PLACE_CACHE_MS = 60_000;
const placeCache = new Map();

function cleanSlug(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[–—]/g, "-")
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function photoSource(photo) {
  if (typeof photo === "string") return photo.trim();
  return String(photo?.url || photo?.src || photo?.image_url || "").trim();
}

function getPhotoRequest(req) {
  const slug = Array.isArray(req.query?.slug) ? req.query.slug[0] : req.query?.slug;
  const fileName = Array.isArray(req.query?.filename) ? req.query.filename[0] : req.query?.filename;
  const pathMatch = String(fileName || "").match(/^photo-(\d{1,4})\.jpg$/i);
  const photoNumber = pathMatch ? Number(pathMatch[1]) : NaN;
  return { slug: cleanSlug(slug), photoNumber };
}

async function loadPlace(slug) {
  const cached = placeCache.get(slug);
  if (cached && Date.now() - cached.cachedAt < PLACE_CACHE_MS) return cached.place;

  const { supabaseUrl, supabaseKey } = getSupabaseServerConfig();
  if (!supabaseUrl || !supabaseKey) throw new Error("Gallery image service is not configured.");

  const supabase = createClient(supabaseUrl, supabaseKey);
  const columns = "id,slug,place_name,status,cover_photo_url,album_photos";
  let { data, error } = await supabase
    .from("travel_bucket_list")
    .select(columns)
    .ilike("slug", slug)
    .in("status", PUBLISHED_STATUSES)
    .limit(2);
  if (error) throw error;

  let matches = (data || []).filter((place) => cleanSlug(place.slug || place.place_name) === slug);
  if (!matches.length) {
    const name = slug.replace(/-/g, " ");
    ({ data, error } = await supabase
      .from("travel_bucket_list")
      .select(columns)
      .ilike("place_name", name)
      .in("status", PUBLISHED_STATUSES)
      .limit(2));
    if (error) throw error;
    matches = (data || []).filter((place) => cleanSlug(place.slug || place.place_name) === slug);
  }

  if (matches.length !== 1) return null;
  const place = matches[0];
  placeCache.set(slug, { place, cachedAt: Date.now() });
  return place;
}

function optimizeSource(source) {
  const parsed = new URL(source);
  const host = parsed.hostname.toLowerCase();
  const isGoogleImage = host === "googleusercontent.com" || host.endsWith(".googleusercontent.com");
  const isSupabaseImage = host.endsWith(".supabase.co");
  if (parsed.protocol !== "https:" || (!isGoogleImage && !isSupabaseImage)) {
    throw new Error("Unsupported gallery image source.");
  }

  if (isGoogleImage) {
    parsed.pathname = `${parsed.pathname.split("=")[0]}=w1600-rw`;
    parsed.search = "";
  }
  return parsed;
}

function isImageRequest(req) {
  const forceImage = Array.isArray(req.query?.render)
    ? req.query.render[0]
    : req.query?.render;
  if (String(forceImage || "").toLowerCase() === "image") return true;
  const destination = String(req.headers?.["sec-fetch-dest"] || "").toLowerCase();
  if (destination) return destination === "image";
  const accept = String(req.headers?.accept || "").trim().toLowerCase();
  return accept.startsWith("image/");
}

function galleryPageUrl(slug, photoNumber) {
  return `/gallery/${encodeURIComponent(slug)}?photo=${Math.max(1, photoNumber)}`;
}

function escapeXmlAttribute(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&apos;",
  })[character]);
}

async function addWatermark(imageBytes) {
  const { data: resizedImage, info } = await sharp(imageBytes, {
    failOn: "none",
    limitInputPixels: 40_000_000,
  })
    .rotate()
    .resize({ width: 1800, height: 1800, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 90 })
    .toBuffer({ resolveWithObject: true });

  const width = info.width;
  const height = info.height;
  const fontSize = Math.max(20, Math.round(width * 0.035));
  const smallFontSize = Math.round(fontSize * 0.55);
  const padding = Math.round(width * 0.035);
  const labelWidth = Math.min(Math.round(width * 0.62), 420);
  const labelHeight = Math.round(fontSize * 2.25);
  const labelX = width - labelWidth - padding;
  const labelY = height - labelHeight - padding;
  const mark = "MY JOURNAL";
  const domain = "myjournalview.com";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <pattern id="mark" width="${Math.max(300, width * 0.34)}" height="${Math.max(180, width * 0.22)}" patternUnits="userSpaceOnUse" patternTransform="rotate(-25)">
        <text x="12" y="${fontSize}" font-family="Arial, Helvetica, sans-serif" font-size="${fontSize}" font-weight="700" letter-spacing="2" fill="#fff" fill-opacity="0.25" stroke="#000" stroke-opacity="0.18" stroke-width="1">${escapeXmlAttribute(mark)}</text>
      </pattern>
    </defs>
    <rect width="100%" height="100%" fill="url(#mark)" />
    <rect x="${labelX}" y="${labelY}" width="${labelWidth}" height="${labelHeight}" rx="${Math.round(fontSize * 0.28)}" fill="#07111f" fill-opacity="0.72" />
    <text x="${labelX + padding * 0.45}" y="${labelY + fontSize * 0.95}" font-family="Arial, Helvetica, sans-serif" font-size="${fontSize * 0.78}" font-weight="700" letter-spacing="1.4" fill="#fff">${escapeXmlAttribute(mark)}</text>
    <text x="${labelX + padding * 0.45}" y="${labelY + fontSize * 1.72}" font-family="Arial, Helvetica, sans-serif" font-size="${smallFontSize}" font-weight="500" fill="#fff" fill-opacity="0.92">${escapeXmlAttribute(domain)}</text>
  </svg>`;

  return sharp(resizedImage)
    .composite([{ input: Buffer.from(svg), blend: "over" }])
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer();
}

export default async function handler(req, res) {
  const method = String(req.method || "GET").toUpperCase();
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Vary", "Accept, Sec-Fetch-Dest");

  if (method !== "GET" && method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return res.status(405).end("Method Not Allowed");
  }

  const { slug, photoNumber } = getPhotoRequest(req);
  if (!slug || !Number.isInteger(photoNumber) || photoNumber < 0 || photoNumber > 1000) {
    return res.status(404).end("Photo not found.");
  }

  if (!isImageRequest(req)) {
    res.setHeader("Location", galleryPageUrl(slug, photoNumber));
    res.setHeader("Cache-Control", "no-store");
    return res.status(302).end();
  }

  try {
    const place = await loadPlace(slug);
    const photos = Array.isArray(place?.album_photos) ? place.album_photos : [];
    const source = photoNumber === 0
      ? photoSource(place?.cover_photo_url) || photoSource(photos[0])
      : photoSource(photos[photoNumber - 1]);
    if (!source) {
      res.setHeader("Cache-Control", "public, max-age=60, s-maxage=300");
      return res.status(404).end("Photo not found.");
    }

    const upstreamUrl = optimizeSource(source);
    const upstream = await fetch(upstreamUrl, {
      signal: AbortSignal.timeout(12_000),
      redirect: "follow",
      headers: { Accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8" },
    });
    if (!upstream.ok) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(502).end("Gallery image is temporarily unavailable.");
    }

    const finalUrl = new URL(upstream.url || upstreamUrl.href);
    const finalHost = finalUrl.hostname.toLowerCase();
    if (
      finalUrl.protocol !== "https:" ||
      !(finalHost === "googleusercontent.com" || finalHost.endsWith(".googleusercontent.com") || finalHost.endsWith(".supabase.co"))
    ) {
      return res.status(502).end("Unsupported gallery image response.");
    }

    const contentType = String(upstream.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!["image/jpeg", "image/png", "image/webp", "image/avif", "image/gif"].includes(contentType)) {
      return res.status(502).end("Unsupported gallery image format.");
    }
    const lengthHeader = Number(upstream.headers.get("content-length"));
    if (Number.isFinite(lengthHeader) && lengthHeader > MAX_IMAGE_BYTES) {
      return res.status(413).end("Gallery image is too large.");
    }

    const upstreamBytes = Buffer.from(await upstream.arrayBuffer());
    if (upstreamBytes.byteLength > MAX_IMAGE_BYTES) {
      return res.status(413).end("Gallery image is too large.");
    }
    const imageBytes = await addWatermark(upstreamBytes);

    res.setHeader("Content-Type", "image/jpeg");
    res.setHeader("Content-Length", String(imageBytes.byteLength));
    res.setHeader("Content-Disposition", `inline; filename="photo-${String(photoNumber).padStart(2, "0")}.jpg"`);
    res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400");
    res.setHeader("X-Image-Watermarked", "true");
    return method === "HEAD" ? res.status(200).end() : res.status(200).send(imageBytes);
  } catch (error) {
    console.error("Gallery image proxy failed:", error);
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).end("Gallery image is temporarily unavailable.");
  }
}
