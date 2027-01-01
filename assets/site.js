const list = document.querySelector("#property-list");
let properties = window.PRIME_PROPERTIES || [];
const PRIME_SUPABASE_URL = "https://dtsptsaqetbzpscjhzki.supabase.co";
const PRIME_SUPABASE_KEY = "sb_publishable_b1OKeUHvXoqxcIVscMReuQ_4ieB9Iqo";
let selectedTransaction = "all";
const searchInput = document.querySelector("#property-search");
const sortSelect = document.querySelector("#property-sort");
const count = document.querySelector("#listing-count");
const heroTransaction = document.querySelector("#search-transaction");
const heroArea = document.querySelector("#search-area");
const heroType = document.querySelector("#search-type");

function escapeHTML(value){
  return String(value ?? "").replace(/[&<>"\']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","\'":"&#39;"}[char]));
}
function normalizeSearchText(value){
  return String(value ?? "").toLocaleLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^\p{L}\p{N}]+/gu," ").trim();
}
function isSafePropertyPhoto(path){
  if (typeof path !== "string" || path.includes("..")) return false;
  if (/^assets\/properties\/[A-Za-z0-9._-]+\.(?:jpe?g|png|webp)$/i.test(path)) return true;
  try {
    const url = new URL(path);
    return url.origin === PRIME_SUPABASE_URL &&
      /^\/storage\/v1\/object\/public\/prime-property-photos\/[A-Za-z0-9._/-]+\.(?:jpe?g|png|webp)$/i.test(url.pathname);
  } catch {
    return false;
  }
}

async function loadLiveProperties(){
  try {
    const headers = {"apikey":PRIME_SUPABASE_KEY,"Authorization":"Bearer "+PRIME_SUPABASE_KEY};
    const response = await fetch(PRIME_SUPABASE_URL + "/rest/v1/properties?select=id,title,transaction,property_type,location,price_label,size_value,size_unit,bedrooms,bathrooms,description,status,created_at&status=eq.published&order=created_at.desc", {headers});
    if(!response.ok) throw new Error("Public property request failed ("+response.status+").");
    const rows = await response.json();
    const live = await Promise.all(rows.map(async p => {
      // A photo-query failure should not hide an otherwise valid published listing.
      let photoRows = [];
      try {
        const photoResponse = await fetch(PRIME_SUPABASE_URL + "/rest/v1/property_photos?select=storage_path,alt_text,display_order&property_id=eq."+encodeURIComponent(p.id)+"&order=display_order.asc", {headers});
        if (photoResponse.ok) photoRows = await photoResponse.json();
        else console.warn("PRIME property photos unavailable for listing:", p.id, photoResponse.status);
      } catch (photoError) {
        console.warn("PRIME property photos could not be loaded for listing:", p.id, photoError);
      }
      const photos = photoRows.slice(0,10).filter(photo => typeof photo.storage_path === "string" && photo.storage_path.length > 0).map(photo => PRIME_SUPABASE_URL + "/storage/v1/object/public/prime-property-photos/" + photo.storage_path.split("/").map(encodeURIComponent).join("/"));
      const size = p.size_value ? "Approximately " + Number(p.size_value).toLocaleString("en-US") + " " + (p.size_unit || "m²") : "";
      return {
        id:p.id, title:p.title, type:p.property_type, transaction:p.transaction,
        location:p.location, size, bedrooms:p.bedrooms, bathrooms:p.bathrooms, description:p.description,
        price:p.price_label || "Price on enquiry",
        status:p.status === "published" ? "Enquire for availability" : p.status,
        isPublished:p.status === "published",
        photos
      };
    }));
    properties = live;
    refreshEnquiryPropertyOptions();
    renderProperties();
  } catch(error) {
    console.error("PRIME live property loading failed:", error);
    // Keep the safe static fallback visible if the public database cannot be reached.
  }
}

