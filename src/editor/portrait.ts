import { readTokenIcon } from "../ccfolia/portrait";
import { BrowserSaves } from "../session/model";
import { sheetPortrait } from "../ytsheet/portrait";
import type { SheetGenerator } from "../output/generator";

type Source = { raw: Record<string, unknown>; url: string; urlKey: string };

// A new output may reuse a confirmed icon only for this sheet and image.
// The working JSON, never the generated baseline, owns this user edit.
export function existingIcon(generator: SheetGenerator, current?: Source, json?: string) {
  try {
    const prior = current?.urlKey === generator.key ? current : undefined;
    const saved = prior ? undefined : new BrowserSaves(localStorage).read(generator.key)?.current;
    const source = prior ?? saved;
    if (!source) return;
    const image = sheetPortrait(generator.raw, generator.url);
    const previous = sheetPortrait(source.raw, source.url);
    if (!image || previous?.url !== image.url || previous.hidden !== image.hidden) return;
    return readTokenIcon(
      (prior ? json : saved?.working.metadata) ?? "",
      generator.key,
      generator.sheet.name,
    );
  } catch {
    return;
  }
}

const formats = new Map([
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/jpg", "jpg"],
  ["image/webp", "webp"],
  ["image/gif", "gif"],
]);

async function download(url: string, name: string, signal: AbortSignal) {
  const response = await fetch(url, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
    signal,
  });
  if (!response.ok) throw new Error();
  const blob = await response.blob();
  const ext = formats.get(blob.type.split(";")[0].trim().toLowerCase());
  if (!ext || !blob.size) throw new Error();
  if (signal.aborted) return;
  const link = document.createElement("a");
  link.download =
    (name.replace(/[\x00-\x1f\\/:*?"<>|]/g, "_").slice(0, 80) || "PC") + "_立ち絵." + ext;
  link.href = URL.createObjectURL(blob);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

let pending: AbortController | undefined;
export function showPortrait(
  generator: SheetGenerator,
  hasIcon: boolean,
  setIcon: (icon?: string) => void,
) {
  pending?.abort();
  const panel = document.getElementById("portraitPanel")!;
  panel.replaceChildren();
  const photo = sheetPortrait(generator.raw, generator.url);
  panel.hidden = !photo && !hasIcon;
  if (panel.hidden) return;
  const controller = (pending = new AbortController());
  // This template is static. Sheet text is assigned only through DOM properties.
  panel.innerHTML =
    '<div class="portraitRow"><div id="portraitPicture" hidden><img id="portraitPreview" alt="ゆとシートのメイン画像" referrerpolicy="no-referrer"></div>' +
    '<div class="portraitBody"><strong>コマの立ち絵</strong> <span id="portraitState"></span>' +
    '<div id="portraitSheet" hidden><button type="button" id="portraitReveal" hidden>ネタバレ画像を表示</button>' +
    '<span id="portraitActions" hidden><button type="button" id="portraitDownload">立ち絵を保存</button> <a id="portraitOpen" target="_blank" rel="noreferrer noopener">元画像を開く</a></span></div>' +
    '<p id="portraitTip">初回はココフォリアでコマをダブルクリックし、左上の画像欄から立ち絵を登録してください。</p>' +
    '<div id="portraitInfo" role="status"></div></div></div>' +
    '<details id="portraitDetails"><summary>画像を設定したコマから立ち絵を引き継ぐ</summary>' +
    "<label>ココフォリアでこのPCのコマをコピーし、ここに貼り付けてください。画像の参照先だけを取り込みます。" +
    '<textarea id="portraitInput" rows="2" spellcheck="false" placeholder="コマのJSON"></textarea></label>' +
    '<button id="portraitApply" type="button">立ち絵を反映</button> <button id="portraitClear" type="button">立ち絵を外す</button></details>';
  const get = (id: string) => panel.querySelector<HTMLElement>("#portrait" + id)!;
  const note = (text: string) => (get("Info").textContent = text);
  const status = (linked: boolean) => {
    get("State").textContent = linked ? "コマに設定済み" : "コマに未設定";
    get("Clear").hidden = !linked;
    get("Tip").hidden = linked;
  };
  status(hasIcon);
  if (photo) {
    get("Sheet").hidden = false;
    const reveal = () => {
      const img = get("Preview") as HTMLImageElement;
      get("Reveal").hidden = true;
      get("Actions").hidden = false;
      (get("Open") as HTMLAnchorElement).href = photo.url;
      img.onload = () => (get("Picture").hidden = false);
      img.onerror = () => note("画像を表示できません。「元画像を開く」で確認してください。");
      img.src = photo.url;
    };
    if (photo.hidden) {
      get("Reveal").hidden = false;
      get("Reveal").onclick = reveal;
    } else reveal();
    const button = get("Download") as HTMLButtonElement;
    button.onclick = async () => {
      button.disabled = true;
      note("立ち絵を取得中…");
      try {
        await download(photo.url, generator.sheet.name, controller.signal);
        note("画像の保存を開始しました。");
      } catch {
        note(
          "直接保存できません。「元画像を開く」で画像を右クリックまたは長押しして保存してください。",
        );
      } finally {
        button.disabled = false;
      }
    };
  }
  const input = get("Input") as HTMLTextAreaElement;
  const apply = (clear: boolean) => {
    try {
      const icon = clear
        ? undefined
        : readTokenIcon(input.value, generator.key, generator.sheet.name);
      setIcon(icon);
      input.value = "";
      status(!clear);
      note(
        (clear ? "立ち絵を外しました。" : "コマのJSONに立ち絵を反映しました。") +
          "変更を残すには「このブラウザに保存」を押してください。",
      );
    } catch (e) {
      note(e instanceof Error ? e.message : "コマのJSONを確認してください。");
    }
  };
  get("Apply").onclick = () => apply(false);
  get("Clear").onclick = () => apply(true);
}
