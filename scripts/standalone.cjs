// Offline packaging is intentionally separate from the public build.
// node scripts/standalone.cjs ~/private/AR2E.html skill.json equipment.json item.json geis.json
const fs = require("node:fs"),
  path = require("node:path");
const [target, ...files] = process.argv.slice(2);
if (!target || !files.length || !target.toLowerCase().endsWith(".html"))
  throw Error("出力先のHTMLと辞書JSONを指定してください。");
const dist = path.resolve(__dirname, "../dist");
const relative = path.relative(path.resolve(__dirname, ".."), path.resolve(target));
if (!relative.startsWith(".." + path.sep) && !path.isAbsolute(relative))
  throw Error("個人用HTMLはリポジトリ外へ保存してください。");
const data = {};
for (const file of files) {
  const doc = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  let matched = false;
  for (const k of ["skills", "items", "equipment", "geises"])
    if (Array.isArray(doc[k])) {
      if (data[k]) throw Error("種類の重複 " + k);
      data[k] = doc[k];
      matched = true;
    }
  if (!matched) throw Error("辞書JSONを指定してください。");
}
const json = JSON.stringify(data).replace(
  /[<>&\u2028\u2029]/g,
  (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
);
let page = fs.readFileSync(path.join(dist, "index.html"), "utf8");
const script =
  /<script type="module"[^>]* src="[^"]*\/assets\/([a-z0-9_.-]+\.js)"><\/script>/i.exec(page);
if (!script) throw new Error("先に npm run build を実行してください。");
const js = fs
  .readFileSync(path.join(dist, "assets", script[1]), "utf8")
  .replace(/<\/script/gi, "<\\/script");
page = page
  .replace(script[0], "")
  .replace(
    "</body>",
    () =>
      '<script id="ar2e-private-data" type="application/json">' +
      json +
      '</script>\n<script type="module">' +
      js +
      "</script>\n</body>",
  );
fs.writeFileSync(target, page, "utf8");
console.log(
  "個人用HTMLを作成しました。辞書 " + Object.values(data).reduce((n, a) => n + a.length, 0) + "件",
);
