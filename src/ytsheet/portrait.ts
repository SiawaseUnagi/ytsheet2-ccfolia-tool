import { assertSheetIdentity } from "../session/model";

type Portrait = { url: string; hidden: boolean };
const installed = new Set([
  "https://yutorize.work/ytsheet/ar2e/",
  "https://www.yutorize.work/ytsheet/ar2e/",
  "https://ar2ekapibarara.sakura.ne.jp/ytsheet2/ar2e/",
]);
const marked = (value: unknown) => !!value && value !== "0";
function timestamp(value: unknown) {
  const text = typeof value === "string" || typeof value === "number" ? String(value) : "";
  return /^\d{1,16}$/.test(text) ? text : "";
}

// Only use a same-sheet image endpoint as a registration/cache hint. Never
// assign a URL from an imported JSON or saved session directly to an image.
function imageHint(value: unknown, sheet: URL, no: number): URL | undefined {
  if (typeof value !== "string" || !value) return;
  try {
    const u = new URL(value, sheet);
    if (
      u.origin === sheet.origin &&
      u.pathname === sheet.pathname &&
      !u.username &&
      !u.password &&
      u.searchParams.getAll("id").length === 1 &&
      u.searchParams.get("id") === sheet.searchParams.get("id") &&
      u.searchParams.get("mode") === "image" &&
      u.searchParams.getAll("mode").length === 1 &&
      u.searchParams.getAll("imageNo").length <= 1 &&
      (u.searchParams.get("imageNo") ?? "1") === String(no)
    )
      return u;
  } catch {
    return;
  }
}

export function sheetPortrait(
  raw: Record<string, unknown>,
  sheetUrl: string,
): Portrait | undefined {
  let sheet: URL;
  try {
    sheet = new URL(assertSheetIdentity(raw, sheetUrl));
    if (new URL(sheetUrl).searchParams.getAll("id").length !== 1 || sheet.port) return;
    sheet.protocol = "https:";
    if (
      !installed.has(sheet.origin + sheet.pathname) ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(sheet.searchParams.get("id") ?? "")
    )
      return;
  } catch {
    return;
  }

  // ytsheet2's imageSuffix(1) is empty. Later slots are image2, image3, … .
  // Follow the sheet's primary selection, then the first populated slot.
  const max = Number(timestamp(raw.imageMaxCount)) || 3;
  const main = Number(timestamp(raw.mainImage)) || 1;
  const slots = Object.keys(raw).flatMap((key) => {
    const match = /^image(?:URL)?([2-9]|[1-9]\d+)?$/.exec(key);
    return match ? [Number(match[1] ?? 1)] : [];
  });
  for (const no of new Set([main, ...slots.sort((a, b) => a - b)])) {
    if (!Number.isSafeInteger(no) || no < 1 || no > max) continue;
    const suffix = no === 1 ? "" : String(no);
    const file = raw["image" + suffix];
    const hint = imageHint(raw["imageURL" + suffix], sheet, no);
    if (!hint && !(typeof file === "string" && /^(?:png|jpe?g|gif|webp)$/i.test(file))) continue;
    if (marked(raw["imageHide" + suffix])) return;
    const cache =
      timestamp(raw["imageUpdate" + suffix]) || timestamp(hint?.searchParams.get("cache"));
    sheet.searchParams.set("mode", "image");
    sheet.searchParams.set("imageNo", String(no));
    sheet.searchParams.set("cache", cache);
    return { url: sheet.href, hidden: marked(raw["imageSpoiler" + suffix]) };
  }
}
