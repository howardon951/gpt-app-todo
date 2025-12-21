import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const outDir = path.join(rootDir, "out");
const distDir = path.join(rootDir, "dist");
const htmlPath = path.join(outDir, "index.html");

if (!fs.existsSync(htmlPath)) {
  throw new Error(
    `Missing ${htmlPath}. Run \"next build\" before inlining.`
  );
}

const readAsset = (href) => {
  const assetPath = path.join(outDir, href.replace(/^\//, ""));
  return fs.readFileSync(assetPath, "utf8");
};

let html = fs.readFileSync(htmlPath, "utf8");

html = html.replace(
  /<link[^>]+rel="(?:preload|modulepreload)"[^>]*>/g,
  ""
);

html = html.replace(
  /<link[^>]+rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g,
  (_match, href) => {
    const css = readAsset(href);
    return `<style>${css}</style>`;
  }
);

html = html.replace(
  /<script([^>]*?)\ssrc="([^"]+)"([^>]*)><\/script>/g,
  (_match, before, src, after) => {
    const attrs = `${before}${after}`.trim();
    const js = readAsset(src).replace(/<\/script>/g, "<\\/script>");
    const cleanedAttrs = attrs.replace(/\s*defer(="")?/g, "").trim();
    const attrString = cleanedAttrs ? ` ${cleanedAttrs}` : "";
    return `<script${attrString}>${js}</script>`;
  }
);

fs.mkdirSync(distDir, { recursive: true });
fs.writeFileSync(path.join(distDir, "widget.html"), html);

console.log("Wrote apps/widget/dist/widget.html");
