/** The fields of our address form; "landmark" is kept in the address's metadata (docs/adr/0016). */
export const ADDRESS_FIELDS = [
  "postal_code",
  "city",
  "phone",
  "first_name",
  "last_name",
  "address_1",
  "address_2",
  "landmark",
] as const
export type AddressField = (typeof ADDRESS_FIELDS)[number]

/** The address as the backend wants it. State and country come from the pincode, on the server. */
export function toAddress({ landmark, ...address }: Record<AddressField, string>) {
  return { ...address, metadata: { landmark } }
}

export function addressFromForm(form: FormData, prefix = "") {
  const values = ADDRESS_FIELDS.map((name) => [name, String(form.get(prefix + name) ?? "")])
  return toAddress(Object.fromEntries(values) as Record<AddressField, string>)
}
