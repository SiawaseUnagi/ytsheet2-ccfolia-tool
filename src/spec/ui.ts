import type { SheetGenerator } from "../output/generator";
import type { CalculationState } from "../calculation/sessionState";
import { BrowserSaves } from "../session/model";
import { singleLineText } from "../utils/normalizeText";
import { buildSpec } from "./buildSpec";
import { specStyle } from "./style";
import {
  enabled,
  formatKeys,
  profileFields,
  sectionOrder,
  type SpecInput,
  type SpecPrefs,
  type Specification,
} from "./types";

const get = (id: string) => document.getElementById(id)!;
const area = (id: string) => get(id) as HTMLTextAreaElement;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", className = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}
function button(title: string, action: () => void, label = title) {
  const node = el("button", title, "specSmall");
  node.type = "button";
  node.setAttribute("aria-label", label);
  node.onclick = action;
  return node;
}
function panel(key: string, title: string) {
  const box = el("details");
  box.dataset.group = key;
  box.append(el("summary", title));
  return box;
}
const formatStore = "ytsheet2-ccfolia:spec-format:1";
function formatOnly(input: SpecPrefs) {
  return Object.fromEntries(
    formatKeys.filter((k) => typeof input[k] === "string").map((k) => [k, input[k]]),
  );
}
function initialPrefs(key: string): SpecPrefs {
  try {
    const existing = new BrowserSaves(localStorage).read(key)?.current.spec;
    if (existing) return existing;
    return formatOnly(JSON.parse(localStorage.getItem(formatStore) ?? "{}"));
  } catch {
    return {};
  }
}

let generator: SheetGenerator | undefined,
  prefs: SpecPrefs = {},
  input: SpecInput | undefined;
