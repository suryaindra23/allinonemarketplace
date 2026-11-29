(() => {
  let saved;
  try { saved = localStorage.getItem("marketplace-theme"); } catch {}
  document.documentElement.dataset.theme = saved === "dark" ? "dark" : "light";
  function sync() {
    const dark = document.documentElement.dataset.theme === "dark";
    document.querySelectorAll("[data-theme-toggle]").forEach((button) => {
      button.textContent = dark ? "Mode terang" : "Mode gelap";
      button.setAttribute("aria-pressed", String(dark));
    });
  }
  document.addEventListener("DOMContentLoaded", () => {
    sync();
    document.querySelectorAll("[data-theme-toggle]").forEach((button) => button.addEventListener("click", () => {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem("marketplace-theme", next); } catch {}
      sync();
    }));
  });
})();
