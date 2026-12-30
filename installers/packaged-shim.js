// KATINET packaged-app shim (Windows EXE / Raspberry Pi / Android APK).
// The gateways' CORS allowlist covers the portal + GitHub Pages origins, not
// 127.0.0.1 or the Android WebView origin, so packaged builds serve the app
// same-origin and proxy gateway calls through the local wrapper:
//   https://gateway.8ie8ieengine.xyz/status  ->  /gw/gateway1/status
//   https://gateway2.8ie8ieengine.xyz/...    ->  /gw/gateway2/...
//   https://gateway3.8ie8ieengine.xyz/...    ->  /gw/gateway3/...
// The wrapper only forwards bytes to the three fixed gateway hosts; the
// in-page 3-gateway cross-check + pinned witness verification still run
// unchanged on the responses. On any other origin this shim is a no-op.
(function () {
  var host = location.hostname;
  if (host !== "127.0.0.1" && host !== "localhost" && host !== "katinet.local") return;
  var MAP = {
    "https://gateway.8ie8ieengine.xyz": "/gw/gateway1",
    "https://gateway2.8ie8ieengine.xyz": "/gw/gateway2",
    "https://gateway3.8ie8ieengine.xyz": "/gw/gateway3"
  };
  var origFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    try {
      var url = typeof input === "string" ? input : (input && input.url) || "";
      for (var base in MAP) {
        if (url.indexOf(base) === 0) {
          var rewritten = MAP[base] + url.slice(base.length);
          if (typeof input === "string") return origFetch(rewritten, init);
          return origFetch(new Request(rewritten, input), init);
        }
      }
    } catch (e) { /* fall through to the original request */ }
    return origFetch(input, init);
  };
  window.__KATINET_PACKAGED__ = true;
})();
