// Light and dark themes. Loaded in <head> so the theme is set before the page
// paints. With no saved choice the site follows the device setting.
(function () {
  var key = "shelf-and-stir-theme";
  var root = document.documentElement;
  var system = window.matchMedia("(prefers-color-scheme: dark)");

  function saved() {
    try {
      var value = localStorage.getItem(key);
      return value === "dark" || value === "light" ? value : null;
    } catch (error) {
      return null;
    }
  }

  function current() {
    return saved() || (system.matches ? "dark" : "light");
  }

  function apply() {
    var theme = current();
    root.dataset.theme = theme;
    var button = document.querySelector(".theme-toggle");
    if (button) {
      var next = theme === "dark" ? "light" : "dark";
      button.textContent = theme === "dark" ? "Light" : "Dark";
      button.setAttribute("aria-label", "Switch to " + next + " theme");
    }
  }

  apply();
  system.addEventListener("change", apply);

  document.addEventListener("DOMContentLoaded", function () {
    var nav = document.querySelector(".site-header nav");
    if (!nav) return;
    var button = document.createElement("button");
    button.type = "button";
    button.className = "theme-toggle";
    button.addEventListener("click", function () {
      try {
        localStorage.setItem(key, current() === "dark" ? "light" : "dark");
      } catch (error) {
        // Without storage the theme simply follows the device setting.
      }
      apply();
    });
    nav.append(button);
    apply();
  });
})();
