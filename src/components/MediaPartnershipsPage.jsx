import { useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Camera,
  CheckCircle2,
  ExternalLink,
  Image as ImageIcon,
  Mail,
  MapPin,
  Rss,
  Search,
  ShieldCheck,
} from "lucide-react";

const CONTACT_EMAIL = "my.journal.view@gmail.com";

const RESOURCE_LINKS = [
  { label: "Articles RSS feed", href: "https://www.myjournalview.com/api/feed", icon: Rss },
  { label: "Video RSS feed", href: "https://www.myjournalview.com/api/video-feed", icon: Rss },
  { label: "Main sitemap", href: "https://www.myjournalview.com/sitemap.xml", icon: ExternalLink },
  { label: "Page sitemap", href: "https://www.myjournalview.com/page-sitemap.xml", icon: ExternalLink },
  { label: "Article sitemap", href: "https://www.myjournalview.com/article-sitemap.xml", icon: ExternalLink },
  { label: "Image sitemap", href: "https://www.myjournalview.com/image-sitemap.xml", icon: ImageIcon },
  { label: "Video sitemap", href: "https://www.myjournalview.com/video-sitemap.xml", icon: ExternalLink },
];

const fieldClassName = "mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100";

function isPublished(place) {
  return ["done", "completed", "visited"].includes(String(place?.status || "").trim().toLowerCase());
}

