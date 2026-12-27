const list = document.querySelector("#property-list");
const properties = window.PRIME_PROPERTIES || [];
let selectedTransaction = "";
function renderProperties(){
  const matches = properties.filter(p => !selectedTransaction || p.transaction === selectedTransaction);
  if (!matches.length) {
    const message = selectedTransaction === "rent"
      ? "No rental properties are listed right now. Contact PRIME and we can help with your search."
      : "No matching properties at the moment. Please contact PRIME for assistance.";
    list.innerHTML = '<p class="empty-state">' + message + '</p>';
    return;
  }
  list.innerHTML = matches.map(p => {
    const message = encodeURIComponent("Hello PRIME, I am enquiring about " + p.title + " at " + p.location + ". Please share further details.");
    const listingStatus = p.transaction === "sale" ? "FOR SALE" : p.transaction === "rent" ? "FOR RENT" : p.type.toUpperCase();
    return '<article class="property-card"><span class="property-tag">' + listingStatus + '</span><h3>' + p.title + '</h3><p>' + p.description + '</p><div class="property-meta">' + p.location + '<br>' + p.size + '<br>' + p.price + '</div><a href="https://wa.me/260976925565?text=' + message + '" target="_blank" rel="noopener">Enquire on WhatsApp →</a></article>';
  }).join("");
}
document.querySelectorAll('[data-transaction]').forEach(link => {
  link.addEventListener("click", () => {
    selectedTransaction = link.dataset.transaction;
    renderProperties();
  });
});
document.querySelector("#year").textContent = new Date().getFullYear();
const toggle = document.querySelector(".menu-toggle");
const nav = document.querySelector(".nav");
toggle.addEventListener("click", () => { const open = nav.classList.toggle("open"); toggle.setAttribute("aria-expanded", String(open)); });
nav.querySelectorAll("a").forEach(a => a.addEventListener("click", () => { nav.classList.remove("open"); toggle.setAttribute("aria-expanded", "false"); }));
renderProperties();