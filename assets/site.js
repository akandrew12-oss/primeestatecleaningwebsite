const list = document.querySelector("#property-list");
const properties = window.PRIME_PROPERTIES || [];
let selectedTransaction = "all";
const searchInput = document.querySelector("#property-search");
const sortSelect = document.querySelector("#property-sort");
const count = document.querySelector("#listing-count");

function renderProperties(){
  const term = (searchInput?.value || "").trim().toLowerCase();
  let matches = properties.filter(p => {
    const transactionMatch = selectedTransaction === "all" || p.transaction === selectedTransaction;
    const searchMatch = !term || [p.title,p.type,p.location,p.description,p.size].join(" ").toLowerCase().includes(term);
    return transactionMatch && searchMatch;
  });
  const sort = sortSelect?.value || "newest";
  if(sort === "title") matches.sort((a,b)=>a.title.localeCompare(b.title));
  if(sort === "location") matches.sort((a,b)=>a.location.localeCompare(b.location));
  count.textContent = matches.length + (matches.length === 1 ? " property" : " properties");
  if (!matches.length) {
    const message = selectedTransaction === "rent" && !term
      ? "No rental properties are listed at the moment. Contact PRIME and we can help with your search."
      : "No properties match your search. Try another keyword or contact PRIME for assistance.";
    list.innerHTML = '<div class="listing-empty"><strong>No listings found</strong><br>' + message + '</div>';
    return;
  }
  list.innerHTML = matches.map(p => {
    const message = encodeURIComponent("Hello PRIME, I am enquiring about " + p.title + " at " + p.location + ". Please share further details.");
    const listingStatus = p.transaction === "sale" ? "FOR SALE" : p.transaction === "rent" ? "TO RENT" : p.type.toUpperCase();
    const sizeLabel = p.size || "Contact for details";
    return '<article class="property-result">' +
      '<div class="property-visual"><div class="property-visual-inner"><strong>PRIME PROPERTY</strong><span>Property photographs available on request</span></div></div>' +
      '<div class="property-result-content"><div class="property-result-top"><span class="property-tag">' + listingStatus + '</span><span class="property-status">' + (p.status || "AVAILABLE") + '</span></div>' +
      '<h3>' + p.title + '</h3><p class="property-location">⌖ ' + p.location + '</p><p class="property-price">' + p.price + '</p>' +
      '<div class="property-facts"><div class="property-fact"><strong>' + sizeLabel + '</strong>Land / property size</div><div class="property-fact"><strong>' + p.type + '</strong>Property type</div></div>' +
      '<p class="property-description">' + p.description + '</p><div class="property-result-bottom"><small>Enquire for full details and viewing arrangements</small><a href="https://wa.me/260976925565?text=' + message + '" target="_blank" rel="noopener">Enquire on WhatsApp →</a></div></div></article>';
  }).join("");
}
document.querySelectorAll("[data-transaction]").forEach(link => {
  link.addEventListener("click", () => {
    selectedTransaction = link.dataset.transaction;
    document.querySelectorAll("[data-filter]").forEach(tab => tab.classList.toggle("active", tab.dataset.filter === selectedTransaction));
    renderProperties();
  });
});
document.querySelectorAll("[data-filter]").forEach(button => {
  button.addEventListener("click", () => {
    selectedTransaction = button.dataset.filter;
    document.querySelectorAll("[data-filter]").forEach(tab => tab.classList.toggle("active", tab === button));
    renderProperties();
  });
});
searchInput?.addEventListener("input", renderProperties);
sortSelect?.addEventListener("change", renderProperties);
document.querySelector("#year").textContent = new Date().getFullYear();
const toggle = document.querySelector(".menu-toggle");
const nav = document.querySelector(".nav");
toggle.addEventListener("click", () => { const open = nav.classList.toggle("open"); toggle.setAttribute("aria-expanded", String(open)); });
nav.querySelectorAll("a").forEach(a => a.addEventListener("click", () => { nav.classList.remove("open"); toggle.setAttribute("aria-expanded", "false"); }));
renderProperties();