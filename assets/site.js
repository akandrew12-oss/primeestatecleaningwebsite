const list = document.querySelector("#property-list");
const search = document.querySelector("#property-search");
const type = document.querySelector("#property-type");
const properties = window.PRIME_PROPERTIES || [];
let selectedTransaction = "";
function renderProperties(){
  const q = (search.value || "").trim().toLowerCase();
  const selectedType = type.value;
  const matches = properties.filter(p =>
    (!selectedTransaction || p.transaction === selectedTransaction) &&
    (!selectedType || p.type === selectedType) &&
    (!q || [p.title,p.location,p.description,p.type,p.transaction].join(" ").toLowerCase().includes(q))
  );
  if (!matches.length) {
    const message = selectedTransaction === "rent"
      ? "There are currently no rental properties listed. Please check again soon or contact PRIME for assistance."
      : selectedTransaction === "sale"
        ? "There are currently no properties listed for sale. Please check again soon or contact PRIME for assistance."
        : "No matching properties found. Contact PRIME and we will be happy to assist.";
    list.innerHTML = '<p class="empty-state">' + message + '</p>';
    return;
  }
  list.innerHTML = matches.map(p => {
    const message = encodeURIComponent("Hello PRIME, I am enquiring about " + p.title + " at " + p.location + ". Please share further details.");
    const listingStatus = p.transaction === "sale" ? "FOR SALE" : p.transaction === "rent" ? "FOR RENT" : p.type.toUpperCase();
    return '<article class="property-card"><span class="property-tag">' + listingStatus + '</span><h3>' + p.title + '</h3><p>' + p.description + '</p><div class="property-meta">' + p.location + '<br>' + p.size + '<br>' + p.price + '</div><a href="https://wa.me/260976925565?text=' + message + '" target="_blank" rel="noopener">Enquire about this property →</a></article>';
  }).join("");
}
document.querySelectorAll('[data-transaction]').forEach(link => {
  link.addEventListener("click", () => {
    selectedTransaction = link.dataset.transaction;
    search.value = "";
    type.value = "";
    renderProperties();
  });
});
search.addEventListener("input", renderProperties);
type.addEventListener("change", renderProperties);
document.querySelector("#year").textContent = new Date().getFullYear();
const toggle = document.querySelector(".menu-toggle");
const nav = document.querySelector(".nav");
toggle.addEventListener("click", () => { const open = nav.classList.toggle("open"); toggle.setAttribute("aria-expanded", String(open)); });
nav.querySelectorAll("a").forEach(a => a.addEventListener("click", () => nav.classList.remove("open")));
renderProperties();