const notice = (message: string) => (get("specInfo").textContent = message);
function set(key: string, value: string | undefined, redraw = true) {
  if (value === undefined) delete prefs[key];
  else prefs[key] = value;
  document.dispatchEvent(new Event("ytsheet:spec-changed"));
  render(redraw);
}
function check(key: string, label: string, selected: boolean) {
  const wrap = el("label", "", "specCheck"),
    box = el("input");
  box.type = "checkbox";
  box.dataset.pref = key;
  box.checked = selected;
  box.onchange = () => set(key, box.checked ? "1" : "0");
  wrap.append(box, el("span", label));
  return wrap;
}
function field(key: string, title: string, placeholder = "", rows = 1) {
  const label = el("label", title);
  const node = rows === 1 ? el("input") : el("textarea");
  if (node instanceof HTMLTextAreaElement) node.rows = rows;
  else node.type = "text";
  node.value = prefs[key] ?? "";
  node.placeholder = placeholder;
  node.dataset.pref = key;
  node.maxLength = rows === 1 ? 300 : 6000;
  node.oninput = () => set(key, node.value || undefined, false);
  label.append(node);
  return label;
}
function select(key: string, name: string, options: Record<string, string>) {
  const label = el("label", name),
    list = el("select");
  list.dataset.pref = key;
  for (const [value, title] of Object.entries(options)) {
    const option = el("option", title);
    option.value = value;
    option.selected = prefs[key] === value;
    list.append(option);
  }
  list.onchange = () => set(key, list.value);
  label.append(list);
  return label;
}
function profile() {
  const box = panel("profile", "プロフィール・備考");
  box.append(
    field(
      "guild",
      "所属ギルド",
      singleLineText(generator?.raw.guildName) || "キャラシの所属ギルド",
    ),
  );
  for (const [key, name] of Object.entries(profileFields))
    box.append(field(key, name, "空欄のときは省略", key === "notes" || key === "rp" ? 3 : 1));
  return box;
}
function formats() {
  const box = panel("format", "表記・数値の設定");
  box.append(
    select("numbers", "式と期待値", {
      fixed: "5+2D≒12",
      dice: "2D+5≒12",
      brackets: "5+2D（12）",
      mean: "期待値だけ",
      formula: "計算式だけ",
    }),
    select("sl", "切り札・カバー・支援の表記", {
      number: "《スキル》3",
      explicit: "《スキル》SL3",
      name: "《スキル》",
      uses: "使用回数（制限のないものはSL）",
    }),
  );
  const flags: [string, string, boolean][] = [
    ["slOne", "SL1も表示", true],
    ["breaks", "切り札を1行ずつ表示", false],
    ["mp", "MP", true],
    ["fate", "フェイト", true],
    ["limit", "フェイト使用上限", true],
    ["classes", "CL・クラス", false],
    ["hpPlus", "共有するHPだけ＋10", false],
    ["sq", "移動力にSqも併記", false],
    ["ranges", "対象・射程", true],
    ["self", "自身限定の表記", true],
    ["brief", "その他支援の短い説明", true],
    ["empty", "空欄の見出しも表示", false],
  ];
  for (const [key, title, defaultValue] of flags)
    box.append(check(key, title, enabled(prefs, key, defaultValue)));
  const save = button("この書式を新しいPCにも使う", () => {
    try {
      localStorage.setItem(formatStore, JSON.stringify(formatOnly(prefs)));
      notice("表記・数値の設定をこのブラウザに保存しました。");
    } catch {
      notice("書式を保存できませんでした。ブラウザの保存設定を確認してください。");
    }
  });
  box.append(save, el("p", "書式だけを共通にします。PCごとの文章や掲載項目は引き継ぎません。"));
  return box;
}
function bonuses(result: Specification) {
  const box = panel("bonuses", "補正と「※〇〇込み」");
  box.append(
    el(
      "p",
      "「式に加える補正」で選んだものが対象です。ここでの変更は共有文だけに反映します。切替式は現在のフラグを参照します。",
    ),
  );
  let count = 0;
  for (const s of result.sections)
    for (const r of s.rows) {
      if (!r.bonuses.length) continue;
      count++;
      const item = el("div", "", "specItem");
      item.append(el("strong", r.label));
      for (const b of r.bonuses) {
        const line = el("div", "", "specRow");
        line.append(
          el("span", b.source + (b.flag ? "（切替）" : "")),
          check("use:" + b.key, "計算に含める", b.on),
          check("mention:" + b.key, "補足に掲載", b.note),
        );
        if (prefs["use:" + b.key] !== undefined)
          line.append(button("連動に戻す", () => set("use:" + b.key, undefined)));
        item.append(line);
      }
      const current = el("div", r.text, "specLine");
      current.dataset.entry = r.id;
      item.append(current);
      box.append(item);
    }
  if (!count)
    box.append(
      el(
        "p",
        "掲載できる補正がまだありません。コマ・チャパレの「式に加える補正」から選択できます。",
      ),
    );
  return box;
}
function controls(result: Specification) {
  const host = get("specOptions");
  const expanded = new Set(
    Array.from(host.querySelectorAll<HTMLDetailsElement>("details[open]"), (d) => d.dataset.group),
  );
  const active = document.activeElement as HTMLElement | null;
  const focus = active?.dataset.pref;
  const groups = panel("sections", "掲載する項目"),
    list = el("div", "", "specList");
  const customize = panel("details", "掲載スキル・見出し・並び順");
  customize.append(
    el("p", "見出しを開いて掲載内容を調整できます。追記した文章は数値を更新しても残ります。"),
  );
  const order = sectionOrder(prefs);
  function move(i: number, amount: number) {
    const next = [...order];
    next.splice(i + amount, 0, ...next.splice(i, 1));
    set("order", next.join(","));
  }
  for (const [i, s] of result.sections.entries()) {
    const key = "section:" + s.id;
    list.append(check(key, s.title, s.selected));
    const box = panel("sec:" + s.id, s.title);
    const buttons = el("div", "", "specRow");
    const up = button("↑", () => move(i, -1), s.title + "を上へ"),
      down = button("↓", () => move(i, 1), s.title + "を下へ");
    up.disabled = i === 0;
    down.disabled = i === order.length - 1;
    buttons.append(up, down);
    if (s.id.startsWith("custom-"))
      buttons.append(
        button("削除", () => {
          if (
            prefs["extra:" + s.id] &&
            !window.confirm("この自由記述の見出しと文章を削除しますか？")
          )
            return;
          for (const prefix of ["title:", "extra:", "section:"]) delete prefs[prefix + s.id];
          set("order", order.filter((k) => k !== s.id).join(","));
        }),
      );
    const group = el("div", "", "specGroup");
    group.append(check(key, "掲載する", s.selected), buttons);
    box.append(group, field("title:" + s.id, "見出し", s.label));
    for (const r of s.rows) {
      const item = el("div", "", "specItem");
      item.append(check("row:" + r.id, r.label, r.selected));
      const current = el("div", r.text, "specLine");
      current.dataset.entry = r.id;
      current.hidden = !r.text;
      item.append(current);
      const more = panel("item:" + r.id, prefs["edit:" + r.id] ? "固定文を使用中" : "補足・固定文");
      more.append(
        field("note:" + r.id, "※ 補足", "数値のあとに追記"),
        field("edit:" + r.id, "固定文で置き換える", "空欄なら自動で更新", 2),
      );
      item.append(more);
      box.append(item);
    }
    box.append(field("extra:" + s.id, "自由記述", "この欄の末尾に追加", 3));
    customize.append(box);
  }
  groups.append(list, el("p", "値のない項目は自動で省略します。"));
  customize.append(
    button("＋ 自由記述の項目を追加", () => {
      const id = "custom-" + Date.now();
      order.splice(Math.max(0, order.indexOf("url")), 0, id);
      set("order", order.join(","));
      const created = host.querySelector<HTMLDetailsElement>('[data-group="sec:' + id + '"]');
      if (created) {
        created.open = true;
        created.querySelector<HTMLInputElement>('input[type="text"]')?.focus();
      }
    }),
  );
  const save = button("このPCの編集を保存", () => {
    const message = get("sessionNotice");
    const previous = message.firstChild;
    get("saveSession").click();
    if (message.firstChild !== previous) notice(message.textContent ?? "");
  });
  const saveMessage = el(
    "p",
    "チャパレと一緒に、このブラウザに保存します。別の端末には保存ファイルで移せます。",
  );
  host.replaceChildren(profile(), groups, customize, bonuses(result), formats(), save, saveMessage);
  for (const box of host.querySelectorAll<HTMLDetailsElement>("details"))
    box.open = expanded.has(box.dataset.group);
  if (focus)
    Array.from(host.querySelectorAll<HTMLElement>("[data-pref]"))
      .find((el) => el.dataset.pref === focus && el.offsetParent)
      ?.focus({ preventScroll: true });
}