function renderProperties(){
  const term = normalizeSearchText(searchInput?.value);
  const areaTerm = normalizeSearchText(heroArea?.value);
  const typeFilter = heroType?.value || "all";
  let matches = properties.filter(p => {
    const transactionMatch = selectedTransaction === "all" || p.transaction === selectedTransaction || (selectedTransaction === "plot" && /land|plot/i.test(p.type));
    const searchMatch = !term || normalizeSearchText([p.title,p.type,p.location,p.description,p.size].join(" ")).includes(term);
    const areaMatch = !areaTerm || normalizeSearchText(p.location).includes(areaTerm);
    const typeMatch = typeFilter === "all" || (typeFilter === "commercial" && /commercial/i.test(p.type)) || (typeFilter === "residential" && /residential|house|home/i.test(p.type)) || (typeFilter === "land" && /land|plot/i.test(p.type));
    return transactionMatch && searchMatch && areaMatch && typeMatch;
  });
  const sort = sortSelect?.value || "newest";
  if(sort === "title") matches.sort((a,b)=>a.title.localeCompare(b.title));
  if(sort === "location") matches.sort((a,b)=>a.location.localeCompare(b.location));
  count.textContent = matches.length + (matches.length === 1 ? " property" : " properties");
  if (!matches.length) {
    const searchedArea = heroArea?.value.trim();
    const message = searchedArea
      ? "There are currently no published properties listed in " + escapeHTML(searchedArea) + ". Please contact PRIME and we can help you find available options in this area."
      : selectedTransaction === "rent" && !term
        ? "There are no confirmed rental listings at the moment. Contact PRIME and we can help with your search."
        : "No properties are currently available for that search. Try another area or contact PRIME for assistance.";
    list.innerHTML = '<div class="listing-empty"><strong>No properties currently listed' + (searchedArea ? ' in ' + escapeHTML(searchedArea) : '') + '</strong><br>' + message + '</div>';
    return;
  }
  list.innerHTML = matches.map(p => {
    const message = encodeURIComponent("Hello PRIME, I am enquiring about " + p.title + " at " + p.location + ". Please share further details and viewing arrangements.");
    const listingStatus = p.transaction === "sale" ? "FOR SALE" : p.transaction === "rent" ? "TO RENT" : p.type.toUpperCase();
    const sizeFact = p.size ? '<div class="property-fact"><strong>' + escapeHTML(p.size) + '</strong>Property size</div>' : '';
    const photos = Array.isArray(p.photos) ? p.photos.filter(isSafePropertyPhoto).slice(0, 10) : [];
    const gallery = photos.length
      ? '<div class="property-gallery" data-gallery="' + escapeHTML(p.id) + '">' +
          '<button class="gallery-main" type="button" data-gallery-open="0" aria-label="Open property photo"><img src="' + photos[0] + '" alt="' + escapeHTML(p.title) + '" loading="lazy"><span class="gallery-count">Photo 1 of ' + photos.length + '</span></button>' +
          (photos.length > 1 ? '<div class="gallery-thumbs">' + photos.map((src,i) => '<button type="button" class="gallery-thumb ' + (i===0?'active':'') + '" data-gallery-thumb="' + i + '" aria-label="Show photo ' + (i+1) + '"><img src="' + src + '" alt="" loading="lazy"></button>').join('') + '</div>' : '') +
        '</div>'
      : '<div class="property-visual"><div class="property-visual-inner"><strong>PRIME PROPERTY</strong><span>Property photographs will appear here</span></div></div>';
    return '<article class="property-result">' +
      gallery +
      '<div class="property-result-content"><div class="property-result-top"><span class="property-tag">' + escapeHTML(listingStatus) + '</span><span class="property-status">' + escapeHTML(p.status || "Enquire for availability") + '</span></div>' +
      '<h3>' + escapeHTML(p.title) + '</h3><p class="property-location">⌖ ' + escapeHTML(p.location) + '</p><p class="property-price">' + escapeHTML(p.price) + '</p>' +
      '<div class="property-facts">' + sizeFact + '<div class="property-fact"><strong>' + escapeHTML(p.type) + '</strong>Property type</div>' + (p.bedrooms != null ? '<div class="property-fact"><strong>' + escapeHTML(p.bedrooms) + '</strong>Bedrooms</div>' : '') + (p.bathrooms != null ? '<div class="property-fact"><strong>' + escapeHTML(p.bathrooms) + '</strong>Bathrooms</div>' : '') + '</div>' +
      '<p class="property-description">' + escapeHTML(p.description) + '</p><div class="property-result-bottom"><button type="button" class="property-details-button" data-property-details="' + escapeHTML(p.id) + '">View full details →</button><a href="https://wa.me/260976925565?text=' + message + '" target="_blank" rel="noopener">WhatsApp enquiry →</a></div></div></article>';
  }).join("");
}
list?.addEventListener("click", event => {
  const detailsButton = event.target.closest("[data-property-details]");
  if (detailsButton) {
    const property = properties.find(p => p.id === detailsButton.dataset.propertyDetails);
    if (!property) return;
    let panel = document.querySelector("#prime-property-details");
    if (!panel) {
      panel = document.createElement("div");
      panel.id = "prime-property-details";
      panel.className = "property-details-overlay";
      panel.setAttribute("role","dialog");
      panel.setAttribute("aria-modal","true");
      panel.setAttribute("aria-labelledby","property-details-title");
      document.body.appendChild(panel);
      panel.addEventListener("click", e => {
        const similarCard = e.target.closest(".property-similar-card[data-property-details]");
        if (similarCard) {
          const proxy = document.createElement("button");
          proxy.type = "button";
          proxy.hidden = true;
          proxy.dataset.propertyDetails = similarCard.dataset.propertyDetails;
          list.appendChild(proxy);
          proxy.click();
          proxy.remove();
          return;
        }
        if (e.target === panel || e.target.closest("[data-details-close]")) panel.classList.remove("open");
        const photoButton = e.target.closest("[data-details-photo]");
        if (photoButton) {
          const img = panel.querySelector(".property-details-photo");
          img.src = photoButton.dataset.detailsPhoto;
          panel.querySelectorAll(".property-details-thumbs button").forEach(b => b.classList.toggle("active", b === photoButton));
        }
      });
      document.addEventListener("keydown", e => {
        if (e.key === "Escape") panel.classList.remove("open");
      });
    }
    const photos = (property.photos || []).filter(isSafePropertyPhoto).slice(0,10);
    const listingStatus = property.transaction === "sale" ? "FOR SALE" : property.transaction === "rent" ? "TO RENT" : property.type.toUpperCase();
    const facts = [
      property.type ? ["Property type",property.type] : null,
      property.transaction ? ["Availability",listingStatus] : null,
      property.size ? ["Property size",property.size] : null,
      property.bedrooms != null ? ["Bedrooms",property.bedrooms] : null,
      property.bathrooms != null ? ["Bathrooms",property.bathrooms] : null
    ].filter(Boolean);
    const message = encodeURIComponent("Hello PRIME, I am enquiring about " + property.title + " at " + property.location + ". Please share further details and viewing arrangements.");
    const similar = properties.filter(p => p.id !== property.id && p.isPublished === true).slice(0,3);
    const locationSearch = encodeURIComponent(property.location + ", Lusaka, Zambia");
    const enquiryLink = '<button type="button" class="property-details-enquire" data-details-enquire="' + escapeHTML(property.id) + '">Send a property enquiry →</button>';
    const similarMarkup = similar.length ? '<section class="property-similar"><div class="property-details-section-heading"><span>KEEP EXPLORING</span><h3>Similar properties</h3></div><div class="property-similar-grid">' + similar.map(p => '<button type="button" class="property-similar-card" data-property-details="' + escapeHTML(p.id) + '">' + (p.photos && p.photos.length && isSafePropertyPhoto(p.photos[0]) ? '<img src="' + p.photos[0] + '" alt="" loading="lazy">' : '<span class="property-similar-placeholder">PRIME PROPERTY</span>') + '<span><strong>' + escapeHTML(p.title) + '</strong><small>' + escapeHTML(p.location) + '</small><b>' + escapeHTML(p.price) + '</b></span></button>').join('') + '</div></section>' : '';
    panel.innerHTML = '<div class="property-details-panel"><button type="button" class="property-details-close" data-details-close aria-label="Close details">×</button>' +
      '<div class="property-details-gallery">' + (photos.length ? '<img class="property-details-photo" src="' + photos[0] + '" alt="' + escapeHTML(property.title) + '">' + (photos.length > 1 ? '<div class="property-details-thumbs">' + photos.map((src,i) => '<button type="button" class="' + (i===0?'active':'') + '" data-details-photo="' + src + '" aria-label="View photo ' + (i+1) + '"><img src="' + src + '" alt=""></button>').join('') + '</div>' : '') : '<div class="property-details-no-photo"><strong>PRIME PROPERTY</strong><span>Photographs available on request</span></div>') + '<span class="property-details-photo-count">' + (photos.length ? photos.length + (photos.length === 1 ? ' photograph' : ' photographs') : 'Photo gallery') + '</span></div>' +
      '<div class="property-details-body"><div class="property-details-heading"><span class="property-tag">' + escapeHTML(listingStatus) + '</span><span class="property-details-ref">PRIME LISTING · ' + escapeHTML(property.id) + '</span></div><h2 id="property-details-title">' + escapeHTML(property.title) + '</h2><p class="property-location">⌖ ' + escapeHTML(property.location) + '</p><p class="property-details-price">' + escapeHTML(property.price) + '</p>' +
      '<div class="property-details-facts">' + facts.map(([label,value]) => '<div><small>' + escapeHTML(label) + '</small><strong>' + escapeHTML(value) + '</strong></div>').join('') + '</div>' +
      '<section class="property-details-section"><span class="property-details-kicker">ABOUT THIS PROPERTY</span><h3>Property description</h3><p class="property-details-description">' + escapeHTML(property.description || "Please contact PRIME for further property details.") + '</p></section>' +
      '<section class="property-details-location"><span class="property-details-kicker">LOCATION</span><h3>' + escapeHTML(property.location) + '</h3><p>Contact PRIME for further location information and to arrange a viewing.</p><a href="https://www.google.com/maps/search/?api=1&query=' + locationSearch + '" target="_blank" rel="noopener">Explore this area on Google Maps ↗</a></section>' +
      '<div class="property-details-actions">' + enquiryLink + '<a class="property-details-contact" href="https://wa.me/260976925565?text=' + message + '" target="_blank" rel="noopener">WhatsApp PRIME ↗</a></div>' +
      '<section class="property-agent-card" aria-label="Listing agent"><div class="property-agent-avatar" aria-hidden="true"><img src="https://dtsptsaqetbzpscjhzki.supabase.co/storage/v1/object/public/prime-property-photos/agent-profile/andrew-kazembe?v=2" alt="" onerror="this.remove()"><span>AK</span></div><div class="property-agent-info"><span class="property-details-kicker">YOUR PRIME PROPERTY AGENT</span><h3>Andrew Kazembe</h3><p>PRIME Property Agent</p><div class="property-agent-links"><a href="tel:+260976925565">Call +260 976 925 565</a><a href="https://wa.me/260976925565?text=Hello%20Andrew%2C%20I%20am%20enquiring%20about%20a%20PRIME%20property." target="_blank" rel="noopener">WhatsApp Andrew ↗</a></div></div></section><p class="property-details-note">Property information and availability should be confirmed directly with PRIME before making a decision.</p></div>' + similarMarkup + '</div>';
    panel.querySelector("[data-details-enquire]")?.addEventListener("click", () => {
      if (enquiryProperty) enquiryProperty.value = property.id;
      if (enquiryTypeSelect) enquiryTypeSelect.value = property.transaction === "rent" ? "Renting a property" : property.transaction === "sale" ? "Buying a property" : property.type.toLowerCase().includes("land") ? "Land or plots" : "Other enquiry";
      updateCleaningFields();
      const messageField = enquiryForm?.querySelector('[name="message"]');
      if (messageField) messageField.value = "I am interested in " + property.title + " at " + property.location + ". Please contact me with further details and viewing arrangements.";
      panel.classList.remove("open");
      document.querySelector("#enquiry")?.scrollIntoView({behavior:"smooth",block:"start"});
      window.setTimeout(() => messageField?.focus(), 350);
    });
    panel.classList.add("open");
    panel.querySelector("[data-details-close]")?.focus();
    return;
  }
  const thumb = event.target.closest("[data-gallery-thumb]");
  if (thumb) {
    const gallery = thumb.closest("[data-gallery]");
    const property = properties.find(p => p.id === gallery?.dataset.gallery);
    const photos = (property?.photos || []).filter(Boolean).slice(0,10);
    const index = Number(thumb.dataset.galleryThumb);
    if (!photos[index]) return;
    gallery.querySelector(".gallery-main img").src = photos[index];
    gallery.querySelector(".gallery-main img").alt = property.title;
    gallery.querySelector(".gallery-count").textContent = "Photo " + (index+1) + " of " + photos.length;
    gallery.querySelector(".gallery-main").dataset.galleryOpen = String(index);
    gallery.querySelectorAll(".gallery-thumb").forEach((button,i) => button.classList.toggle("active", i === index));
    return;
  }
  const opener = event.target.closest("[data-gallery-open]");
  if (opener) {
    const gallery = opener.closest("[data-gallery]");
    const property = properties.find(p => p.id === gallery?.dataset.gallery);
    const photos = (property?.photos || []).filter(Boolean).slice(0,10);
    const index = Number(opener.dataset.galleryOpen);
    if (!photos.length) return;
    let viewer = document.querySelector("#prime-photo-viewer");
    if (!viewer) {
      viewer = document.createElement("div");
      viewer.id = "prime-photo-viewer";
      viewer.className = "photo-viewer";
      viewer.innerHTML = '<button class="photo-viewer-close" type="button" aria-label="Close photo">×</button><button class="photo-viewer-prev" type="button" aria-label="Previous photo">‹</button><img alt=""><button class="photo-viewer-next" type="button" aria-label="Next photo">›</button><span class="photo-viewer-count"></span>';
      document.body.appendChild(viewer);
      viewer.addEventListener("click", e => {
        if (e.target === viewer || e.target.closest(".photo-viewer-close")) viewer.classList.remove("open");
        if (e.target.closest(".photo-viewer-prev") || e.target.closest(".photo-viewer-next")) {
          const delta = e.target.closest(".photo-viewer-prev") ? -1 : 1;
          const next = (Number(viewer.dataset.index) + delta + Number(viewer.dataset.total)) % Number(viewer.dataset.total);
          showPhotoViewer(viewer, next);
        }
      });
      // Allow visitors to swipe horizontally through the enlarged property photos.
      let swipeStartX = 0;
      let swipeStartY = 0;
      viewer.addEventListener("touchstart", e => {
        if (!e.changedTouches.length) return;
        swipeStartX = e.changedTouches[0].clientX;
        swipeStartY = e.changedTouches[0].clientY;
      }, {passive:true});
      viewer.addEventListener("touchend", e => {
        if (!e.changedTouches.length) return;
        const dx = e.changedTouches[0].clientX - swipeStartX;
        const dy = e.changedTouches[0].clientY - swipeStartY;
        if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
        const delta = dx < 0 ? 1 : -1;
        const next = (Number(viewer.dataset.index) + delta + Number(viewer.dataset.total)) % Number(viewer.dataset.total);
        showPhotoViewer(viewer, next);
      }, {passive:true});
      document.addEventListener("keydown", e => {
        if (!viewer.classList.contains("open")) return;
        if (e.key === "Escape") viewer.classList.remove("open");
        if (e.key === "ArrowLeft") viewer.querySelector(".photo-viewer-prev").click();
        if (e.key === "ArrowRight") viewer.querySelector(".photo-viewer-next").click();
      });
    }
    viewer.dataset.photos = JSON.stringify(photos);
    viewer.dataset.title = property.title;
    viewer.dataset.total = String(photos.length);
    showPhotoViewer(viewer,index);
  }
});
function showPhotoViewer(viewer,index) {
  const photos = JSON.parse(viewer.dataset.photos || "[]");
  if (!photos.length) return;
  const safeIndex = (index + photos.length) % photos.length;
  viewer.dataset.index = String(safeIndex);
  viewer.querySelector("img").src = photos[safeIndex];
  viewer.querySelector("img").alt = viewer.dataset.title;
  viewer.querySelector(".photo-viewer-count").textContent = "Photo " + (safeIndex+1) + " of " + photos.length;
  viewer.classList.add("open");
}
function setTransaction(value,{preserveType=false}={}){
  selectedTransaction = value;
  if(heroType && !preserveType) heroType.value = value === "plot" ? "land" : "all";
  document.querySelectorAll("[data-filter]").forEach(tab => tab.classList.toggle("active", tab.dataset.filter === value));
  if(heroTransaction) heroTransaction.value = value;
  renderProperties();
}
document.querySelectorAll("[data-transaction]").forEach(link => link.addEventListener("click", () => setTransaction(link.dataset.transaction)));
document.querySelectorAll("[data-filter]").forEach(button => button.addEventListener("click", () => setTransaction(button.dataset.filter)));
document.querySelectorAll("[data-quick-filter]").forEach(link => link.addEventListener("click", () => setTransaction(link.dataset.quickFilter)));
document.querySelectorAll("[data-area]").forEach(link => link.addEventListener("click", () => {
  const area = link.dataset.area;
  const detailsField = enquiryForm?.querySelector('[name="message"]');
  if (detailsField) {
    const areaNote = "Preferred neighbourhood: " + area + ". Please share available properties and options in this area.";
    detailsField.value = detailsField.value.trim() ? detailsField.value.trim() + "\n" + areaNote : areaNote;
  }
}));
document.querySelector("#hero-search")?.addEventListener("submit", event => {
  event.preventDefault();
  setTransaction(heroTransaction?.value || "all",{preserveType:true});
  if(searchInput) searchInput.value = "";
  document.querySelector("#properties").scrollIntoView({behavior:"smooth"});
});
searchInput?.addEventListener("input", renderProperties);
heroArea?.addEventListener("input", renderProperties);
heroType?.addEventListener("change", renderProperties);
sortSelect?.addEventListener("change", renderProperties);
document.querySelector("#year").textContent = new Date().getFullYear();
const toggle = document.querySelector(".menu-toggle");
const nav = document.querySelector(".nav");
function closeMobileMenu({returnFocus = false} = {}) {
  if (!toggle || !nav) return;
  nav.classList.remove("open");
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-label", "Open menu");
  const label = toggle.querySelector(".menu-label");
  if (label) label.textContent = "MENU";
  if (returnFocus) toggle.focus();
}
toggle?.addEventListener("click", () => {
  const open = nav?.classList.toggle("open") || false;
  toggle.setAttribute("aria-expanded", String(open));
  toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  const label = toggle.querySelector(".menu-label");
  if (label) label.textContent = open ? "CLOSE" : "MENU";
});
nav?.querySelectorAll("a").forEach(a => a.addEventListener("click", () => closeMobileMenu()));
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && nav?.classList.contains("open")) closeMobileMenu({returnFocus:true});
});
document.addEventListener("click", event => {
  if (!nav?.classList.contains("open")) return;
  if (nav.contains(event.target) || toggle?.contains(event.target)) return;
  closeMobileMenu();
});
renderProperties();
loadLiveProperties();
const enquiryForm = document.querySelector("#prime-enquiry-form");
const enquiryProperty = document.querySelector("#enquiry-property");
const enquiryFeedback = document.querySelector("#enquiry-feedback");
const enquiryStartedAt = Date.now();
const enquiryTypeSelect = enquiryForm?.querySelector('[name="enquiry_type"]');
const cleaningDetails = document.querySelector("#cleaning-details");
function updateCleaningFields() {
  if (!enquiryTypeSelect || !cleaningDetails) return;
  const isCleaning = /cleaning/i.test(enquiryTypeSelect.value);
  cleaningDetails.hidden = !isCleaning;
  cleaningDetails.querySelectorAll("input,select").forEach(field => {
    field.disabled = !isCleaning;
    field.required = isCleaning && ["cleaning_property_type","cleaning_location"].includes(field.name);
  });
}
enquiryTypeSelect?.addEventListener("change", updateCleaningFields);
updateCleaningFields();


