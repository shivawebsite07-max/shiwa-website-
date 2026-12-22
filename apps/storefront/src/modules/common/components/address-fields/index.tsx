"use client"

import { lookUpPincode, rememberedPincode } from "@lib/data/pincode"
import { ADDRESS_FIELDS, toAddress, type AddressField } from "@lib/util/address-form"
import { ADDRESS_LIMITS, PINCODE_PATTERN, addressProblems, addressSchema } from "@shiva/shared"
import Input from "@modules/common/components/input"
import { useEffect, useState } from "react"

type SavedField = Exclude<AddressField, "landmark"> | "province"
export type AddressLike = { [name in SavedField]?: string | null } & {
  metadata?: Record<string, unknown> | null
}

type Props = {
  /** Put before each field's name, such as "shipping_address." */
  prefix?: string
  address?: AddressLike | null
  "data-testid"?: string
}

const text = (value: unknown): string => (typeof value === "string" ? value : "")

function startValues(address?: AddressLike | null): Record<AddressField, string> {
  const all = { ...address, landmark: address?.metadata?.landmark } as Record<string, unknown>
  return Object.fromEntries(ADDRESS_FIELDS.map((name) => [name, text(all[name])])) as Record<
    AddressField,
    string
  >
}

/**
 * The address form (CO-03, CO-04): the pincode comes first and fills in city and state. The server checks everything
 * again; the state shown here is never sent. The final look comes in Phase 13.
 */
const AddressFields = ({ prefix = "", address, "data-testid": testId = "" }: Props) => {
  const [values, setValues] = useState(() => startValues(address))
  const [state, setState] = useState(text(address?.province))
  const [left, setLeft] = useState<Partial<Record<AddressField, true>>>({})
  const [place, setPlace] = useState({ pincode: text(address?.postal_code), problem: "" })
  const pincode = values.postal_code.replace(/\s/g, "")

  // The pincode the visitor used before in this visit (PD-09)
  useEffect(() => {
    if (address?.postal_code) return
    rememberedPincode()
      .then((known) => {
        if (known) setValues((now) => (now.postal_code ? now : { ...now, postal_code: known }))
      })
      .catch(() => undefined)
  }, [address?.postal_code])

  useEffect(() => {
    if (!PINCODE_PATTERN.test(pincode) || pincode === place.pincode) return
    let stale = false
    lookUpPincode(pincode)
      .then((answer) => {
        if (stale) return
        // A new pincode always brings its own city, so that city and state fit; the customer can change it after
        const { city, state } = "info" in answer ? answer.info : { city: "", state: "" }
        setState(state)
        if (city) setValues((now) => ({ ...now, city }))
        setPlace({ pincode, problem: "problem" in answer ? answer.problem : "" })
      })
      .catch(() => undefined)
    return () => {
      stale = true
    }
  }, [pincode, place])

  const checked = addressSchema.safeParse(toAddress(values))
  const problems = checked.success ? {} : addressProblems(checked.error)
  if (!problems.postal_code && pincode === place.pincode) problems.postal_code = place.problem

  const field = (
    name: AddressField,
    label: string,
    props: Partial<React.ComponentProps<typeof Input>> = {},
  ) => {
    const problem = left[name] && problems[name]
    const id = `${testId}${name.replaceAll("_", "-")}`
    return (
      <div>
        <Input
          label={label}
          name={`${prefix}${name}`}
          value={values[name]}
          onChange={(event) => {
            const value = event.target.value
            setValues((now) => ({ ...now, [name]: value }))
          }}
          onBlur={() => setLeft((now) => ({ ...now, [name]: true }))}
          aria-invalid={!!problem}
          aria-describedby={problem ? `${id}-problem` : undefined}
          data-testid={`${id}-input`}
          {...props}
        />
        {problem && (
          <p
            id={`${id}-problem`}
            className="text-rose-500 text-small-regular pt-1"
            data-testid={`${id}-problem`}
          >
            {problem}
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="grid grid-cols-2 gap-4">
      {field("postal_code", "Pincode", {
        required: true,
        inputMode: "numeric",
        autoComplete: "postal-code",
      })}
      {field("city", "City", {
        autoComplete: "address-level2",
        maxLength: ADDRESS_LIMITS.city,
      })}
      <Input
        label="State"
        name={`${prefix}state`}
        value={state}
        readOnly
        tabIndex={-1}
        data-testid={`${testId}state-input`}
      />
      {field("phone", "Mobile number", {
        required: true,
        type: "tel",
        inputMode: "numeric",
        autoComplete: "tel-national",
      })}
      {field("first_name", "First name", {
        required: true,
        autoComplete: "given-name",
        maxLength: ADDRESS_LIMITS.first_name,
      })}
      {field("last_name", "Last name", {
        autoComplete: "family-name",
        maxLength: ADDRESS_LIMITS.last_name,
      })}
      {field("address_1", "House / flat", {
        required: true,
        autoComplete: "address-line1",
        maxLength: ADDRESS_LIMITS.address_1,
      })}
      {field("address_2", "Area / street", {
        required: true,
        autoComplete: "address-line2",
        maxLength: ADDRESS_LIMITS.address_2,
      })}
      {field("landmark", "Landmark (optional)", { maxLength: ADDRESS_LIMITS.landmark })}
    </div>
  )
}

export default AddressFields
