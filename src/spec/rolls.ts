import { splitRow } from "../editor/rows";

export type RollValue = { fixed: number; dice: number };
export type RollStyle = "fixed" | "dice" | "brackets" | "mean" | "formula";

export function formatRoll(value: RollValue, style: RollStyle = "fixed"): string {
  const { fixed, dice } = value;
  const display = (n: number) => String(Number(n.toFixed(6)));
  if (!dice) return display(fixed);
  const mean = display(fixed + 3.5 * dice);
  if (style === "mean") return mean;
  const formula =
    style === "dice"
      ? `${dice}D${fixed < 0 ? "" : "+"}${display(fixed)}`
      : `${display(fixed)}+${dice}D`;
  if (style === "formula") return formula;
  return style === "brackets" ? `${formula}（${mean}）` : `${formula}≒${mean}`;
}

/** Evaluate only arithmetic and six-sided dice. References resolve as whole
 * values, never as code or textual substitutions into the enclosing formula. */
export function makeRollResolver(statusEdit: string, paramsEdit: string) {
  const definitions = new Map<string, string | undefined>();
  for (const [input, columns] of [
    [statusEdit, 3],
    [paramsEdit, 2],
  ] as const) {
    for (const line of input.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const cells = splitRow(line);
      const [label, value] = cells;
      // Unknown, malformed and ambiguous variables must not silently become zero.
      const valid = cells.length <= columns && value && !definitions.has(label);
      definitions.set(label, valid ? value : undefined);
    }
  }

  return (expression: string): RollValue | undefined => {
    const cache = new Map<string, RollValue>();
    const visiting = new Set<string>();
    let budget = 4096;
    function parse(input: string, depth: number): RollValue {
      if (depth > 32 || input.length > 4096 || /[\r\n]/.test(input)) throw Error("input");
      const text = input
        .trim()
        .replace(/\{[^{}]*\}|[^{}]+/g, (part) =>
          part.startsWith("{")
            ? part
            : part.normalize("NFKC").replace(/[×✕]/g, "*").replace(/÷/g, "/").replace(/[−–]/g, "-"),
        );
      let at = 0;
      function take(pattern: RegExp) {
        pattern.lastIndex = at;
        const m = pattern.exec(text);
        if (m) at = pattern.lastIndex;
        return m?.[1];
      }
      function atom(level: number): RollValue {
        if (--budget < 0 || level > 32) throw Error("depth");
        const token = take(/\s*(\{[^{}]+\}|\d+(?:\.\d+)?|[()+-])/y);
        if (!token || token === ")") throw Error("operand");
        let result: RollValue;
        if (token === "+" || token === "-") {
          result = atom(level + 1);
          if (result.dice && token === "-") throw Error("negative roll");
          return token === "-" ? { fixed: -result.fixed, dice: 0 } : result;
        } else if (token === "(") {
          result = sum(level + 1);
          if (!take(/\s*(\))/y)) throw Error("parentheses");
        } else if (token.startsWith("{")) {
          const key = token.slice(1, -1),
            source = definitions.get(key);
          if (!source || visiting.has(key)) throw Error("reference");
          if (!cache.has(key)) {
            visiting.add(key);
            cache.set(key, parse(source, level + 1));
            visiting.delete(key);
          }
          result = cache.get(key)!;
        } else {
          result = { fixed: Number(token), dice: 0 };
        }
        if (take(/\s*(D6?)(?![a-z0-9])/iy)) {
          if (result.dice || !Number.isSafeInteger(result.fixed) || result.fixed < 0)
            throw Error("dice");
          return { fixed: 0, dice: result.fixed };
        }
        return result;
      }
      function product(level: number): RollValue {
        let a = atom(level),
          op;
        while ((op = take(/\s*([*/])/y))) {
          const b = atom(level);
          // Doubling the result of a roll is not rolling twice as many dice.
          if (a.dice || b.dice || (op === "/" && !b.fixed)) throw Error("product");
          a = { fixed: op === "*" ? a.fixed * b.fixed : a.fixed / b.fixed, dice: 0 };
        }
        return a;
      }
      function sum(level: number): RollValue {
        let a = product(level),
          op;
        while ((op = take(/\s*([+-])/y))) {
          const b = product(level);
          if (op === "-" && b.dice) throw Error("negative roll");
          a = { fixed: a.fixed + (op === "+" ? b.fixed : -b.fixed), dice: a.dice + b.dice };
        }
        return a;
      }
      const calc = take(/(C)\s*\(/iy);
      const result = sum(depth);
      if (calc && (result.dice || !take(/\s*(\))/y))) throw Error("calculation");
      // Only the outer palette line can carry a check threshold and caption.
      if (!depth) {
        take(/\s*(>=\s*(?:\?|[-+]?\d+))/y);
        take(/\s+([^\s\d+*/()=<>;.-].*)/y);
      }
      if (
        at !== text.length ||
        !Number.isFinite(result.fixed) ||
        Math.abs(result.fixed) > Number.MAX_SAFE_INTEGER ||
        !Number.isSafeInteger(result.dice)
      )
        throw Error("result");
      return result;
    }
    try {
      return parse(expression, 0);
    } catch {
      return undefined;
    }
  };
}
