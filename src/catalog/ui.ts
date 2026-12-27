import { activeCatalog, catalogDocuments, installCatalog, kinds, kindLabel } from "./context";
import { setMatchChoice } from "./resolve";
import type { ParsedSheet } from "../ytsheet/types";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "") => {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
};
const fail = (error: unknown) => (error instanceof Error ? error.message : String(error));
const dbName = "ytsheet-ar2e-private-catalog-v1";
function storage(action: "get" | "put" | "delete", data?: unknown) {
  return new Promise<unknown>((resolve, reject) => {
    const req = indexedDB.open(dbName, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("catalog");
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("別タブの辞書が使用中です。"));
    req.onsuccess = () => {
      const db = req.result,
        tx = db.transaction("catalog", action === "get" ? "readonly" : "readwrite");
      const store = tx.objectStore("catalog");
      const result =
        action === "get"
          ? store.get("current")
          : action === "put"
            ? store.put(data, "current")
            : store.delete("current");
      tx.oncomplete = () => {
        db.close();
        resolve(result.result);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}
function included() {
  const source = document.getElementById("ar2e-private-data")?.textContent;
  return source ? [JSON.parse(source)] : [];
}
let ready: Promise<void> = Promise.resolve();
export const catalogReady = () => ready;
export function mountCatalog() {
  const anchor = document.getElementById("sheetSources");
  if (!anchor || document.getElementById("catalogBox")) return;
  const style = el(
    "style",
    `
 #catalogBox,#catalogSummary{font-size:14px;line-height:1.6;border:1px solid #c9dcd7;border-radius:9px;padding:10px 14px;margin:12px 0;overflow-wrap:anywhere;background:#f5faf8;color:#203d36}
 #catalogBox summary,#catalogSummary summary{cursor:pointer;color:#165f51;font-weight:600}
 #catalogBox p,#catalogSummary p{margin:7px 0}
 #catalogBox button,#catalogSummary select,#catalogBox input{font:inherit;max-width:100%}
 #catalogBox button,#catalogBox label[for="catalogFiles"]{border:1px solid #88aca2;display:inline-block;color:#174e42;padding:5px 11px;background:white;border-radius:6px;cursor:pointer}
 #catalogBox .catalogTools{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
 #catalogBox .catalogLoad{background:#176351;color:white}
 #catalogFileMessage,#catalogSummary .notice{color:#794516}
 #catalogSummary .records{max-height:360px;overflow:auto;background:white;border-radius:5px}
 #catalogSummary .row{padding:8px;border-bottom:1px solid #d7e4e0}
 #catalogSummary .row span{display:block;color:#44635b;font-size:13px}
 #catalogSummary .caution{background:#fff5de}
 #catalogSummary select{margin-top:5px}
 `,
  );
  document.head.append(style);
  const box = el("details"),
    title = el("summary"),
    description = el("p"),
    text = el("p"),
    tools = el("div");
  box.id = "catalogBox";
  title.id = "catalogTitle";
  text.id = "catalogFileMessage";
  text.setAttribute("role", "status");
  const file = el("input");
  file.type = "file";
  file.id = "catalogFiles";
  file.multiple = true;
  file.accept = ".json,application/json";
  file.hidden = true;
  const load = el("button", "辞書JSONを選ぶ"),
    reset = el("button", "初期状態に戻す"),
    remember = el("input"),
    label = el("label");
  load.type = reset.type = "button";
  load.className = "catalogLoad";
  load.id = "loadCatalog";
  reset.id = "resetCatalog";
  remember.type = "checkbox";
  remember.id = "rememberCatalog";
  remember.checked = true;
  label.append(remember, " 読み込んだ辞書をこのブラウザに保存");
  tools.className = "catalogTools";
  tools.append(load, reset, label, file);
  box.append(title, description, tools, text);
  anchor.after(box);
  const panel = el("details");
  panel.id = "catalogSummary";
  panel.hidden = true;
  box.after(panel);
  const refresh = () => {
    const dict = activeCatalog(),
      counts = kinds.map((k) => dict?.[k].byId.size ?? 0);
    const total = counts.reduce((a, b) => a + b, 0);
    title.textContent = total
      ? `通常版のデータ辞書　${total.toLocaleString("ja-JP")} 件を使用中`
      : "通常版のデータ辞書を読み込む";
    description.textContent =
      (total
        ? kinds
            .map((k, i) => kindLabel[k] + " " + counts[i].toLocaleString("ja-JP") + "件")
            .join(" ／ ") + "。"
        : "") +
      "データパレットのJSONは4種類まとめて選べます。選んだ種類だけを入れ替えます。処理はこのブラウザ内で行い、アリアンストラテジーには適用しません。";
    reset.disabled = !total;
  };
  const busy = (b: boolean) => {
    load.disabled = reset.disabled = file.disabled = remember.disabled = b;
  };
  busy(true);
  ready = (async () => {
    try {
      const base = included();
      if (base.length) installCatalog(base);
      refresh();
      if (typeof indexedDB === "undefined") {
        remember.checked = false;
        return;
      }
      const saved = await storage("get");
      if (saved) {
        installCatalog([saved]);
        text.textContent = "このブラウザに保存した辞書を読み込みました。";
      }
    } catch (e) {
      text.textContent = "保存辞書を読み込めません。初期の辞書設定を使います。" + fail(e);
      remember.checked = false;
    } finally {
      busy(false);
      refresh();
    }
  })();
  load.onclick = () => file.click();
  file.onchange = async () => {
    const files = Array.from(file.files ?? []);
    file.value = "";
    if (!files.length) return;
    busy(true);
    try {
      if (files.length > 4 || files.some((f) => f.size > 16 * 1024 * 1024))
        throw new Error("1ファイル16MBまで、4種類以内で選んでください。");
      const docs = await Promise.all(
        files.map(async (f) => {
          try {
            return JSON.parse((await f.text()).replace(/^\uFEFF/, ""));
          } catch {
            throw new Error(f.name + " をJSONとして開けません。");
          }
        }),
      );
      installCatalog(docs, true);
      panel.hidden = true;
      const result = "次の「出力」または「更新を反映」から使います。編集中の値は保持しています。";
      text.textContent = result;
      try {
        if (remember.checked) {
          await storage("put", catalogDocuments());
          text.textContent = "ブラウザに保存しました。" + result;
        } else
          text.textContent =
            "このタブのみで使用します。以前ブラウザに保存した辞書は保持されます。" + result;
      } catch {
        text.textContent = "ブラウザに保存できなかったため、このタブのみで使用します。" + result;
      }
    } catch (e) {
      text.textContent = "読み込み失敗　" + fail(e);
    } finally {
      busy(false);
      refresh();
    }
  };
  reset.onclick = async () => {
    if (
      !window.confirm(
        "追加した辞書をこのブラウザから削除し、初期状態に戻しますか？ キャラの保存内容はそのままです。",
      )
    )
      return;
    busy(true);
    try {
      installCatalog(included());
      panel.hidden = true;
      if (typeof indexedDB !== "undefined") await storage("delete");
      text.textContent = "辞書を初期状態に戻しました。次の出力から使います。";
    } catch (e) {
      text.textContent = "初期化の保存に失敗しました。" + fail(e);
    } finally {
      busy(false);
      refresh();
    }
  };
}

export function showMatches(sheet: ParsedSheet) {
  const panel = document.getElementById("catalogSummary") as HTMLDetailsElement | null;
  if (!panel) return;
  panel.replaceChildren();
  panel.hidden = true;
  const report = sheet.catalog;
  if (!report) {
    if (activeCatalog() && /ar2ekapibarara\.sakura\.ne\.jp/i.test(sheet.baseUrl)) {
      panel.append(el("summary", "アリアンストラテジー　通常版の辞書は使っていません"));
      panel.hidden = false;
    }
    return;
  }
  const rows = report.rows,
    matched = rows.filter((r) => r.id).length,
    reviews = rows.filter((r) => r.review).length;
  if (!rows.length) return;
  panel.hidden = false;
  const summary = el(
    "summary",
    `照合結果　${matched} / ${rows.length} 件を特定　確認項目 ${reviews} 件`,
  );
  const hint = el(
    "p",
    "特定件数は辞書と照合できた行数です。条件や選択内容、キャラシで適用済みの補正を確認してください。",
  );
  const list = el("div");
  list.className = "records";
  const only = el("input");
  only.type = "checkbox";
  only.checked = !!reviews;
  only.disabled = !reviews;
  const filter = el("label");
  filter.append(only, " 確認項目のみ表示");
  const draw = () => {
    list.replaceChildren();
    for (const r of rows) {
      if (only.checked && !r.review) continue;
      const d = el("div");
      d.className = "row" + (r.review ? " caution" : "");
      d.append(el("strong", kindLabel[r.kind] + "　" + r.name), el("span", r.detail));
      if (r.options && r.choice) {
        const choices = el("select");
        choices.setAttribute("aria-label", r.name + "の候補");
        choices.add(new Option("候補を選択（元の記載を優先）", ""));
        for (const o of r.options) choices.add(new Option(o.label, o.id));
        choices.value = r.id ?? "";
        choices.onchange = () => {
          setMatchChoice(r.choice!, choices.value);
          r.id = choices.value || undefined;
          hint.className = "notice";
          hint.textContent =
            "候補を指定しました。このタブで次に「出力」または「更新を反映」を行うと反映されます。手編集がある場合は先に保存してください。";
        };
        d.append(choices);
      }
      list.append(d);
    }
  };
  only.onchange = draw;
  draw();
  panel.append(summary, hint, filter, list);
}
