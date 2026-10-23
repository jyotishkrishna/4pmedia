(function () {
  var configured = (document.body && document.body.getAttribute("data-api-base")) || "";
  var protocol = window.location.protocol;
  var hostname = window.location.hostname;
  var port = window.location.port;
  var isLocalHost = hostname === "localhost" || hostname === "127.0.0.1"
    || hostname === "::1" || hostname === "[::1]";
  var fallback = protocol === "file:" || (isLocalHost && port && port !== "4000")
    ? "http://localhost:4000/api/v1"
    : "/api/v1";
  window.FOURP_API_BASE = (configured || fallback).replace(/\/$/, "");

  // Web fonts are requested with media="print" so they never block first paint;
  // switching them to "all" as soon as JS runs lets the swap happen in the
  // background. <noscript> in the HTML covers JS-disabled visitors.
  var enableAsyncFonts = function () {
    document.querySelectorAll("link[data-async-font]").forEach(function (link) {
      link.media = "all";
    });
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", enableAsyncFonts);
  } else {
    enableAsyncFonts();
  }
})();
