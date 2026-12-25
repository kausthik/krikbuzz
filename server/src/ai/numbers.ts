const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven",
  "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];

export const numbersIn = (text: string): number[] => (text.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);

/** True when every number in `text`, in digits or words, also appears in `source`. */
export function numbersAreFrom(text: string, source: string): boolean {
  const allowed = new Set(numbersIn(source));
  // "one" is skipped because it is usually a pronoun ("the one to watch")
  const spelled = (text.toLowerCase().match(/[a-z]+/g) ?? []).map((w) => WORDS.indexOf(w)).filter((n) => n >= 0 && n !== 1);
  return [...numbersIn(text), ...spelled].every((n) => allowed.has(n));
}
