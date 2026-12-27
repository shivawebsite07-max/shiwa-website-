/**
 * States and union territories with their two-digit GST state code (PRD §20 place of supply). Task 4.4; the CA
 * confirms the list together with the tax rules (docs/decisions.md Q13).
 *
 * `also`: other spellings India Post or people use. A state that isn't here stops the pincode import, so a wrong
 * code never gets into the shop quietly.
 */
type State = { code: string; name: string; also?: string[] }

export const GST_STATES: readonly State[] = [
  { code: "01", name: "Jammu and Kashmir" },
  { code: "02", name: "Himachal Pradesh" },
  { code: "03", name: "Punjab" },
  { code: "04", name: "Chandigarh" },
  { code: "05", name: "Uttarakhand", also: ["Uttaranchal"] },
  { code: "06", name: "Haryana" },
  { code: "07", name: "Delhi", also: ["New Delhi", "NCT of Delhi"] },
  { code: "08", name: "Rajasthan" },
  { code: "09", name: "Uttar Pradesh" },
  { code: "10", name: "Bihar" },
  { code: "11", name: "Sikkim" },
  { code: "12", name: "Arunachal Pradesh" },
  { code: "13", name: "Nagaland" },
  { code: "14", name: "Manipur" },
  { code: "15", name: "Mizoram" },
  { code: "16", name: "Tripura" },
  { code: "17", name: "Meghalaya" },
  { code: "18", name: "Assam" },
  { code: "19", name: "West Bengal" },
  { code: "20", name: "Jharkhand" },
  { code: "21", name: "Odisha", also: ["Orissa"] },
  { code: "22", name: "Chhattisgarh", also: ["Chattisgarh"] },
  { code: "23", name: "Madhya Pradesh" },
  { code: "24", name: "Gujarat" },
  // One union territory since 26 January 2020
  {
    code: "26",
    name: "Dadra and Nagar Haveli and Daman and Diu",
    also: ["Dadra and Nagar Haveli", "Daman and Diu"],
  },
  { code: "27", name: "Maharashtra" },
  { code: "29", name: "Karnataka" },
  { code: "30", name: "Goa" },
  { code: "31", name: "Lakshadweep" },
  { code: "32", name: "Kerala" },
  { code: "33", name: "Tamil Nadu", also: ["Tamilnadu"] },
  { code: "34", name: "Puducherry", also: ["Pondicherry"] },
  { code: "35", name: "Andaman and Nicobar Islands", also: ["Andaman and Nicobar"] },
  { code: "36", name: "Telangana" },
  { code: "37", name: "Andhra Pradesh" },
  { code: "38", name: "Ladakh" },
]

/** "THE DADRA & NAGAR HAVELI" → "dadraandnagarhaveli" */
const key = (name: string): string =>
  name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/^\s*the\s+/, "")
    .replace(/[^a-z]/g, "")

const BY_NAME = new Map(
  GST_STATES.flatMap((state) =>
    [state.name, ...(state.also ?? [])].map((name) => [key(name), state] as const),
  ),
)

const CODES = new Set(GST_STATES.map((state) => state.code))

export const isStateCode = (code: unknown): code is string =>
  typeof code === "string" && CODES.has(code)

export function findState(name: string): { code: string; name: string } | null {
  const state = BY_NAME.get(key(name))
  return state ? { code: state.code, name: state.name } : null
}

/** "07" → "Delhi" */
export function stateName(code: string): string {
  const state = GST_STATES.find((one) => one.code === code)
  if (!state) throw new Error(`Unknown GST state code: ${code}`)
  return state.name
}
