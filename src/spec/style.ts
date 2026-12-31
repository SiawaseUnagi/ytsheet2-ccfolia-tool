// Scope every visual rule to the two output tabs and the sharing editor.
export const specStyle = `
#specTabs,#specPanel { --ink:#163e3e;--line:#d4e3df;--accent:#10685c; color:#1a3331;line-height:1.65;overflow-wrap:anywhere }
#specTabs {display:flex;gap:22px;border-bottom:1px solid var(--line);margin-top:22px}
#specTabs button {background:none;border:0;border-bottom:3px solid transparent;padding:10px 4px;font:inherit;font-weight:600;cursor:pointer;color:#526562}
#specTabs button[aria-selected=true] {border-color:var(--accent);color:var(--accent)}
#specPanel {padding:18px 0 10px;font-size:15px}
#specPanel * {box-sizing:border-box;min-width:0}
#specPanel :is(button,input,textarea,select) {font:inherit;color:inherit;border-radius:7px;border:1px solid #a7bfba;background:#fff;max-width:100%}
#specPanel button {padding:6px 12px;cursor:pointer;font-weight:600;color:var(--accent)}
#specPanel button:not(:disabled):hover {background:#ebf6f2}
#specPanel button:disabled {opacity:.45;cursor:default}
#specPanel #copySpec {background:var(--accent);color:white;border-color:var(--accent)}
#specPanel #copySpec:hover {background:#07564f}
#specPanel .specRow {display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px}
#specPanel .specTop,#specPanel .specFoot {justify-content:space-between}
#specPanel h2 {font-size:20px;margin:0;color:var(--ink)}
#specPanel #specLayout {display:grid;grid-template-columns:minmax(0,1.35fr) minmax(310px,1fr);gap:18px;align-items:start}
#specPanel .specPage {position:sticky;top:12px}
#specPanel textarea,#specPanel input[type=text],#specPanel select {display:block;padding:7px 9px;width:100%;resize:vertical}
#specPanel #specPreview {font:inherit;line-height:1.8;padding:16px;color:#142e2b;border-color:#bbd2cc;min-height:16em;max-height:78vh;background:#fcfefd}
#specPanel .specFoot,#specPanel p,#specInfo,#specWarnings {font-size:13px;color:#4f6763;margin:6px 0 10px}
#specPanel #specInfo {color:var(--accent)}
#specPanel #specWarnings:not(:empty) {padding:9px 12px;border-radius:6px;background:#fff6e4;color:#7d4d10}
#specPanel details {margin:0 0 9px;border-radius:8px;border:1px solid var(--line);padding:0 12px;background:white}
#specPanel summary {padding:10px 0;font-weight:600;cursor:pointer;color:var(--ink)}
#specPanel details details {padding:0 9px}
#specPanel details details summary {font-size:14px;font-weight:500;padding:6px 0}
#specPanel label {display:block;margin:6px 0;font-size:14px}
#specPanel label.specCheck {display:flex;gap:7px;align-items:center;cursor:pointer;min-height:28px;margin:2px 0}
#specPanel input[type=checkbox] {accent-color:var(--accent);width:17px;height:17px;flex-shrink:0;margin:0}
#specPanel .specSmall {padding:3px 9px;font-size:13px}
#specPanel .specItem {border-top:1px solid var(--line);padding:6px 0}
#specPanel .specLine {margin:2px 0 5px;padding:4px 7px 4px 10px;border-left:3px solid var(--line);font-size:13px;white-space:pre-wrap}
#specPanel .specGroup {display:flex;gap:4px;align-items:center;justify-content:space-between}
#specPanel .specList {display:grid;grid-template-columns:1fr 1fr;gap:2px 10px;margin:4px 0 10px}
#specPanel .specGroup .specRow {flex-shrink:0}
#specPanel :focus-visible,#specTabs button:focus-visible {outline:2px solid var(--accent);outline-offset:2px}
@media (max-width:780px) {
 #specPanel #specLayout{grid-template-columns:1fr;gap:8px}
 #specPanel .specPage{position:static}
 #specPanel input[type=text],#specPanel textarea,#specPanel select{font-size:16px}
 #specPanel #specPreview{max-height:55vh;padding:12px;font-size:14px}
 #specPanel .specTop .specRow{gap:6px}
 #specPanel button{font-size:14px;padding:7px 8px}
 #specTabs{gap:14px}
}
`;
