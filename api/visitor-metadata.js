import { isIP } from "node:net";

const UNKNOWN = "Unknown";
const GEO_LOOKUP_TIMEOUT_MS = 2500;
const GEO_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const geoCache = new Map();
const US_REGION_NAMES = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", FL: "Florida", GA: "Georgia",
  HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa",
  KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri",
  MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio",
  OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina",
  SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont",
  VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
  DC: "District of Columbia", AS: "American Samoa", GU: "Guam", MP: "Northern Mariana Islands",
  PR: "Puerto Rico", VI: "U.S. Virgin Islands",
};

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
  if (typeof value !== "string" || !value.trim()) return UNKNOWN;
  let decoded = value.trim();
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // Keep a provider's value if it is not a complete URI-encoded string.
  }
  decoded = decoded.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  return decoded && !/^unknown$/i.test(decoded) ? decoded : UNKNOWN;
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

function regionName(value, country) {
  const region = normalizeValue(value);
  if (region === UNKNOWN) return UNKNOWN;
  const code = region.toUpperCase().replace(/^US[-_]/, "");
  if (/^(?:US|UNITED STATES)$/i.test(country) && US_REGION_NAMES[code]) {
    return US_REGION_NAMES[code];
  }
  // Vercel may provide an ISO subdivision code instead of a display name.
  // Keep it only when we can translate it; otherwise don't persist a code as
  // though it were a human-readable region.
  if (/^[A-Z0-9]{1,3}$/.test(region)) return UNKNOWN;
  return region;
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
  const country = rawCountry === UNKNOWN ? countryName(countryCode) : countryName(rawCountry);
  return {
    country,
    region: regionName(geo.region || geo.region_name || geo.regionName, country),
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
  const country = countryName(firstHeaderValue(req, "cf-ipcountry", "x-vercel-ip-country") || UNKNOWN);
  const region = behindCloudflare
    ? firstHeaderValue(req, "cf-region")
    : firstHeaderValue(req, "cf-region", "x-vercel-ip-country-region");
  const city = behindCloudflare
    ? firstHeaderValue(req, "cf-ipcity")
    : firstHeaderValue(req, "cf-ipcity", "x-vercel-ip-city");

  return {
    country,
    region: regionName(region, country),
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
    const metadata = await getVisitorMetadata(req, body.user_agent);
    return res.status(200).json({
      success: true,
      ...metadata,
    });
  } catch {
    return res.status(500).json({ success: false, error: "Visitor metadata lookup failed." });
  }
}

export async function getVisitorMetadata(req, userAgentOverride = "") {
  const ip_address = getClientIp(req);
  const headerGeo = getHeaderGeo(req);
  const lookedUpGeo = isPublicIp(ip_address)
    ? await lookupGeo(ip_address)
    : { country: UNKNOWN, region: UNKNOWN, city: UNKNOWN };
  // GeoIP providers return display names; prefer those over edge headers
  // that may contain URL-encoded city names or ISO subdivision codes.
  const geo = mergeGeo(lookedUpGeo, headerGeo);
  const user_agent = normalizeValue(
    typeof userAgentOverride === "string" && userAgentOverride.trim()
      ? userAgentOverride
      : getHeader(req, "user-agent"),
  );

  return {
    ip_address,
    country: geo.country,
    region: geo.region,
    city: geo.city,
    user_agent,
    metadata_source: headerGeo.source,
    geo_lookup_used: isPublicIp(ip_address),
  };
}
