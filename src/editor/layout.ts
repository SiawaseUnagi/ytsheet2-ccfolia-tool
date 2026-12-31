/** Editor sizing is presentation only, never persisted with character data. */
export function mountEditorLayout(): void {
  if (document.getElementById("resizableEditors")) return;
  const style = document.createElement("style");
  style.id = "resizableEditors";
  style.textContent = `
#statusEdit, #paramsEdit, #vars, #palette { display:block; resize:both; overflow:auto; min-width:12rem; min-height:6rem; max-width:100%; }
@media (hover:hover) and (pointer:fine) { #statusEdit, #paramsEdit, #vars, #palette { max-width:calc(100vw - 32px); } }
#portraitPanel {margin:16px 0;padding:14px 16px;border:1px solid #d4e3df;border-radius:10px;background:#f7faf9;line-height:1.6;color:#1a3331;overflow-wrap:anywhere;font-size:15px}
#portraitPanel .portraitRow {display:flex;align-items:center;gap:14px;flex-wrap:wrap}
#portraitPanel .portraitBody {flex:1 1 220px;min-width:0}
#portraitPreview {display:block;width:86px;height:106px;object-fit:contain;background:#edf2f0;border-radius:6px}
#portraitState {color:#30625d;font-size:14px;margin-left:8px}
#portraitPanel button {background:white;color:#10685c;border:1px solid #a7bfba;border-radius:7px;min-height:38px;padding:6px 12px;cursor:pointer;margin:5px 6px 3px 0;font:inherit;font-weight:600}
#portraitPanel button:hover {background:#ebf6f2}
#portraitPanel a,#portraitPanel summary {color:#10685c;cursor:pointer}
#portraitPanel p {margin:4px 0 0}
#portraitPanel details {margin-top:10px;padding-top:8px;border-top:1px solid #d4e3df}
#portraitPanel label {display:block;margin:8px 0}
#portraitInput {display:block;width:100%;box-sizing:border-box;resize:vertical;margin-top:6px;padding:8px;border-radius:7px;border:1px solid #a7bfba}
#portraitInfo {font-size:14px;font-weight:600}
#usageInstructions pre { white-space:pre-wrap; overflow-wrap:anywhere; }
#usageInstructions code { overflow-wrap:anywhere; }
#usageInstructions blockquote { margin:12px 0; padding:8px 12px; border-left:3px solid #ccc; }
`;
  document.head.append(style);
}