function refreshEnquiryPropertyOptions() {
  if (!enquiryProperty) return;
  const selected = enquiryProperty.value;
  enquiryProperty.replaceChildren(new Option("Not linked to a specific listing", ""));
  properties.filter(p => p.id && p.isPublished === true).forEach(p => {
    enquiryProperty.add(new Option(p.title + " — " + p.location, p.id));
  });
  if (selected && [...enquiryProperty.options].some(o => o.value === selected)) enquiryProperty.value = selected;
}
enquiryForm?.addEventListener("submit", async event => {
  event.preventDefault();
  if (!enquiryForm.reportValidity()) return;
  const form = new FormData(enquiryForm);
  if (String(form.get("website") || "").trim() || Date.now() - enquiryStartedAt < 2500) {
    enquiryFeedback.textContent = "Please wait a moment and try again.";
    enquiryFeedback.className = "enquiry-feedback error";
    return;
  }
  const name = String(form.get("customer_name") || "").trim();
  const phone = String(form.get("phone") || "").trim();
  const email = String(form.get("email") || "").trim();
  const type = String(form.get("enquiry_type") || "").trim();
  const messageField = enquiryForm.querySelector('[name="message"]');
  const details = String(messageField?.value || "").trim();
  const pageCopyMarkers = [
    /PRIME Estate & Cleaning Services\s+MENU\s+PROPERTY/i,
    /THE PRIME PROPERTY COLLECTION/i,
    /Featured property/i,
    /View full details/i,
    /Property description/i
  ];
  const pageCopyMatches = pageCopyMarkers.filter(pattern => pattern.test(details)).length;
  if (details.length > 2500 || pageCopyMatches >= 2) {
    enquiryFeedback.textContent = "Please enter only the message you want to send to PRIME. The message appears to contain website page text. Remove that text and try again.";
    enquiryFeedback.className = "enquiry-feedback error";
    messageField?.focus();
    return;
  }
  const propertyId = String(form.get("property_id") || "").trim();
  if (propertyId && !properties.some(p => p.id === propertyId && p.isPublished === true)) {
    enquiryFeedback.textContent = "Please choose a current published property or leave the listing field blank.";
    enquiryFeedback.className = "enquiry-feedback error";
    return;
  }
  const cleaningSummary = /cleaning/i.test(type) ? [
    ["Property type",form.get("cleaning_property_type")],
    ["Approximate size / rooms",form.get("cleaning_size")],
    ["Cleaning location",form.get("cleaning_location")],
    ["Preferred date",form.get("cleaning_date")],
    ["Frequency",form.get("cleaning_frequency")]
  ].filter(([,value]) => String(value || "").trim()).map(([label,value]) => label+": "+String(value).trim()).join("\n") : "";
  const payload = {customer_name:name,phone,email:email||null,property_id:propertyId||null,source:"website",message:"Enquiry type: "+type+(cleaningSummary?"\n"+cleaningSummary:"")+"\n\n"+details};
  const submit = document.querySelector("#enquiry-submit");
  submit.disabled = true;
  enquiryFeedback.textContent = "Sending your enquiry securely…";
  enquiryFeedback.className = "enquiry-feedback";
  try {
    const response = await fetch(PRIME_SUPABASE_URL + "/rest/v1/enquiries", {
      method:"POST",
      headers:{"apikey":PRIME_SUPABASE_KEY,"Authorization":"Bearer "+PRIME_SUPABASE_KEY,"Content-Type":"application/json","Prefer":"return=minimal"},
      body:JSON.stringify(payload)
    });
    if (!response.ok) {
      let detail = "";
      try { detail = (await response.json()).message || ""; } catch {}
      throw new Error(detail || "The enquiry could not be sent. Please try WhatsApp or call PRIME.");
    }
    enquiryForm.reset();
    updateCleaningFields();
    refreshEnquiryPropertyOptions();
    enquiryFeedback.textContent = "Thank you. Your enquiry has been received by PRIME. We will contact you using the details you provided.";
    enquiryFeedback.className = "enquiry-feedback";
  } catch (error) {
    enquiryFeedback.textContent = error.message || "Unable to send your enquiry. Please contact PRIME on WhatsApp.";
    enquiryFeedback.className = "enquiry-feedback error";
  } finally { submit.disabled = false; }
});

