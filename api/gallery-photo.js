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

function getRenderMode(req) {
  const requestedMode = Array.isArray(req.query?.render)
    ? req.query.render[0]
    : req.query?.render;
  return String(requestedMode || "").trim().toLowerCase();
}

function isImageRequest(req) {
  const renderMode = getRenderMode(req);
  if (["image", "download", "copy"].includes(renderMode)) return true;
  const destination = String(req.headers?.["sec-fetch-dest"] || "").toLowerCase();
  if (destination) return destination === "image";
  const accept = String(req.headers?.accept || "").trim().toLowerCase();
  return accept.startsWith("image/");
}

function galleryPageUrl(slug, photoNumber) {
  return `/gallery/${encodeURIComponent(slug)}?photo=${Math.max(1, photoNumber)}`;
}

const WATERMARK_GLYPHS = {
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  Y: ["10001", "01010", "00100", "00100", "00100", "00100", "00100"],
  J: ["00111", "00010", "00010", "00010", "00010", "10010", "01100"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
};

function buildPixelWordmark(mark, x, y, cellSize) {
  const rects = [];
  let cursorX = x;

  for (const character of mark) {
    if (character === " ") {
      cursorX += cellSize * 4;
      continue;
    }

    const glyph = WATERMARK_GLYPHS[character];
    if (!glyph) continue;

    glyph.forEach((row, rowIndex) => {
      [...row].forEach((pixel, columnIndex) => {
        if (pixel === "1") {
          rects.push(
            `<rect x="${cursorX + columnIndex * cellSize}" y="${y + rowIndex * cellSize}" width="${cellSize}" height="${cellSize}" />`
          );
        }
      });
    });

    cursorX += cellSize * 6;
  }

  return rects.join("");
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
  // Scale to both dimensions. The previous 24px minimum caused the mark to
  // overflow its plaque on small images (and look like unreadable blocks).
  const fontSize = Math.min(72, Math.max(8, Math.round(Math.min(width * 0.1, height * 0.16))));
  const cellSize = fontSize / 8;
  const textWidth = cellSize * 58;
  const textHeight = cellSize * 7;
  const padding = Math.max(2, Math.round(fontSize * 0.2));
  const labelWidth = Math.min(width - padding * 2, Math.ceil(textWidth + padding * 2));
  const labelHeight = Math.min(height - padding * 2, Math.ceil(textHeight + padding * 2));
  const labelX = width - labelWidth - padding;
  const labelY = height - labelHeight - padding;
  const mark = "MY JOURNAL";
  const textX = labelX + (labelWidth - textWidth) / 2;
  const textY = labelY + (labelHeight - textHeight) / 2;
  const wordmark = buildPixelWordmark(mark, textX, textY, cellSize);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect x="${labelX}" y="${labelY}" width="${labelWidth}" height="${labelHeight}" rx="${Math.round(fontSize * 0.28)}" fill="#07111f" fill-opacity="0.78" />
    <g fill="#fff" shape-rendering="crispEdges">${wordmark}</g>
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
    const renderMode = getRenderMode(req);
    // All first-party image responses, including display, copy, and download
    // requests, carry the same single readable mark.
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
    const attachmentName = `${slug}-photo-${String(photoNumber).padStart(2, "0")}.jpg`;

    res.setHeader("Content-Type", "image/jpeg");
    res.setHeader("Content-Length", String(imageBytes.byteLength));
    res.setHeader(
      "Content-Disposition",
      renderMode === "download"
        ? `attachment; filename="${attachmentName}"`
        : `inline; filename="${attachmentName}"`
    );
    res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400");
    res.setHeader("X-Image-Watermarked", "true");
    return method === "HEAD" ? res.status(200).end() : res.status(200).send(imageBytes);
  } catch (error) {
    console.error("Gallery image proxy failed:", error);
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).end("Gallery image is temporarily unavailable.");
  }
}
