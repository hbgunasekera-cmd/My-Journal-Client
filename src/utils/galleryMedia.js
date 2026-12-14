/** Get a URL from a gallery photo value stored as a string or metadata object. */
export function getGalleryPhotoSource(photo) {
  if (typeof photo === "string") return photo.trim();
  if (!photo || typeof photo !== "object") return "";
  return String(photo.url || photo.src || photo.image_url || "").trim();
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
 * Returns null when no usable Supabase Storage album exists. Once at least one
 * migrated URL is present, only those URLs are used so the public site stops
 * falling back to the original Google Photos links for that album.
 */
export function getSyncedAlbumPhotos(place = {}) {
  const entries = Array.isArray(place.supabase_album_photos)
    ? place.supabase_album_photos
    : [];
  const syncedPhotos = entries
    .map((entry) => ({ entry, source: getGalleryPhotoSource(entry) }))
    .filter(({ source }) => isSupabaseStorageUrl(source));

  if (!syncedPhotos.length) return null;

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
  return Array.isArray(place.album_photos) ? place.album_photos : [];
}

/** Choose the card/hero cover, preferring the migrated Cover Photo asset. */
export function getPlaceCoverPhoto(place = {}) {
  const synced = getSyncedAlbumPhotos(place);
  if (synced) return synced.coverPhoto || synced.galleryPhotos[0] || "";

  const legacyCover = getGalleryPhotoSource(place.cover_photo_url);
  if (legacyCover) return legacyCover;
  return getGalleryPhotoSource(getPlaceGalleryPhotos(place)[0]);
}
