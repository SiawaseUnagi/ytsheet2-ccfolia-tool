import { parseParamsText, parseStatusText, splitRow, type StatusRow, type ParameterRow } from "../editor/rows";
import { replaceFlagReferences } from "./flagNames";

/** A formula, custom command, or definition can still need the flag even after
 * its generated rolls have switched to constant addition. */
export function hasFlagReferences(text: string, label: string): boolean {
  if (replaceFlagReferences(text, label, `${label}__removed`) !== text) return true;
  return text.split(/\r?\n/).some(line => {
    const definition = /^\s*\/\/\s*([^=]+)=/.exec(line);
    return definition?.[1].trim() === label;
  });
}

export function canRemoveFlag(
  label: string,
  statuses: StatusRow[],
  params: ParameterRow[],
  palette: string,
  reserved: (label: string) => boolean,
): boolean {
  const rows = statuses.filter(row => row.label === label);
  return !reserved(label) && rows.length <= 1 &&
    rows.every(row => row.max.trim() !== "" && Number(row.max) === 0 && ["0", "1"].includes(row.value.trim())) &&
    !params.some(row => row.label === label || hasFlagReferences(row.value, label)) &&
    !hasFlagReferences(palette, label);
}

/** Keep every unrelated row's order, separators, values and blank lines intact. */
export function removeUnusedFlagStatus(
  status: string,
  params: string,
  palette: string,
  label: string,
  reserved: (label: string) => boolean,
): string | undefined {
  if (!canRemoveFlag(label, parseStatusText(status), parseParamsText(params), palette, reserved)) return undefined;
  return status.split(/\r?\n/).filter(line => splitRow(line)[0] !== label).join(status.includes("\r\n") ? "\r\n" : "\n");
}
