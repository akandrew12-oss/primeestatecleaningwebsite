const list = document.querySelector("#property-list");
const properties = window.PRIME_PROPERTIES || [];
let selectedTransaction = "all";
const searchInput = document.querySelector("#property-search");
const sortSelect = document.querySelector("#property-sort");
const count = document.querySelector("#listing-count");
const heroTransaction = document.querySelector("#search-transaction");
const heroArea = document.querySelector("#search-area");
const heroType = document.querySelector("#search-type");

function renderProperties(){
  const term = (searchInput?.value || "").trim().toLowerCase();
  const areaTerm = (heroArea?.value || "").trim().toLowerCase();
  const typeFilter = heroType?.value || "all";
  let matches = properties.filter(p => {
    const transactionMatch = selectedTransaction === "all" || p.transaction === selectedTransaction || (selectedTransaction === "plot" && /land|plot/i.test(p.type));
    const searchMatch = !term || [p.title,p.type,p.location,p.description,p.size].join(" ").toLowerCase().includes(term);
    const areaMatch = !areaTerm || p.location.toLowerCase().includes(areaTerm);
    const typeMatch = typeFilter === "all" || (typeFilter === "commercial" && /commercial/i.test(p.type)) || (typeFilter === "residential" && /residential|house|home/i.test(p.type)) || (typeFilter === "land" && /land|plot/i.test(p.type));
    return transactionMatch && searchMatch && areaMatch && typeMatch;
  });
  const sort = sortSelect?.value || "newest";
  if(sort === "title") matches.sort((a,b)=>a.title.localeCompare(b.title));
  if(sort === "location") matches.sort((a,b)=>a.location.localeCompare(b.location));
  count.textContent = matches.length + (matches.length === 1 ? " property" : " properties");
  if (!matches.length) {
    const message = selectedTransaction === "rent" && !term && !areaTerm
      ? "There are no confirmed rental listings at the moment. Contact PRIME and we can help with your search."
      : "No confirmed listings match those filters. Try another search or contact PRIME for assistance.";
    list.innerHTML = '<div class="listing-empty"><strong>No listings found</strong><br>' + message + '</div>';
    return;
  }
  list.innerHTML = matches.map(p => {
    const message = encodeURIComponent("Hello PRIME, I am enquiring about " + p.title + " at " + p.location + ". Please share further details and viewing arrangements.");
    const listingStatus = p.transaction === "sale" ? "FOR SALE" : p.transaction === "rent" ? "TO RENT" : p.type.toUpperCase();
    const sizeLabel = p.size || "Contact for details";
    return '<article class="property-result">' +
      '<div class="property-visual"><div class="property-visual-inner"><strong>PRIME PROPERTY</strong><span>Actual property photographs available on request</span></div></div>' +
      '<div class="property-result-content"><div class="property-result-top"><span class="property-tag">' + listingStatus + '</span><span class="property-status">' + (p.status || "Enquire for availability") + '</span></div>' +
      '<h3>' + p.title + '</h3><p class="property-location">⌖ ' + p.location + '</p><p class="property-price">' + p.price + '</p>' +
      '<div class="property-facts"><div class="property-fact"><strong>' + sizeLabel + '</strong>Land / property size</div><div class="property-fact"><strong>' + p.type + '</strong>Property type</div></div>' +
      '<p class="property-description">' + p.description + '</p><div class="property-result-bottom"><small>Contact PRIME for full details and viewing arrangements.</small><a href="https://wa.me/260976925565?text=' + message + '" target="_blank" rel="noopener">WhatsApp enquiry →</a></div></div></article>';
  }).join("");
}
function setTransaction(value){
  selectedTransaction = value;
  document.querySelectorAll("[data-filter]").forEach(tab => tab.classList.toggle("active", tab.dataset.filter === value));
  if(heroTransaction) heroTransaction.value = value;
  renderProperties();
}
document.querySelectorAll("[data-transaction]").forEach(link => link.addEventListener("click", () => setTransaction(link.dataset.transaction)));
document.querySelectorAll("[data-filter]").forEach(button => button.addEventListener("click", () => setTransaction(button.dataset.filter)));
document.querySelectorAll("[data-quick-filter]").forEach(link => link.addEventListener("click", () => setTransaction(link.dataset.quickFilter)));
document.querySelectorAll("[data-area]").forEach(link => link.addEventListener("click", () => {
  if(heroArea) heroArea.value = link.dataset.area;
  if(searchInput) searchInput.value = link.dataset.area;
  renderProperties();
}));
document.querySelector("#hero-search")?.addEventListener("submit", event => {
  event.preventDefault();
  setTransaction(heroTransaction?.value || "all");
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
toggle?.addEventListener("click", () => { const open = nav.classList.toggle("open"); toggle.setAttribute("aria-expanded", String(open)); });
nav?.querySelectorAll("a").forEach(a => a.addEventListener("click", () => { nav.classList.remove("open"); toggle?.setAttribute("aria-expanded", "false"); }));
renderProperties();