/** Turning names and typed searches into comparable words (Task 3.6, SR-03). Pure functions. */

export type SynonymGroup = string[]

/** Lower case, no accents, letters and digits only (Hindi letters are kept): "Jhumkā — Set!" → "jhumka set" */
export function normaliseText(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim()
}

const MAX_WORDS = 12
/** The words of a typed search, at most 12 of them, each cut to 40 letters. */
export function queryWords(text: string): string[] {
  return normaliseText(text.slice(0, 200))
    .split(" ")
    .filter(Boolean)
    .slice(0, MAX_WORDS)
    .map((word) => word.slice(0, 40))
}

/** Cleans a synonym group as typed in admin: normalised, no blanks, no repeats. */
export function cleanTerms(terms: string[]): string[] {
  return [...new Set(terms.map(normaliseText).filter(Boolean))]
}

/** One part of a search: any of these phrases will do. */
export type QueryUnit = { typed: string; anyOf: string[] }

const singular = (phrase: string) => phrase.replace(/s$/, "")

/**
 * Splits a search into units, longest known phrase first, and adds the synonyms of each:
 * "maang tikka set" → [maang tikka | tikka | teeka …] [set]
 */
export function expandQuery(words: string[], groups: SynonymGroup[]): QueryUnit[] {
  const bySpelling = new Map<string, Set<string>>()
  for (const group of groups) {
    for (const term of group) {
      const known = bySpelling.get(singular(term)) ?? new Set<string>()
      for (const other of group) known.add(other)
      bySpelling.set(singular(term), known)
    }
  }
  const longest = Math.max(1, ...groups.flat().map((term) => term.split(" ").length))
  const units: QueryUnit[] = []
  let index = 0
  while (index < words.length) {
    let taken = 1
    let anyOf = [words[index] as string]
    for (let size = Math.min(longest, words.length - index); size >= 1; size--) {
      const phrase = words.slice(index, index + size).join(" ")
      const synonyms = bySpelling.get(singular(phrase))
      if (synonyms) {
        taken = size
        anyOf = [phrase, ...[...synonyms].filter((term) => term !== phrase)]
        break
      }
    }
    units.push({ typed: words.slice(index, index + taken).join(" "), anyOf })
    index += taken
  }
  return units
}

/** Every synonym of every known word or phrase in a product's text, to store with the product. */
export function synonymsFor(text: string, groups: SynonymGroup[]): string[] {
  const padded = ` ${normaliseText(text)
    .split(" ")
    .map((word) => singular(word))
    .join(" ")} `
  const found = groups.filter((group) =>
    group.some((term) => padded.includes(` ${term.split(" ").map(singular).join(" ")} `)),
  )
  return [...new Set(found.flat())]
}

/** Text that may hold personal data is never logged: long numbers (phones), emails, links. */
export function isLoggable(text: string): boolean {
  if (/[@/]|www\./i.test(text)) return false
  return text.replace(/\D/g, "").length < 7
}
