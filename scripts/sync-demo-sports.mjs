// Copies the activity catalogue from src/frontend/sports.js into docs/demo.html,
// so the demo works on its own while sharing the app's list.
// Usage: node scripts/sync-demo-sports.mjs [--check]
import { readFileSync, writeFileSync } from "node:fs";

const start = "<!-- sports.js:start -->";
const end = "<!-- sports.js:end -->";
const demoPath = new URL("../docs/demo.html", import.meta.url);
const sports = readFileSync(new URL("../src/frontend/sports.js", import.meta.url), "utf8").replace(/\r\n/g, "\n").trimEnd();
const demo = readFileSync(demoPath, "utf8");
const from = demo.indexOf(start);
const to = demo.indexOf(end);
if (from < 0 || to < from) throw new Error("Fant ikke markørene for sports.js i docs/demo.html.");

const eol = demo.includes("\r\n") ? "\r\n" : "\n";
const block = `${start}${eol}  <script>${eol}${sports.split("\n").join(eol)}${eol}  </script>${eol}  `;
const updated = demo.slice(0, from) + block + demo.slice(to);

if (updated === demo) {
  console.log("docs/demo.html er oppdatert.");
} else if (process.argv.includes("--check")) {
  console.error("docs/demo.html har en utdatert kopi av sports.js. Kjør: node scripts/sync-demo-sports.mjs");
  process.exit(1);
} else {
  writeFileSync(demoPath, updated);
  console.log("Oppdaterte aktivitetslisten i docs/demo.html.");
}
