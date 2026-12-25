import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { getSupabaseServerConfig } from "../server/supabase-config.js";
import { getPlaceCoverPhoto, getPlaceGalleryPhotos, getGalleryPhotoSource } from "../src/utils/galleryMedia.js";
import { getVisitorMetadata } from "./visitor-metadata.js";

const PUBLISHED_STATUSES = ["done", "Done", "completed", "Completed", "visited", "Visited"];
// Migrated originals in Supabase Storage can be much larger than the Google
// Photos URLs previously used here (which were already resized upstream).
const MAX_IMAGE_BYTES = 24 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 64_000_000;
const WATERMARK_WORDMARK_PNG = Buffer.from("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", "base64");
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
  const columns = "id,slug,place_name,status,cover_photo_url,album_photos,supabase_album_photos,supabase_album_sync_attempted_at";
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

function getRenderMode(req) {
  const requestedMode = Array.isArray(req.query?.render)
    ? req.query.render[0]
    : req.query?.render;
  return String(requestedMode || "").trim().toLowerCase();
}

function requestsDatabaseCover(req) {
  const value = Array.isArray(req.query?.cover) ? req.query.cover[0] : req.query?.cover;
  return String(value || "").trim().toLowerCase() === "column";
}

function isImageRequest(req) {
  const renderMode = getRenderMode(req);
  if (["image", "download", "copy"].includes(renderMode)) return true;
  const destination = String(req.headers?.["sec-fetch-dest"] || "").toLowerCase();
  if (destination) return destination === "image";
  const accept = String(req.headers?.accept || "").trim().toLowerCase();
  return accept.startsWith("image/");
}

function isDirectPhotoDocumentRequest(req) {
  const destination = String(req.headers?.["sec-fetch-dest"] || "").trim().toLowerCase();
  if (destination) return destination === "document";

  const mode = String(req.headers?.["sec-fetch-mode"] || "").trim().toLowerCase();
  if (mode) return mode === "navigate";

  const accept = String(req.headers?.accept || "").trim().toLowerCase();
  return accept.includes("text/html") || accept.includes("application/xhtml+xml");
}

function getPhotoVisitPath(slug, photoNumber) {
  const locationName = cleanSlug(slug)
    .replace(/-/g, " ")
    .trim();
  return `gallery/${locationName}/photo ${String(photoNumber).padStart(2, "0")}`;
}

function getRawQueryValue(req, key) {
  const value = req.query?.[key];
  return String(Array.isArray(value) ? value[0] : value || "").trim();
}

async function logDirectPhotoVisit(req, slug, photoNumber) {
  const userAgent = String(req.headers?.["user-agent"] || "");
  if (/(?:bot|crawler|spider|slurp|preview|fetcher|webindexer|google[- ]?safety|facebookexternalhit|facebot|twitterbot|linkedinbot|pinterest|whatsapp|telegram|discord|slack|instagram|tiktok)/i.test(userAgent)) {
    return;
  }
  if (
    getRenderMode(req) !== "image" ||
    !isDirectPhotoDocumentRequest(req) ||
    getRequestQueryValue(req, "mode") === "owner"
  ) {
    return;
  }

  try {
    const metadata = await getVisitorMetadata(req, userAgent);
    const { supabaseUrl, supabaseKey } = getSupabaseServerConfig();
    if (!supabaseUrl || !supabaseKey) throw new Error("Visit logging is not configured.");

    const supabase = createClient(supabaseUrl, supabaseKey);
    const { error } = await supabase.from("page_visits").insert([{
      page_path: getPhotoVisitPath(slug, photoNumber),
      user_agent: metadata.user_agent,
      country: metadata.country,
      region: metadata.region,
      city: metadata.city,
      ip_address: metadata.ip_address,
      referrer: String(req.headers?.referer || "").trim() || null,
      utm_source: getRawQueryValue(req, "utm_source").toLowerCase() || null,
      is_webdriver: /(?:headlesschrome|phantomjs|selenium|webdriver)/i.test(userAgent),
    }]);
    if (error) throw error;
  } catch (error) {
    // Analytics failures must not make the requested image unavailable.
    console.error("Gallery photo visit logging failed:", error);
  }
}

function galleryPageUrl(slug, photoNumber) {
  return `/gallery/${encodeURIComponent(slug)}?photo=${Math.max(1, photoNumber)}`;
}

function getRequestQueryValue(req, key) {
  const value = req.query?.[key];
  return String(Array.isArray(value) ? value[0] : value || "").trim().toLowerCase();
}

function hasPartnerGalleryTag(req) {
  return getRequestQueryValue(req, "utm_source") === "media-partnership"
    && getRequestQueryValue(req, "utm_medium") === "partner-referral";
}

function isTrustedImageCrawler(req) {
  const userAgent = String(req.headers?.["user-agent"] || "");
  return /googlebot(?:-image)?|google-inspectiontool|googleother|bingbot|msnbot|duckduckbot|applebot|yandexbot|baiduspider/i.test(userAgent);
}

function isExternalImageRequest(req) {
  const fetchSite = String(req.headers?.["sec-fetch-site"] || "").trim().toLowerCase();
  if (fetchSite === "cross-site") return true;
  if (fetchSite === "same-origin" || fetchSite === "same-site" || fetchSite === "none") return false;

  const source = String(req.headers?.referer || req.headers?.origin || "").trim();
  if (source) {
    try {
      return !/(^|\.)myjournalview\.com$/i.test(new URL(source).hostname);
    } catch {
      return true;
    }
  }

  // Treat requests without same-origin evidence as external. This also
  // covers bare HTTP clients that omit Fetch Metadata, Referer, and Accept;
  // they must present the partner markers to retrieve an individual image.
  return true;
}

