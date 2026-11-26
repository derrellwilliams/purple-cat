import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import preact from "@preact/preset-vite";

/// The app never talks to a network: everything it needs is in the bundle. The policy says so,
/// on top of the APK having no INTERNET permission. Build only: the dev server needs inline scripts.
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

function policy(): Plugin {
  return {
    name: "csp",
    enforce: "post",
    transformIndexHtml(html, context) {
      if (context.server) return html;
      return html.replace("<title>", `<meta http-equiv="Content-Security-Policy" content="${CSP}" />\n    <title>`);
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [preact(), policy()],
  build: {
    outDir: "dist-android",
    // The Fire HD 8's WebView is Chrome 138.
    target: "chrome120",
    modulePreload: false,
    cssCodeSplit: false,
  },
  // Check files on a timer: file-system events don't reach a sandboxed Claude session.
  server: { watch: { usePolling: true, interval: 300 } },
  test: { include: ["src/**/*.test.ts"] },
});
