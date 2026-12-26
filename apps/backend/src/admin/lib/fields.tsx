import { Checkbox, Container, Heading, Input, Label, Textarea } from "@medusajs/ui"
import type { ReactNode } from "react"

export function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: ReactNode
}) {
  return (
    <label className="flex flex-col gap-y-1">
      <Label size="small" weight="plus">
        {label}
      </Label>
      {children}
      {hint ? <span className="text-ui-fg-subtle txt-small">{hint}</span> : null}
    </label>
  )
}

type TextProps = {
  label: string
  hint?: string
  value: string
  onChange: (value: string) => void
  long?: boolean
  disabled?: boolean
}
export function TextField({ label, hint, value, onChange, long, disabled }: TextProps) {
  const Control = long ? Textarea : Input
  return (
    <Field label={label} {...(hint ? { hint } : {})}>
      <Control
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  )
}

/** The browser's own list: works on every phone and with the keyboard. */
export function ChoiceField({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: readonly string[]
  onChange: (value: string) => void
}) {
  return (
    <Field label={label}>
      <select
        className="bg-ui-bg-field border-ui-border-base txt-compact-small h-8 rounded-md border px-2"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">Choose…</option>
        {options.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    </Field>
  )
}

export function TickField({
  label,
  checked,
  onChange,
}: {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label className="txt-small flex items-center gap-x-2">
      <Checkbox checked={checked} onCheckedChange={(state) => onChange(state === true)} />
      {label}
    </label>
  )
}

export function TickList({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly string[]
  value: string[]
  onChange: (value: string[]) => void
}) {
  return (
    <fieldset className="flex flex-col gap-y-2">
      <legend className="txt-compact-small-plus mb-1">{label}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {options.map((option) => (
          <TickField
            key={option}
            label={option}
            checked={value.includes(option)}
            onChange={(on) => onChange(on ? [...value, option] : value.filter((v) => v !== option))}
          />
        ))}
      </div>
    </fieldset>
  )
}

export function Problem({ text }: { text: string }) {
  return text ? (
    <p role="alert" className="text-ui-fg-error txt-small whitespace-pre-line">
      {text}
    </p>
  ) : null
}

/** For a box that is empty for most orders: without this, "couldn't be loaded" would look like "nothing to do" */
export function NotLoaded({ title, error }: { title: string; error: string }) {
  return (
    <Container className="flex flex-col gap-y-2 px-6 py-4">
      <Heading level="h2">{title}</Heading>
      <Problem text={`This couldn't be loaded, so check it before you pack the order: ${error}`} />
    </Container>
  )
}
