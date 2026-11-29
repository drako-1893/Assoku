(() => {
  const storageKey = "archivo-nocturno:theme";
  const root = document.documentElement;

  try {
    if (localStorage.getItem(storageKey) === "light") root.dataset.theme = "light";
  } catch {
    // Keep the default when the browser blocks storage.
  }

  document.addEventListener("DOMContentLoaded", () => {
    const toggle = document.querySelector(".theme-toggle");
    if (!toggle) return;

    function updateToggle() {
      const light = root.dataset.theme === "light";
      toggle.setAttribute("aria-pressed", String(light));
      toggle.title = light ? "Activar modo oscuro" : "Activar modo claro";
    }

    updateToggle();
    const motion = matchMedia("(prefers-reduced-motion: no-preference)");
    let theme = root.dataset.theme === "light" ? "light" : "dark";
    let activeTransition;

    toggle.addEventListener("click", () => {
      theme = theme === "light" ? "dark" : "light";
      try {
        localStorage.setItem(storageKey, theme);
      } catch {
        // The toggle still works on the current page.
      }

      function applyTheme() {
        root.dataset.theme = theme;
        updateToggle();
      }

      activeTransition?.skipTransition();
      activeTransition = undefined;
      root.classList.remove("theme-changing");

      if (!motion.matches || !document.startViewTransition) {
        applyTheme();
        return;
      }

      const transition = document.startViewTransition(() => {
        if (activeTransition !== transition) return;
        root.classList.add("theme-changing");
        applyTheme();
      });
      activeTransition = transition;
      transition.ready.catch(() => {});
      function finish() {
        if (activeTransition !== transition) return;
        activeTransition = undefined;
        root.classList.remove("theme-changing");
      }
      transition.finished.then(finish, finish);
    });
  }, { once: true });
})();
