import { sheetKey } from "../session/model";
import { metadataOnly } from "./serialization";

// A sheet's mode=image URL is for the preview and download only. Clipboard
// imports need the reference produced by CCFOLIA, not the original image URL.
// Never load the pasted URL in this app or copy the other token's properties.
export function readTokenIcon(text: string, key: string, name: string): string {
  let data;
  try {
    data = JSON.parse(metadataOnly(text)).data;
  } catch {
    throw new Error("ココフォリアで画像を設定したコマをコピーし、JSONを貼り付けてください。");
  }
  let matches = typeof data.name === "string" && data.name.trim() === name.trim();
  if (data.externalUrl) {
    try {
      matches = sheetKey(data.externalUrl) === key;
    } catch {
      matches = false;
    }
  }
  if (!matches)
    throw new Error("キャラシのURLまたはPC名が違います。今のPCのコマをコピーしてください。");
  const icon = data.iconUrl;
  if (typeof icon !== "string" || !icon.trim())
    throw new Error("コマに立ち絵が設定されていません。");
  try {
    const url = new URL(icon);
    if (
      icon.length <= 8192 &&
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !/[\s\\]/.test(icon) &&
      !/(^|\.)(yutorize\.work|ar2ekapibarara\.sakura\.ne\.jp)$/.test(url.hostname)
    )
      return icon;
  } catch {
    /* show the same actionable message for invalid URLs */
  }
  throw new Error("画像をココフォリアに登録してから、もう一度コマをコピーしてください。");
}
export function withTokenIcon(metadata: string, icon?: string): string {
  const token = JSON.parse(metadataOnly(metadata));
  if (icon) token.data.iconUrl = icon;
  else delete token.data.iconUrl;
  return JSON.stringify(token);
}
