/** Only for showing. Amounts are whole paise */
export const rupeesOf = (paise: number): string =>
  (paise / 100).toLocaleString("en-IN", { style: "currency", currency: "INR" })
