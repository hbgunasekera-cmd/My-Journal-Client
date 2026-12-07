const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-api-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
  "Cache-Control": "no-store",
};

type GeoData = { country: string; region: string; city: string };

const UNKNOWN = "Unknown";
const GEO_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const GEO_LOOKUP_TIMEOUT_MS = 2500;
const geoCache = new Map<string, { data: GeoData; expiresAt: number }>();
const US_REGION_NAMES: Record<string, string> = {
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

const jsonResponse = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const firstHeaderValue = (...values: Array<string | null>) =>
  values
    .map((value) => value?.split(",")[0].trim() || "")
    .find(Boolean) || "";

const getClientIp = (headers: Headers) =>
  firstHeaderValue(
    headers.get("cf-connecting-ip"),
    headers.get("x-vercel-forwarded-for"),
    headers.get("x-real-ip"),
    headers.get("x-forwarded-for"),
  ) || "Unknown";

const isPublicIp = (ip: string) =>
  Boolean(ip) &&
  ip !== UNKNOWN &&
  !/^(?:0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.)/.test(ip) &&
  !/^172\.(?:1[6-9]|2\d|3[01])\./.test(ip) &&
  !/^(?:::1|::|fc[0-9a-f]{2}:|fd[0-9a-f]{2}:|fe80:)/i.test(ip);

const normalizeValue = (value: unknown) => {
  if (typeof value !== "string" || !value.trim()) return UNKNOWN;
  let decoded = value.trim();
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // Preserve a provider value that is not fully URI-encoded.
  }
  decoded = decoded.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  return decoded && !/^unknown$/i.test(decoded) ? decoded : UNKNOWN;
};

const countryDisplayName = (country: string, countryCode?: string) => {
  const value = country.trim() || countryCode?.trim() || UNKNOWN;
  if (/^(?:unknown|xx|t1)$/i.test(value)) return UNKNOWN;
  const code = /^[a-z]{2}$/i.test(value)
    ? value
    : value === UNKNOWN
    ? countryCode?.trim()
    : "";

  if (!code) return value;

  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(
      code.toUpperCase(),
    ) || value;
  } catch {
    return value;
  }
};

const regionDisplayName = (value: unknown, country: string) => {
  const region = normalizeValue(value);
  if (region === UNKNOWN) return UNKNOWN;
  const code = region.toUpperCase().replace(/^US[-_]/, "");
  if (/^(?:US|UNITED STATES)$/i.test(country) && US_REGION_NAMES[code]) {
    return US_REGION_NAMES[code];
  }
  // Do not store an ISO subdivision abbreviation as if it were a display name.
  return /^[A-Z0-9]{1,3}$/.test(region) ? UNKNOWN : region;
};

const normalizeGeoResponse = (geo: Record<string, unknown> | null): GeoData => {
  if (!geo) return { country: UNKNOWN, region: UNKNOWN, city: UNKNOWN };

  // IPinfo returns a two-letter `country` code; ipwho.is returns a country
  // name and `country_code`. Handle either response format.
  const countryValue = normalizeValue(geo.country_name || geo.country);
  const rawCountryCode = geo.country_code || geo.countryCode || (
    typeof geo.country === "string" && /^[a-z]{2}$/i.test(geo.country)
      ? geo.country
      : ""
  );
  const countryCode = normalizeValue(rawCountryCode);

  return {
    country: countryDisplayName(
      countryValue === UNKNOWN ? "" : countryValue,
      countryCode === UNKNOWN ? "" : countryCode,
    ),
    region: regionDisplayName(
      geo.region || geo.region_name || geo.regionName,
      countryValue === UNKNOWN ? countryCode : countryValue,
    ),
    city: normalizeValue(geo.city),
  };
};

const mergeGeoData = (base: GeoData, extra: GeoData): GeoData => ({
  country: base.country === UNKNOWN ? extra.country : base.country,
  region: base.region === UNKNOWN ? extra.region : base.region,
  city: base.city === UNKNOWN ? extra.city : base.city,
});

const isCompleteGeoData = (geo: GeoData) =>
  geo.country !== UNKNOWN && geo.region !== UNKNOWN && geo.city !== UNKNOWN;