async function addWatermark(imageBytes) {
  const { data: resizedImage, info } = await sharp(imageBytes, {
    failOn: "none",
    limitInputPixels: MAX_IMAGE_PIXELS,
  })
    .rotate()
    .resize({ width: 1800, height: 1800, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 90 })
    .toBuffer({ resolveWithObject: true });

  const width = info.width;
  const height = info.height;
  // Use a font-rendered wordmark asset so serverless hosts without system
  // fonts still produce readable text. Keep it understated and letter-spaced.
  // Landscape photos are usually displayed at the same height as a portrait
  // photo in the lightbox, so size their mark from image height rather than
  // width. This keeps the apparent wordmark size consistent across orientation.
  const watermarkWidth = Math.max(1, Math.round(
    width > height
      ? height * (9 / 16) * 0.2
      : width * 0.2
  ));
  const { data: watermark, info: watermarkInfo } = await sharp(WATERMARK_WORDMARK_PNG)
    .resize({ width: watermarkWidth })
    .png()
    .toBuffer({ resolveWithObject: true });
  const left = Math.max(0, width - watermarkInfo.width - Math.round(width * 0.02));
  const top = Math.max(0, height - watermarkInfo.height - Math.round(height * 0.025));

  return sharp(resizedImage)
    .composite([{ input: watermark, left, top, blend: "over" }])
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer();
}

class ImageSizeLimitError extends Error {
  constructor() {
    super("Gallery image is too large.");
    this.name = "ImageSizeLimitError";
  }
}

/** Read the upstream body with a hard cap, including when Content-Length is absent. */
async function readImageBytes(response) {
  const lengthHeader = Number(response.headers.get("content-length"));
  if (Number.isFinite(lengthHeader) && lengthHeader > MAX_IMAGE_BYTES) {
    throw new ImageSizeLimitError();
  }

  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);

  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_IMAGE_BYTES) {
        await reader.cancel();
        throw new ImageSizeLimitError();
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, totalBytes);
}

export default async function handler(req, res) {
  const method = String(req.method || "GET").toUpperCase();
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Vary", "Accept, Sec-Fetch-Dest, Sec-Fetch-Site, Referer, User-Agent");

  if (method !== "GET" && method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return res.status(405).end("Method Not Allowed");
  }

  const { slug, photoNumber } = getPhotoRequest(req);
  if (!slug || !Number.isInteger(photoNumber) || photoNumber < 0 || photoNumber > 1000) {
    return res.status(404).end("Photo not found.");
  }

  if (photoNumber > 0) {
    await logDirectPhotoVisit(req, slug, photoNumber);
  }

  if (!isImageRequest(req)) {
    res.setHeader("Location", galleryPageUrl(slug, photoNumber));
    res.setHeader("Cache-Control", "no-store");
    return res.status(302).end();
  }

  // The main gallery can load its own photographs and search crawlers can
  // fetch image-sitemap entries. Other sites may embed an individual photo
  // only with the partner referral markers copied from the Media page. Keep
  // the gallery cover available for normal social-card previews.
  if (
    photoNumber > 0
    && isExternalImageRequest(req)
    && !hasPartnerGalleryTag(req)
    && !isTrustedImageCrawler(req)
  ) {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Location", galleryPageUrl(slug, photoNumber));
    return res.status(302).end();
  }

  try {
    const renderMode = getRenderMode(req);
    // All first-party image responses, including display, copy, and download
    // requests, carry the same single readable mark.
    const place = await loadPlace(slug);
    const photos = getPlaceGalleryPhotos(place || {});
    const source = photoNumber === 0
      ? requestsDatabaseCover(req)
        ? getGalleryPhotoSource(place?.cover_photo_url)
        : getPlaceCoverPhoto(place || {})
      : getGalleryPhotoSource(photos[photoNumber - 1]);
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
    // Some migrated Storage objects were uploaded without an image MIME type
    // and are served as application/octet-stream. Let Sharp validate those
    // bytes; still reject explicitly non-image content types such as HTML.
    const supportedImageType = [
      "image/jpeg",
      "image/jpg",
      "image/png",
      "image/webp",
      "image/avif",
      "image/gif",
    ].includes(contentType);
    const genericBinaryType = ["", "application/octet-stream", "binary/octet-stream"].includes(contentType);
    if (!supportedImageType && !genericBinaryType) {
      return res.status(502).end("Unsupported gallery image format.");
    }

    const upstreamBytes = await readImageBytes(upstream);
    const imageBytes = await addWatermark(upstreamBytes);
    const attachmentName = `${slug}-photo-${String(photoNumber).padStart(2, "0")}.jpg`;

    res.setHeader("Content-Type", "image/jpeg");
    res.setHeader("Content-Length", String(imageBytes.byteLength));
    res.setHeader(
      "Content-Disposition",
      renderMode === "download"
        ? `attachment; filename="${attachmentName}"`
        : `inline; filename="${attachmentName}"`
    );
    res.setHeader(
      "Cache-Control",
      photoNumber > 0 && !hasPartnerGalleryTag(req)
        ? "private, no-store"
        : "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400"
    );
    res.setHeader("X-Image-Watermarked", "true");
    return method === "HEAD" ? res.status(200).end() : res.status(200).send(imageBytes);
  } catch (error) {
    if (error instanceof ImageSizeLimitError) {
      res.setHeader("Cache-Control", "public, max-age=60, s-maxage=300");
      return res.status(413).end(error.message);
    }
    console.error("Gallery image proxy failed:", error);
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).end("Gallery image is temporarily unavailable.");
  }
}