export default function MediaPartnershipsPage({ places = [], isLoading = false, getGalleryUrl, getCoverImageUrl, onBack }) {
  const [search, setSearch] = useState("");
  const [request, setRequest] = useState({
    organisation: "",
    email: "",
    galleryUrls: "",
    galleryScope: "selected",
    publicationUrl: "",
    intendedUse: "",
    delivery: "selected-files",
    message: "",
  });

  const galleries = useMemo(() => places
    .filter(isPublished)
    .map((place) => ({
      ...place,
      galleryUrl: getGalleryUrl(place),
      coverImageUrl: getCoverImageUrl(place),
    }))
    .filter((place) => place.galleryUrl)
    .sort((a, b) => String(a.place_name || "").localeCompare(String(b.place_name || ""))),
  [places, getGalleryUrl, getCoverImageUrl]);

  const filteredGalleries = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return galleries;
    return galleries.filter((place) => [place.place_name, place.category, place.locality]
      .some((value) => String(value || "").toLowerCase().includes(query)));
  }, [galleries, search]);

  const updateRequest = (event) => {
    const { name, value } = event.target;
    setRequest((current) => ({ ...current, [name]: value }));
  };

  const submitRequest = (event) => {
    event.preventDefault();
    const body = [
      "MEDIA & PHOTOGRAPHY REQUEST",
      "",
      `Organisation / website: ${request.organisation}`,
      `Contact email: ${request.email}`,
      `Gallery selection: ${request.galleryScope === "all" ? "All available destination galleries" : "Selected destination galleries"}`,
      ...(request.galleryScope === "all" ? [] : ["Destination gallery URLs:", request.galleryUrls.trim() || "None provided."]),
      `Publication website: ${request.publicationUrl}`,
      `Intended use: ${request.intendedUse}`,
      `Requested option: ${request.delivery === "gallery-link" ? "Link to the public gallery" : "Selected image files after approval"}`,
      "",
      "Additional details:",
      request.message || "None provided.",
      "",
      "I understand that sending this request does not grant permission to publish photographs.",
    ].join("\n");
    const subject = encodeURIComponent("My Journal photography partnership request");
    window.location.href = `mailto:${CONTACT_EMAIL}?subject=${subject}&body=${encodeURIComponent(body)}`;
  };

  return (
    <main className="fixed inset-0 z-[70] h-[100dvh] overflow-y-auto overscroll-y-contain bg-[#f7f8f5] text-slate-800 no-scrollbar">
      <header className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
          <a href="/" onClick={onBack} className="inline-flex items-center gap-2 text-sm font-bold text-slate-600 transition hover:text-emerald-800">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>My Journal</span>
          </a>
          <a href="mailto:my.journal.view@gmail.com?subject=My%20Journal%20photography%20partnership" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-full bg-slate-900 px-4 py-2.5 text-xs font-extrabold text-white transition hover:bg-emerald-800">
            <Mail className="h-4 w-4" aria-hidden="true" /> Contact
          </a>
        </div>
      </header>

      <section className="relative overflow-hidden bg-slate-950 text-white">
        <div className="absolute inset-0 opacity-20" aria-hidden="true">
          <div className="absolute -right-20 -top-32 h-96 w-96 rounded-full bg-emerald-500 blur-3xl" />
          <div className="absolute -bottom-40 left-1/4 h-96 w-96 rounded-full bg-sky-500 blur-3xl" />
        </div>
        <div className="relative mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8 lg:py-24">
          <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-[10px] font-black uppercase tracking-[0.2em] text-emerald-200">
            <Camera className="h-3.5 w-3.5" aria-hidden="true" /> Media & Photography Partnerships
          </p>
          <h1 className="max-w-4xl text-4xl font-black leading-[1.06] tracking-tight sm:text-5xl lg:text-6xl">
            Authentic Photography.<br className="hidden sm:block" /> Personally Explored Destinations.
          </h1>
          <p className="mt-6 max-w-3xl text-base leading-7 text-slate-300 sm:text-lg sm:leading-8">
            My Journal documents Sri Lanka through personally explored destinations, original photography, destination guides and travel experiences.
          </p>
          <p className="mt-3 max-w-3xl text-sm leading-7 text-slate-400 sm:text-base">
            We welcome collaborations with hotels, accommodation providers, travel websites, tour operators and tourism-related organisations interested in featuring destination photography and editorial content.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a href="#destination-galleries" className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-extrabold text-slate-950 transition hover:bg-emerald-400">
              Browse destination galleries <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </a>
            <a href="#photography-request" className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/5 px-5 py-3 text-sm font-bold text-white transition hover:bg-white/10">
              Request photography
            </a>
          </div>
        </div>
      </section>

      <section id="destination-galleries" className="mx-auto max-w-6xl scroll-mt-8 px-4 py-14 sm:px-6 lg:px-8 lg:py-16">
        <a href="/media" className="mb-6 inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-600 transition hover:border-emerald-300 hover:text-emerald-800">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back to Media overview
        </a>
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-700">Browse the journal</p>
            <h2 className="mt-2 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">Destination galleries</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Explore public gallery previews, then include the destination gallery link in a usage request. Every preview uses the existing My Journal watermarked image route.</p>
          </div>
          <label className="relative block w-full sm:max-w-xs">
            <span className="sr-only">Search destination galleries</span>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search destinations" className="w-full rounded-xl border border-slate-200 bg-white py-3 pl-10 pr-4 text-sm outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100" />
          </label>
        </div>

        <div className="mt-7 text-xs font-semibold text-slate-500" aria-live="polite">
          {filteredGalleries.length} {filteredGalleries.length === 1 ? "destination gallery" : "destination galleries"}
        </div>
        {filteredGalleries.length ? (
          <div className="mt-4 max-h-[72vh] overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white no-scrollbar">
            {filteredGalleries.map((place) => (
              <article key={place.id || place.galleryUrl} className="group flex gap-3 border-b border-slate-100 p-3 last:border-b-0 sm:gap-4 sm:p-4">
                <a href={place.galleryUrl} className="relative h-24 w-28 shrink-0 overflow-hidden rounded-xl bg-slate-100 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-500 sm:h-28 sm:w-40" aria-label={`Open ${place.place_name} photo gallery`}>
                  {place.coverImageUrl ? (
                    <>
                      <img src={place.coverImageUrl} alt={`${place.place_name} destination`} loading="lazy" className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.04]" onError={(event) => { event.currentTarget.style.display = "none"; const placeholder = event.currentTarget.nextElementSibling; placeholder?.classList.remove("hidden"); placeholder?.classList.add("grid"); }} />
                      <span className="absolute inset-0 hidden place-items-center text-emerald-800/60"><ImageIcon className="h-6 w-6" aria-hidden="true" /></span>
                    </>
                  ) : <span className="absolute inset-0 grid place-items-center text-emerald-800/60"><ImageIcon className="h-6 w-6" aria-hidden="true" /></span>}
                </a>
                <div className="flex min-w-0 flex-1 flex-col justify-center">
                  <h3 className="text-sm font-extrabold text-slate-900 sm:text-base">{place.place_name}</h3>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-slate-500">
                    {place.category && <span>{place.category}</span>}
                    {place.category && place.locality && <span aria-hidden="true">·</span>}
                    {place.locality && <span>{place.locality}</span>}
                  </p>
                  <a href={place.galleryUrl} className="mt-3 inline-flex w-fit items-center gap-1.5 text-xs font-extrabold text-emerald-800 hover:text-emerald-950">Open gallery <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /></a>
                </div>
                <span className="self-center rounded-full bg-emerald-50 p-2 text-emerald-800" aria-hidden="true"><ArrowUpRight className="h-4 w-4" /></span>
              </article>
            ))}
          </div>
        ) : (
          <div className="mt-5 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
            <MapPin className="mx-auto h-7 w-7 text-slate-400" aria-hidden="true" />
            <p className="mt-3 text-sm font-bold text-slate-700">{search ? "No galleries match that search." : isLoading ? "Loading destination galleries…" : "No destination galleries are available right now."}</p>
            {!search && !isLoading && <p className="mt-1 text-xs text-slate-500">Please try again in a moment.</p>}
          </div>
        )}
      </section>

      <section className="border-y border-slate-200 bg-white">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-14 sm:px-6 md:grid-cols-[0.8fr_1.2fr] lg:px-8 lg:py-16">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-700">Clear and respectful use</p>
            <h2 className="mt-2 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">Photography usage & attribution</h2>
            <p className="mt-3 text-sm leading-6 text-slate-600">My Journal is an independent travel journal, not a stock-photo platform. A public gallery is a preview and does not grant reuse permission.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {[
              ["Copyright stays with its owner", "Copyright is not transferred when permission to publish is granted. Only photographs My Journal owns or is authorised to offer can be approved."],
              ["Ask before publishing", "Requests are reviewed for the specific website and purpose. Sending a request is not approval; written approval is needed before publication."],
              ["Credit and link the destination", "Approved use must show “Photography by My Journal” and link to the relevant destination gallery."],
              ["Permission is normally non-exclusive", "Unless separately agreed, My Journal may continue to publish and share its photographs elsewhere."],
              ["Keep the approved use in scope", "Unless separately approved: no resale, redistribution, sublicensing, stock-photo uploads, credit removal, or unrelated advertising use."],
              ["Reasonable edits only", "Cropping and resizing may be permitted when credit remains visible and the photograph's meaning is not distorted."],
            ].map(([title, body]) => (
              <div key={title} className="rounded-2xl border border-slate-200 bg-[#fbfcfa] p-4">
                <h3 className="text-sm font-extrabold text-slate-900">{title}</h3>
                <p className="mt-2 text-xs leading-5 text-slate-600">{body}</p>
              </div>
            ))}
          </div>
          <div className="md:col-span-2 flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs leading-5 text-amber-950">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
            <p>A watermark is a deterrent, not a guarantee against extraction. Some original Google Photos URLs may remain accessible to people who already have them. Any formal commercial agreement or licensing arrangement requires separate review and approval by the appropriate account owner or guardian.</p>
          </div>
        </div>
      </section>

      <section id="photography-request" className="mx-auto max-w-6xl scroll-mt-8 px-4 py-14 sm:px-6 lg:px-8 lg:py-16">
        <a href="/media" className="mb-6 inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-600 transition hover:border-emerald-300 hover:text-emerald-800">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back to Media overview
        </a>
        <div className="grid gap-8 lg:grid-cols-[0.8fr_1.2fr] lg:gap-12">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-700">Start a conversation</p>
            <h2 className="mt-2 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">Interested in featuring My Journal photography?</h2>
            <p className="mt-4 text-sm leading-6 text-slate-600">Share one or more destination gallery links, or request the full gallery collection, and explain where and how you would like to use the photographs. We can review the request and discuss suitable images and attribution arrangements.</p>
            <ol className="mt-6 space-y-3 text-sm text-slate-700">
              {["Browse one or more public destination galleries.", "Send the gallery links (or request the full collection) and intended use using the form.", "Wait for written approval before publishing.", "After approval, receive selected files separately and publish with the agreed credit and backlink."].map((step, index) => (
                <li key={step} className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-[10px] font-black text-emerald-900">{index + 1}</span><span className="leading-6">{step}</span></li>
              ))}
            </ol>
            <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 text-xs leading-5 text-slate-600">
              <p className="font-extrabold text-slate-900">Destination-specific credit</p>
              <p className="mt-1">Photography by My Journal — link to the matching gallery, for example <span className="font-semibold">myjournalview.com/gallery/chariot-path</span>.</p>
            </div>
          </div>

          <form onSubmit={submitRequest} className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
            <h3 className="text-lg font-black text-slate-900">Photography usage request</h3>
            <p className="mt-1 text-xs leading-5 text-slate-500">Submitting opens an email addressed to My Journal with the details below. No request is approved automatically.</p>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="text-xs font-bold text-slate-700">Organisation or website name *<input name="organisation" value={request.organisation} onChange={updateRequest} required maxLength={160} className={fieldClassName} /></label>
              <label className="text-xs font-bold text-slate-700">Contact email *<input type="email" name="email" value={request.email} onChange={updateRequest} required maxLength={254} className={fieldClassName} /></label>
              <label className="text-xs font-bold text-slate-700 sm:col-span-2">Which galleries would you like to use? *
                <select name="galleryScope" value={request.galleryScope} onChange={updateRequest} className={fieldClassName}>
                  <option value="selected">One or more selected galleries</option>
                  <option value="all">Request access to the full destination gallery collection</option>
                </select>
              </label>
              {request.galleryScope === "selected" && <label className="text-xs font-bold text-slate-700 sm:col-span-2">Destination gallery URL(s) *<textarea name="galleryUrls" value={request.galleryUrls} onChange={updateRequest} required rows={3} placeholder="Paste one gallery URL per line: https://www.myjournalview.com/gallery/..." className={`${fieldClassName} resize-y`} /></label>}
              <label className="text-xs font-bold text-slate-700">Where will it be published? *<input type="url" name="publicationUrl" value={request.publicationUrl} onChange={updateRequest} required placeholder="https://example.com/page" className={fieldClassName} /></label>
              <label className="text-xs font-bold text-slate-700 sm:col-span-2">Intended use *<input name="intendedUse" value={request.intendedUse} onChange={updateRequest} required maxLength={240} placeholder="For example, a hotel destination guide" className={fieldClassName} /></label>
              <label className="text-xs font-bold text-slate-700 sm:col-span-2">What would you like to use?
                <select name="delivery" value={request.delivery} onChange={updateRequest} className={fieldClassName}>
                  <option value="selected-files">Selected image files after approval</option>
                  <option value="gallery-link">Link to the public gallery only</option>
                </select>
              </label>
              <label className="text-xs font-bold text-slate-700 sm:col-span-2">Additional message<textarea name="message" value={request.message} onChange={updateRequest} rows={4} maxLength={3000} className={`${fieldClassName} resize-y`} /></label>
            </div>
            <p className="mt-4 text-[11px] leading-5 text-slate-500">The request includes only the information you enter here. It is sent through your email application to {CONTACT_EMAIL}.</p>
            <button type="submit" className="mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-3 text-sm font-extrabold text-white transition hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-200 sm:w-auto">
              Prepare email request <Mail className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>
        </div>
      </section>

      <section className="border-y border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-1 h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
            <div>
              <h2 className="text-xl font-black text-slate-900">Content discovery resources</h2>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">Follow newly published articles and videos with the RSS feeds. Sitemaps support search-engine discovery; the image sitemap is for search engines, not a photo-download catalogue. Destination gallery pages are the preferred way to browse photographs.</p>
            </div>
          </div>
          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {RESOURCE_LINKS.map(({ label, href, icon: Icon }) => (
              <a key={href} href={href} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-[#fbfcfa] px-4 py-3 text-sm font-bold text-slate-700 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-900">
                <span className="inline-flex items-center gap-2"><Icon className="h-4 w-4 text-emerald-700" aria-hidden="true" />{label}</span>
                <ArrowUpRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              </a>
            ))}
          </div>
          <p className="mt-4 text-[11px] text-slate-500">Please use the public feeds and sitemaps for discovery. They do not authorise bulk image extraction or reuse.</p>
        </div>
      </section>

      <footer className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-8 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
        <p>© {new Date().getFullYear()} My Journal · Sri Lanka destination photography and field notes</p>
        <nav aria-label="Media page footer" className="flex flex-wrap gap-x-5 gap-y-2 font-semibold">
          <a href="/about" className="hover:text-emerald-800">About</a>
          <a href="/privacy" className="hover:text-emerald-800">Privacy</a>
          <a href="/terms" className="hover:text-emerald-800">Terms</a>
        </nav>
      </footer>
    </main>
  );
}