// PRIME first-party page-view analytics. No names, phone numbers or full referrer URLs are collected.
(() => {
  function analyticsId(key, persistent) {
    try {
      let value=(persistent?localStorage:sessionStorage).getItem(key);
      if(!value){value=(crypto.randomUUID?crypto.randomUUID():("xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g,c=>{const r=Math.random()*16|0;return(c==="x"?r:(r&3|8)).toString(16);})));
        (persistent?localStorage:sessionStorage).setItem(key,value);
      }
      return value;
    } catch (_) { return crypto.randomUUID?crypto.randomUUID():"visitor-"+Date.now()+"-"+Math.random().toString(16).slice(2); }
  }
  const visitorId=analyticsId("prime_analytics_visitor",true);
  const sessionId=analyticsId("prime_analytics_session",false);
  const pagePath=(window.location.pathname||"/").slice(0,300);
  let referrerHost=null;
  try { if(document.referrer) referrerHost=new URL(document.referrer).hostname.slice(0,180); } catch (_) {}
  fetch(PRIME_SUPABASE_URL+"/rest/v1/rpc/record_prime_website_view",{
    method:"POST",
    headers:{"apikey":PRIME_SUPABASE_KEY,"Authorization":"Bearer "+PRIME_SUPABASE_KEY,"Content-Type":"application/json"},
    body:JSON.stringify({p_visitor_id:visitorId,p_session_id:sessionId,p_page_path:pagePath,p_referrer_host:referrerHost}),
    keepalive:true
  }).catch(()=>{});
})();