const fetchGeoJson = async (
  provider: string,
  url: string,
  init: RequestInit = {},
): Promise<Record<string, unknown> | null> => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), GEO_LOOKUP_TIMEOUT_MS);

  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    if (!response.ok) {
      // Never include the IP address or response body in function logs.
      console.warn(
        `[track-visit] Geo provider ${provider} returned HTTP ${response.status}.`,
      );
      return null;
    }

    const data = await response.json();
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      console.warn(
        `[track-visit] Geo provider ${provider} returned an invalid response.`,
      );
      return null;
    }
    return data as Record<string, unknown>;
  } catch (error) {
    const reason = error instanceof Error ? error.name : "UnknownError";
    console.warn(
      `[track-visit] Geo provider ${provider} lookup failed (${reason}).`,
    );
    return null;
  } finally {
    clearTimeout(timeout);
  }
};

const getGeoData = async (ip: string, headers: Headers): Promise<GeoData> => {
  const regionCodeFallback = firstHeaderValue(
    headers.get("cf-region-code"),
    headers.get("x-vercel-ip-country-region"),
  );
  const headerCountry = countryDisplayName(
    firstHeaderValue(
      headers.get("cf-ipcountry"),
      headers.get("x-vercel-ip-country"),
    ) || UNKNOWN,
  );
  let geo: GeoData = {
    country: headerCountry,
    // Prefer a human-readable region name; use region codes only if GeoIP
    // lookup cannot supply a name.
    region: regionDisplayName(headers.get("cf-region"), headerCountry),
    city: normalizeValue(firstHeaderValue(
      headers.get("cf-ipcity"),
      headers.get("x-vercel-ip-city"),
    )),
  };

  const cached = geoCache.get(ip);
  if (cached && cached.expiresAt > Date.now()) {
    return mergeGeoData(geo, cached.data);
  }
  if (cached) geoCache.delete(ip);

  // Prefer an authenticated city-level provider when configured. The public
  // fallback remains for existing deployments and is supplemented by logs
  // that identify provider/network failures without recording visitor IPs.
  if (!isCompleteGeoData(geo) && isPublicIp(ip)) {
    let resolved: GeoData = {
      country: UNKNOWN,
      region: UNKNOWN,
      city: UNKNOWN,
    };
    const ipInfoToken = Deno.env.get("IPINFO_TOKEN")?.trim();

    if (ipInfoToken) {
      const ipInfo = await fetchGeoJson(
        "IPinfo",
        `https://ipinfo.io/${encodeURIComponent(ip)}/json`,
        { headers: { Authorization: `Bearer ${ipInfoToken}` } },
      );
      resolved = mergeGeoData(resolved, normalizeGeoResponse(ipInfo));
    }

    if (!isCompleteGeoData(mergeGeoData(geo, resolved))) {
      const ipWho = await fetchGeoJson(
        "ipwho.is",
        `https://ipwho.is/${encodeURIComponent(ip)}`,
      );
      if (ipWho?.success === true) {
        resolved = mergeGeoData(resolved, normalizeGeoResponse(ipWho));
      } else if (ipWho) {
        console.warn(
          "[track-visit] Geo provider ipwho.is returned no location data.",
        );
      }
    }

    geo = mergeGeoData(geo, resolved);
    if (isCompleteGeoData(geo)) {
      // Keep the warm-isolate cache bounded and short-lived.
      if (geoCache.size >= 5000) {
        const oldestIp = geoCache.keys().next().value;
        if (oldestIp) geoCache.delete(oldestIp);
      }
      geoCache.set(ip, { data: geo, expiresAt: Date.now() + GEO_CACHE_TTL_MS });
    }
  }

  if (geo.region === UNKNOWN && regionCodeFallback) {
    geo.region = regionDisplayName(regionCodeFallback, geo.country);
  }

  return geo;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed." }, 405);
  }

  try {
    const body = await req.json().catch(() => ({}));
    const ip_address = getClientIp(req.headers);
    const geo = await getGeoData(ip_address, req.headers);
    const bodyUserAgent = typeof body?.user_agent === "string"
      ? body.user_agent.trim()
      : "";
    const headerUserAgent = req.headers.get("user-agent")?.trim() || "";

    // The browser sends its UA in the body because Supabase's proxy may
    // replace the browser's User-Agent header before this function receives it.
    const user_agent = bodyUserAgent || headerUserAgent || "Unknown";

    // This endpoint only returns request metadata. All event rows are written
    // by the frontend to page_visits and the location interaction tables.
    return jsonResponse({
      success: true,
      ip_address,
      country: geo.country,
      region: geo.region,
      city: geo.city,
      user_agent,
    });
  } catch (error) {
    const message = error instanceof Error
      ? error.message
      : "Unknown metadata error";
    console.error("Visitor metadata request failed:", message);
    return jsonResponse({ success: false, error: message }, 500);
  }
});
