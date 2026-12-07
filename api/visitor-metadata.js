import { isIP } from "node:net";

const UNKNOWN = "Unknown";
const GEO_LOOKUP_TIMEOUT_MS = 2500;
const GEO_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const geoCache = new Map();

function getHeader(req, name) {
  const value = req.headers?.[name.toLowerCase()];
  return (Array.isArray(value) ? value[0] : value || "").trim();
}

function firstHeaderValue(req, ...names) {
  for (const name of names) {
    const value = getHeader(req, name).split(",")[0].trim();
    if (value) return value;
  }
  return "";
}

function normalizeValue(value) {
  return typeof value === "string" && value.trim() && !/^unknown$/i.test(value.trim())
    ? value.trim()
    : UNKNOWN;
}

function countryName(value) {
  const country = normalizeValue(value);
  if (/^(?:xx|t1)$/i.test(country)) return UNKNOWN;
  if (country === UNKNOWN || !/^[a-z]{2}$/i.test(country)) return country;
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(country.toUpperCase()) || country;
  } catch {
    return country;
  }
}

function isPublicIp(ip) {
  if (isIP(ip) === 0) return false;
  if (isIP(ip) === 4) {
    const octets = ip.split(".").map(Number);
    return !(octets[0] === 0 || octets[0] === 10 || octets[0] === 127 ||
      (octets[0] === 169 && octets[1] === 254) ||
      (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
      (octets[0] === 192 && octets[1] === 168));
  }
  const normalized = ip.toLowerCase();
  return normalized !== "::" && normalized !== "::1" &&
    !normalized.startsWith("fc") && !normalized.startsWith("fd") &&
    !normalized.startsWith("fe80:");
}

function getClientIp(req) {
  // Cloudflare overwrites cf-connecting-ip on proxied traffic. Prefer it over
  // the Vercel forwarded-for chain when Cloudflare is in front of Vercel.
  const candidate = firstHeaderValue(
    req,
    "cf-connecting-ip",
    "x-vercel-forwarded-for",
    "x-real-ip",
    "x-forwarded-for",
  );
  return isIP(candidate) ? candidate : UNKNOWN;
}

function normalizeGeoResponse(geo) {
  if (!geo || typeof geo !== "object") {
    return { country: UNKNOWN, region: UNKNOWN, city: UNKNOWN };
  }
  const rawCountry = normalizeValue(geo.country_name || geo.country);
  const countryCode = normalizeValue(
    geo.country_code || geo.countryCode ||
      (typeof geo.country === "string" && /^[a-z]{2}$/i.test(geo.country) ? geo.country : ""),
  );
  return {
    country: rawCountry === UNKNOWN ? countryName(countryCode) : countryName(rawCountry),
    region: normalizeValue(geo.region || geo.region_name || geo.regionName),
    city: normalizeValue(geo.city),
  };
}

function mergeGeo(base, extra) {
  return {
    country: base.country === UNKNOWN ? extra.country : base.country,
    region: base.region === UNKNOWN ? extra.region : base.region,
    city: base.city === UNKNOWN ? extra.city : base.city,
  };
}

async function fetchGeo(url, init = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), GEO_LOOKUP_TIMEOUT_MS);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    if (!response.ok) return null;
    const body = await response.json();
    return body && typeof body === "object" && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function lookupGeo(ip) {
  const cached = geoCache.get(ip);
  if (cached && cached.expiresAt > Date.now()) return cached.data;
  if (cached) geoCache.delete(ip);

  let geo = { country: UNKNOWN, region: UNKNOWN, city: UNKNOWN };
  const ipInfoToken = process.env.IPINFO_TOKEN?.trim();
  if (ipInfoToken) {
    const ipInfo = await fetchGeo(`https://ipinfo.io/${encodeURIComponent(ip)}/json`, {
      headers: { Authorization: `Bearer ${ipInfoToken}` },
    });
    geo = mergeGeo(geo, normalizeGeoResponse(ipInfo));
  }

  if (geo.country === UNKNOWN || geo.region === UNKNOWN || geo.city === UNKNOWN) {
    const ipWho = await fetchGeo(`https://ipwho.is/${encodeURIComponent(ip)}`);
    if (ipWho?.success === true) geo = mergeGeo(geo, normalizeGeoResponse(ipWho));
  }

  if (geo.country !== UNKNOWN || geo.region !== UNKNOWN || geo.city !== UNKNOWN) {
    if (geoCache.size >= 5000) {
      const oldestIp = geoCache.keys().next().value;
      if (oldestIp) geoCache.delete(oldestIp);
    }
    geoCache.set(ip, { data: geo, expiresAt: Date.now() + GEO_CACHE_TTL_MS });
  }
  return geo;
}

function getHeaderGeo(req) {
  const behindCloudflare = Boolean(getHeader(req, "cf-ray") || getHeader(req, "cf-connecting-ip"));
  const region = behindCloudflare
    ? firstHeaderValue(req, "cf-region")
    : firstHeaderValue(req, "cf-region", "x-vercel-ip-country-region");
  const city = behindCloudflare
    ? firstHeaderValue(req, "cf-ipcity")
    : firstHeaderValue(req, "cf-ipcity", "x-vercel-ip-city");

  return {
    country: countryName(firstHeaderValue(req, "cf-ipcountry", "x-vercel-ip-country") || UNKNOWN),
    region: normalizeValue(region),
    city: normalizeValue(city),
    source: behindCloudflare ? "cloudflare" : "vercel",
  };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store, max-age=0");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ success: false, error: "Method not allowed." });
  }

  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const ip_address = getClientIp(req);
    const headerGeo = getHeaderGeo(req);
    const lookedUpGeo = isPublicIp(ip_address)
      ? await lookupGeo(ip_address)
      : { country: UNKNOWN, region: UNKNOWN, city: UNKNOWN };
    const geo = mergeGeo(headerGeo, lookedUpGeo);
    const user_agent = normalizeValue(
      typeof body.user_agent === "string" && body.user_agent.trim()
        ? body.user_agent
        : getHeader(req, "user-agent"),
    );

    return res.status(200).json({
      success: true,
      ip_address,
      country: geo.country,
      region: geo.region,
      city: geo.city,
      user_agent,
      metadata_source: headerGeo.source,
      geo_lookup_used: isPublicIp(ip_address),
    });
  } catch {
    return res.status(500).json({ success: false, error: "Visitor metadata lookup failed." });
  }
}
