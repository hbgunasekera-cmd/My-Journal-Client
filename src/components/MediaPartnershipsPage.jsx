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
  Plus,
  Rss,
  Search,
} from "lucide-react";

const CONTACT_EMAIL = "my.journal.view@gmail.com";

const RESOURCE_LINKS = [
  { label: "Articles RSS feed", href: "https://www.myjournalview.com/api/feed", icon: Rss },
  { label: "Video RSS feed", href: "https://www.myjournalview.com/api/video-feed", icon: Rss },
];

const fieldClassName = "mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100";

function isPublished(place) {
  return ["done", "completed", "visited"].includes(String(place?.status || "").trim().toLowerCase());
}

function getGallerySelectionKey(place) {
  return String(place?.id || place?.slug || place?.place_name || "");
}

export default function MediaPartnershipsPage({ places = [], isLoading = false, getGalleryUrl, getCoverImageUrl, supabaseClient, onBack }) {
  const [search, setSearch] = useState("");
  const [selectedGalleryKeys, setSelectedGalleryKeys] = useState([]);
  const [requestError, setRequestError] = useState("");
  const [emailNotice, setEmailNotice] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [request, setRequest] = useState({
    organisation: "",
    email: "",
    galleryScope: "selected",
    publicationUrl: "",
    intendedUse: "",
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

  const selectedGalleries = useMemo(() => galleries.filter((place) =>
    selectedGalleryKeys.includes(getGallerySelectionKey(place))), [galleries, selectedGalleryKeys]);
  const requestedGalleries = request.galleryScope === "all" ? galleries : selectedGalleries;
  const requestedLocationNames = requestedGalleries.map((place) => place.place_name).filter(Boolean);

  const updateRequest = (event) => {
    const { name, value } = event.target;
    setRequest((current) => ({ ...current, [name]: value }));
  };

  const toggleGallerySelection = (place) => {
    const galleryKey = getGallerySelectionKey(place);
    setRequestError("");
    setEmailNotice("");
    setSelectedGalleryKeys((current) => current.includes(galleryKey)
      ? current.filter((key) => key !== galleryKey)
      : [...current, galleryKey]);
  };

  const openGallery = (place) => {
    const publicGalleryUrl = new URL(place.galleryUrl, window.location.origin);
    publicGalleryUrl.search = "";
    publicGalleryUrl.hash = "";
    window.open(publicGalleryUrl.href, "_blank", "noopener,noreferrer");
  };

  const submitRequest = async (event) => {
    event.preventDefault();
    if (isSubmitting) return;
    if (request.galleryScope === "selected" && selectedGalleries.length === 0) {
      setRequestError("Add at least one destination to your request.");
      setEmailNotice("");
      return;
    }
    setRequestError("");

    const publicationWebsite = request.publicationUrl.trim();
    const publicationUrl = /^https?:\/\//i.test(publicationWebsite)
      ? publicationWebsite
      : `https://${publicationWebsite.replace(/^\/+/, "")}`;
    const isAllPublishedSelected = request.galleryScope === "all";
    const locationsFileName = "my-journal-selected-locations.txt";
    const body = [
      "MEDIA & PHOTOGRAPHY REQUEST",
      "",
      `Organisation / website: ${request.organisation}`,
      `Contact email: ${request.email}`,
      isAllPublishedSelected
        ? "Locations: All Published Locations Galleries"
        : `Locations: Selected locations (see attached ${locationsFileName})`,
      `Publication website: ${publicationUrl}`,
      `Intended use: ${request.intendedUse}`,
      "",
      "Additional details:",
      request.message || "None provided.",
      "",
      "I understand that sending this request does not grant permission to publish photographs.",
    ].join("\n");

    if (!isAllPublishedSelected) {
      try {
        const locationList = `${requestedLocationNames.join("\n")}\n`;
        const listFile = new Blob([locationList], { type: "text/plain;charset=utf-8" });
        const fileUrl = URL.createObjectURL(listFile);
        const downloadLink = document.createElement("a");
        downloadLink.href = fileUrl;
        downloadLink.download = locationsFileName;
        document.body.appendChild(downloadLink);
        downloadLink.click();
        downloadLink.remove();
        window.setTimeout(() => URL.revokeObjectURL(fileUrl), 1000);
        setEmailNotice(`Downloaded ${locationsFileName}. Attach it to the email draft before sending.`);
      } catch {
        setRequestError("Could not download the selected location list. Please try again.");
        setEmailNotice("");
        return;
      }
    } else {
      setEmailNotice("");
    }

    const subject = encodeURIComponent("My Journal photography partnership request");
    const mailtoUrl = `mailto:${CONTACT_EMAIL}?subject=${subject}&body=${encodeURIComponent(body)}`;
    setIsSubmitting(true);

    let insertPromise;
    try {
      if (!supabaseClient) throw new Error("Database connection is unavailable.");
      insertPromise = supabaseClient.from("media_partner_requests").insert([{
        organisation: request.organisation.trim(),
        contact_email: request.email.trim(),
        publication_url: publicationUrl,
        request_scope: request.galleryScope,
        requested_locations: isAllPublishedSelected
          ? ["All Published Locations"]
          : requestedLocationNames,
        intended_use: request.intendedUse.trim(),
        additional_message: request.message.trim() || null,
      }]);
    } catch (error) {
      insertPromise = Promise.resolve({ error });
    }

    // Open the mail composer during the original click gesture so browsers do
    // not block it while the database request is in flight.
    window.open(mailtoUrl, "_blank", "noopener,noreferrer");

    try {
      const { error } = await insertPromise;
      if (error) throw error;
      const attachmentNotice = isAllPublishedSelected
        ? ""
        : `Downloaded ${locationsFileName}. Attach it to the email draft before sending. `;
      setEmailNotice(`${attachmentNotice}Request recorded and awaiting review.`);
      setRequestError("");
    } catch (error) {
      console.error("Media partnership request could not be recorded:", error);
      setRequestError("The email draft opened, but we could not record this request. Please try again or contact My Journal directly.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="fixed inset-0 z-[70] h-[100dvh] overflow-y-auto overscroll-y-contain bg-[#f7f8f5] text-slate-800 no-scrollbar">
      <header className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
          <a href="/" onClick={onBack} className="inline-flex items-center gap-2 text-sm font-bold text-slate-600 transition hover:text-emerald-800">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>My Journal</span>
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
        </div>
      </section>

      <section id="destination-galleries" className="mx-auto max-w-6xl scroll-mt-8 px-4 py-14 sm:px-6 lg:px-8 lg:py-16">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-700">Browse the journal</p>
            <h2 className="mt-2 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">Destination galleries</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Use Open Gallery to preview a destination, or select Add to include its name in your photography request. Gallery links are not included in the request email; any approved photo access is provided separately.</p>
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
              <article key={getGallerySelectionKey(place)} className="group flex gap-3 border-b border-slate-100 p-3 last:border-b-0 sm:gap-4 sm:p-4">
                <div className="relative h-24 w-28 shrink-0 overflow-hidden rounded-xl bg-slate-100 sm:h-28 sm:w-40">
                  {place.coverImageUrl ? (
                    <>
                      <img src={place.coverImageUrl} alt={`${place.place_name} destination`} loading="lazy" className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.04]" onError={(event) => { event.currentTarget.style.display = "none"; const placeholder = event.currentTarget.nextElementSibling; placeholder?.classList.remove("hidden"); placeholder?.classList.add("grid"); }} />
                      <span className="absolute inset-0 hidden place-items-center text-emerald-800/60"><ImageIcon className="h-6 w-6" aria-hidden="true" /></span>
                    </>
                  ) : <span className="absolute inset-0 grid place-items-center text-emerald-800/60"><ImageIcon className="h-6 w-6" aria-hidden="true" /></span>}
                </div>
                <div className="flex min-w-0 flex-1 flex-col justify-center">
                  <h3 className="text-sm font-extrabold text-slate-900 sm:text-base">{place.place_name}</h3>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-slate-500">
                    {place.category && <span>{place.category}</span>}
                    {place.category && place.locality && <span aria-hidden="true">·</span>}
                    {place.locality && <span>{place.locality}</span>}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => openGallery(place)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-extrabold text-slate-700 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600" aria-label={`Open ${place.place_name} gallery in a new tab`}>
                      Open Gallery <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button type="button" onClick={() => toggleGallerySelection(place)} aria-pressed={selectedGalleryKeys.includes(getGallerySelectionKey(place))} aria-label={`${selectedGalleryKeys.includes(getGallerySelectionKey(place)) ? "Remove" : "Add"} ${place.place_name} to request`} className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-extrabold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${selectedGalleryKeys.includes(getGallerySelectionKey(place)) ? "border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800" : "border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100"}`}>
                      {selectedGalleryKeys.includes(getGallerySelectionKey(place)) ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> : <Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                      {selectedGalleryKeys.includes(getGallerySelectionKey(place)) ? "Added" : "Add"}
                    </button>
                  </div>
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
        </div>
      </section>

      <section id="photography-request" className="mx-auto max-w-6xl scroll-mt-8 px-4 py-14 sm:px-6 lg:px-8 lg:py-16">
        <div className="grid gap-8 lg:grid-cols-[0.8fr_1.2fr] lg:gap-12">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-700">Start a conversation</p>
            <h2 className="mt-2 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">Interested in featuring My Journal photography?</h2>
            <p className="mt-4 text-sm leading-6 text-slate-600">Choose destinations with the Add buttons above, describe where and how you would like to use the photographs, then prepare an email request. The email lists location names only. We review each request and provide any approved photo access separately.</p>
            <ol className="mt-6 space-y-3 text-sm text-slate-700">
              {["Browse the destination list and open galleries to preview them.", "Click Add beside each location you want included; its name appears in the Locations field.", "Enter your publication website and intended use, then prepare the email request.", "Wait for written approval. If approved, My Journal will provide the agreed photo access and credit instructions separately."].map((step, index) => (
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
              <label className="text-xs font-bold text-slate-700 sm:col-span-2">Request scope *
                <select name="galleryScope" value={request.galleryScope} onChange={updateRequest} className={fieldClassName}>
                  <option value="selected">Selected locations</option>
                  <option value="all">All published locations ({galleries.length})</option>
                </select>
              </label>
              <label className="text-xs font-bold text-slate-700 sm:col-span-2">Locations *<textarea readOnly value={requestedLocationNames.join("\n")} rows={Math.min(Math.max(requestedLocationNames.length || 2, 2), 8)} placeholder={request.galleryScope === "all" ? "All published locations will be included." : "Click Add beside each location you want to request."} className={`${fieldClassName} resize-y bg-slate-50`} /></label>
              {requestError && <p role="alert" className="-mt-2 text-xs font-semibold text-rose-700 sm:col-span-2">{requestError}</p>}
              {request.galleryScope === "all" && <p className="-mt-2 text-xs leading-5 text-slate-500 sm:col-span-2">All {galleries.length} published location names will be included. No gallery URLs are added to the email.</p>}
              {request.galleryScope === "selected" && <p className="-mt-2 text-xs leading-5 text-slate-500 sm:col-span-2">{selectedGalleries.length} location{selectedGalleries.length === 1 ? "" : "s"} selected. Only location names are included in the email.</p>}
              <label className="text-xs font-bold text-slate-700">Where will it be published? *<input type="text" inputMode="url" autoCapitalize="none" name="publicationUrl" value={request.publicationUrl} onChange={updateRequest} required placeholder="www.example.com/page" className={fieldClassName} /><span className="mt-1 block font-normal text-slate-500">Enter the website starting with www. No http:// or https:// needed.</span></label>
              <label className="text-xs font-bold text-slate-700 sm:col-span-2">Intended use *<input name="intendedUse" value={request.intendedUse} onChange={updateRequest} required maxLength={240} placeholder="For example, a hotel destination guide" className={fieldClassName} /></label>
              <label className="text-xs font-bold text-slate-700 sm:col-span-2">Additional message<textarea name="message" value={request.message} onChange={updateRequest} rows={4} maxLength={3000} className={`${fieldClassName} resize-y`} /></label>
            </div>
            <p className="mt-4 text-[11px] leading-5 text-slate-500">The email draft opens in your email application addressed to {CONTACT_EMAIL}. For selected locations, attach the downloaded text file before sending.</p>
            {emailNotice && <p role="status" className="mt-2 text-xs font-semibold text-emerald-800">{emailNotice}</p>}
            <button type="submit" disabled={isSubmitting} className="mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-3 text-sm font-extrabold text-white transition hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-200 disabled:cursor-wait disabled:opacity-70 sm:w-auto">
              {isSubmitting ? "Recording request…" : "Prepare email request"} <Mail className="h-4 w-4" aria-hidden="true" />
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