function render(redraw = true) {
  if (!input || !get("specPanel")) return;
  const preview = area("specPreview");
  notice("");
  try {
    const spec = buildSpec(input, prefs);
    if (preview.value !== spec.text) preview.value = spec.text;
    get("specCount").textContent = spec.text.length + "文字";
    get("specWarnings").textContent = spec.warnings.length
      ? "式や値を確認してください　" +
        spec.warnings.join("、") +
        "。元の式と対応しない行は「要確認」と表示します。"
      : "";
    if (!get("specPanel").hidden) {
      if (redraw) controls(spec);
      else {
        // Retain the caret and active IME composition while the user writes.
        const host = get("specOptions");
        const rows = new Map(spec.sections.flatMap((s) => s.rows).map((r) => [r.id, r.text]));
        for (const line of host.querySelectorAll<HTMLElement>("[data-entry]")) {
          const text = rows.get(line.dataset.entry!) ?? "";
          line.textContent = text;
          line.hidden = !text;
        }
        for (const box of host.querySelectorAll<HTMLDetailsElement>("[data-group]")) {
          const group = box.dataset.group!;
          if (group.startsWith("sec:")) {
            const title = spec.sections.find((s) => s.id === group.slice(4))?.title;
            if (title) box.querySelector("summary")!.textContent = title;
          }
          if (group.startsWith("item:"))
            box.querySelector("summary")!.textContent = prefs["edit:" + group.slice(5)]?.trim()
              ? "固定文を使用中"
              : "補足・固定文";
        }
        host
          .querySelectorAll(".specList label span")
          .forEach((node, i) => (node.textContent = spec.sections[i]?.title ?? ""));
      }
    }
  } catch {
    preview.value = "";
    get("specCount").textContent = "";
    get("specWarnings").textContent =
      "スペックを生成できませんでした。式や設定を確認してください。コマ・チャパレはそのまま使えます。";
  }
}
export const specEditor = {
  open(next: SheetGenerator, saved?: SpecPrefs) {
    const previous = generator?.key === next.key ? prefs : undefined;
    generator = next;
    prefs = { ...(saved ?? previous ?? initialPrefs(next.key)) };
    input = undefined;
    get("specIntro").hidden = true;
    get("specWorkspace").hidden = false;
    get("specName").textContent = next.sheet.name;
    get("specOptions").replaceChildren();
  },
  update(state: CalculationState, edited: ReadonlySet<string>) {
    if (!generator) return;
    input = {
      generator,
      state,
      edited,
      statusEdit: area("statusEdit").value,
      paramsEdit: area("paramsEdit").value,
      palette: area("palette").value,
    };
    render();
  },
  snapshot(): SpecPrefs | undefined {
    return generator && Object.keys(prefs).length ? { ...prefs } : undefined;
  },
};

async function copy(code: boolean) {
  const preview = area("specPreview"),
    text = preview.value;
  if (!text) {
    notice("共有する項目を選択してください。");
    return;
  }
  const block = "```";
  try {
    await navigator.clipboard.writeText(
      code ? block + "\n" + text.split(block).join("``\u200b`") + "\n" + block : text,
    );
    notice("スペック共有文をコピーしました。");
  } catch {
    preview.focus();
    preview.select();
    notice("コピーできなかったため本文を選択しました。端末のコピー操作を使ってください。");
  }
}
export function mountSpec() {
  document.head.append(el("style", specStyle));
  const tabs = [get("tokenTab"), get("specTab")];
  function activate(index: number) {
    tabs.forEach((tab, i) => {
      tab.tabIndex = i === index ? 0 : -1;
      tab.setAttribute("aria-selected", String(i === index));
      get(tab.getAttribute("aria-controls")!).hidden = i !== index;
    });
    if (index === 1) render();
  }
  tabs.forEach((tab, i) => {
    tab.onclick = () => activate(i);
    tab.onkeydown = (e) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
      e.preventDefault();
      const index = e.key === "Home" ? 0 : e.key === "End" ? 1 : 1 - i;
      activate(index);
      tabs[index].focus();
    };
  });
  get("copySpec").onclick = () => copy(false);
  get("copySpecCode").onclick = () => copy(true);
  get("jumpSpec").onclick = () => {
    activate(1);
    tabs[1].focus({ preventScroll: true });
    get("specTabs").scrollIntoView({ block: "start" });
  };
}
