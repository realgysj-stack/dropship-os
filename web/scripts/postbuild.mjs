/**
 * GitHub Pages has no SPA rewrite. Copying index.html to 404.html lets a deep link
 * such as /elberto-shops/products/aurora-anc-headphones boot the app, which then
 * renders the right route client-side.
 */
import { copyFile, access } from "node:fs/promises";
import { join } from "node:path";

const dist = join(process.cwd(), "dist");
const index = join(dist, "index.html");
const notFound = join(dist, "404.html");

try {
  await access(index);
  await copyFile(index, notFound);
  console.log("postbuild: wrote dist/404.html for client-side routes");
} catch (error) {
  console.error("postbuild: could not copy dist/index.html to dist/404.html", error);
  process.exitCode = 1;
}
