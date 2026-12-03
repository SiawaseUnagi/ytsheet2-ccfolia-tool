const YUTORIZE_HOSTS = new Set(["yutorize.work", "www.yutorize.work"]);
const STRATEGY_HOST = "ar2ekapibarara.sakura.ne.jp";

export function toJsonUrl(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error("キャラクターシートのURLを確認してください。");
  }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) {
    throw new Error("キャラクターシートのhttp(s)のURLを入力してください。");
  }
  const strategy = u.hostname === STRATEGY_HOST && u.pathname === "/ytsheet2/ar2e/";
  if (!YUTORIZE_HOSTS.has(u.hostname) && !strategy) {
    throw new Error(
      "対応しているのは yutorize.work のゆとシートⅡと、アリアンストラテジーのキャラクターシートです。",
    );
  }
  if (!u.searchParams.get("id")?.trim()) {
    throw new Error("一覧ページではなく、キャラクター個別のURL（?id=...）を入力してください。");
  }
  u.searchParams.set("mode", "json");
  u.searchParams.delete("callback");
  u.hash = "";
  return u.toString();
}

export async function fetchYtsheetJson(url: string): Promise<Record<string, unknown>> {
  const res = await fetch(toJsonUrl(url));
  if (!res.ok) throw new Error(`fetch failed: ${res.status}`);
  return (await res.json()) as Record<string, unknown>;
}
