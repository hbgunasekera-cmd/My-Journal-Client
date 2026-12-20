/** Get a URL from a gallery photo value stored as a string or metadata object. */
export function getGalleryPhotoSource(photo) {
  if (typeof photo === "string") return photo.trim();
  if (!photo || typeof photo !== "object") return "";
  return String(photo.url || photo.src || photo.image_url || "").trim();
}

function parseGalleryPhotoList(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return [];

  const serialized = value.trim();
  if (!serialized) return [];

  try {
    const parsed = JSON.parse(serialized);
    if (Array.isArray(parsed)) return parsed;
    if (typeof parsed === "string" && /^https?:\/\//i.test(parsed.trim())) return [parsed.trim()];
  } catch {
    // Older text values may contain a single URL rather than a JSON array.
  }

  return /^https?:\/\//i.test(serialized) ? [serialized] : [];
}

function isSupabaseStorageUrl(source) {
  try {
    const parsed = new URL(source);
    const host = parsed.hostname.toLowerCase();
    return parsed.protocol === "https:" &&
      host.endsWith(".supabase.co") &&
      /^\/storage\/v1\/object\/public\//i.test(parsed.pathname);
  } catch {
    return false;
  }
}

function isCoverPhoto(source) {
  try {
    const parsed = new URL(source);
    const encodedName = parsed.pathname.split("/").pop() || "";
    let filename = encodedName;
    try {
      filename = decodeURIComponent(encodedName);
    } catch {
      // Compare the encoded filename if it contains malformed escaping.
    }
    return filename.replace(/\.[^.]*$/, "").trim().toLowerCase() === "cover photo";
  } catch {
    return false;
  }
}

/**
 * The sync-attempt timestamp is the source-of-truth switch for album delivery:
 * null means use the Google Photos album; any timestamp means use only the
 * Supabase album, even if that album is currently empty or incomplete.
 */
export function getSyncedAlbumPhotos(place = {}) {
  const syncAttemptedAt = place.supabase_album_sync_attempted_at;
  if (
    syncAttemptedAt == null ||
    (typeof syncAttemptedAt === "string" && !syncAttemptedAt.trim())
  ) {
    return null;
  }

  const entries = parseGalleryPhotoList(place.supabase_album_photos);
  const syncedPhotos = entries
    .map((entry) => ({ entry, source: getGalleryPhotoSource(entry) }))
    .filter(({ source }) => isSupabaseStorageUrl(source));

  const cover = syncedPhotos.find(({ source }) => isCoverPhoto(source));
  return {
    coverPhoto: cover?.source || "",
    galleryPhotos: syncedPhotos
      .filter(({ source }) => !isCoverPhoto(source))
      .map(({ source }) => source),
  };
}

/** Gallery entries exclude the separately stored `Cover Photo.jpg` asset. */
export function getPlaceGalleryPhotos(place = {}) {
  const synced = getSyncedAlbumPhotos(place);
  if (synced) return synced.galleryPhotos;
  return parseGalleryPhotoList(place.album_photos);
}

/** Choose the card/hero cover, preferring the migrated Cover Photo asset. */
export function getPlaceCoverPhoto(place = {}) {
  const synced = getSyncedAlbumPhotos(place);
  if (synced) return synced.coverPhoto || synced.galleryPhotos[0] || "";

  const legacyCover = getGalleryPhotoSource(place.cover_photo_url);
  if (legacyCover) return legacyCover;
  return getGalleryPhotoSource(getPlaceGalleryPhotos(place)[0]);
}
