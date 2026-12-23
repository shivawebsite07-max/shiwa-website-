import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Button, Container, Heading, Label, Switch, Text } from "@medusajs/ui"
import { useEffect, useState } from "react"

import { api, messageOf, showTime, useLoad } from "../../lib/api"
import { Problem, TextField, TickField } from "../../lib/fields"
import {
  GROUPS,
  describeChange,
  toSaving,
  toSavingTexts,
  toTexts,
  toValues,
  withLabels,
  type Group,
  type Saving,
  type Values,
} from "../../lib/settings-form"

type Entry = { value: Values; version: number }
type Settings = Record<string, Entry>
type Change = {
  id: string
  name: string
  previous: Values | null
  value: Values
  changed_at: string
  changed_by: string
}
type GroupProps = { entry: Entry; onSaved: () => Promise<void> }

const METHODS = [
  ["upi", "UPI"],
  ["card", "Cards"],
  ["netbanking", "Netbanking"],
  ["wallet", "Wallets"],
  ["emi", "EMI"],
  ["paylater", "Pay later"],
] as const

/** Saves one group and shows what went wrong, in the same way for all of them. */
function useSave(name: string, { entry, onSaved }: GroupProps) {
  const [problem, setProblem] = useState("")
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const save = async (read: () => Values) => {
    setProblem("")
    setSaved(false)
    setBusy(true)
    try {
      await api(`/shop-settings/${name}`, { body: { value: read(), version: entry.version } })
      await onSaved()
      setSaved(true)
    } catch (failure) {
      setProblem(withLabels(messageOf(failure)))
    } finally {
      setBusy(false)
    }
  }
  return { problem, saved, busy, save }
}

function SaveRow({
  state: { problem, saved, busy },
  onSave,
}: {
  state: ReturnType<typeof useSave>
  onSave: () => void
}) {
  return (
    <>
      <Problem text={problem} />
      <div className="flex items-center gap-x-3">
        <Button size="small" onClick={onSave} disabled={busy}>
          Save
        </Button>
        {saved && <Text size="small">Saved.</Text>}
      </div>
    </>
  )
}

function SwitchRow({
  id,
  label,
  checked,
  onChange,
}: {
  id: string
  label: string
  checked: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <div className="flex items-center gap-x-2">
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
      <Label htmlFor={id}>{label}</Label>
    </div>
  )
}

function Switches(props: GroupProps) {
  const { value, version } = props.entry
  const [form, setForm] = useState(value)
  // Only a new version replaces what is typed: saving another group must not
  useEffect(() => setForm(value), [version])
  const state = useSave("switches", props)
  const set = (name: string) => (next: unknown) => setForm((all) => ({ ...all, [name]: next }))
  const hidden = form.payment_methods_hidden as string[]
  return (
    <Container className="flex flex-col gap-y-4 px-6 py-4">
      <Heading level="h2">Emergency switches</Heading>
      <Text size="small" className="text-ui-fg-subtle">
        They work at once, without a new release. Press Save after changing a switch.
      </Text>
      <SwitchRow
        id="checkout-open"
        label="Checkout is open"
        checked={form.checkout_paused !== true}
        onChange={(on) => set("checkout_paused")(!on)}
      />
      <TextField
        label="Message while checkout is closed"
        value={String(form.checkout_paused_message)}
        onChange={set("checkout_paused_message")}
        long
      />
      <SwitchRow
        id="online-payment"
        label="Online payment"
        checked={form.online_payment_enabled === true}
        onChange={set("online_payment_enabled")}
      />
      <SwitchRow
        id="cod"
        label="Cash on delivery"
        checked={form.cod_enabled === true}
        onChange={set("cod_enabled")}
      />
      <fieldset className="flex flex-col gap-y-2">
        <legend className="txt-compact-small-plus mb-1">Hide these ways to pay online</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {METHODS.map(([name, label]) => (
            <TickField
              key={name}
              label={label}
              checked={hidden.includes(name)}
              onChange={(on) =>
                set("payment_methods_hidden")(
                  on ? [...hidden, name] : hidden.filter((other) => other !== name),
                )
              }
            />
          ))}
        </div>
      </fieldset>
      <Text size="small" className="text-ui-fg-subtle">
        Payment company: Razorpay. A second one (Cashfree) can be chosen here once it is built.
      </Text>
      <SaveRow state={state} onSave={() => void state.save(() => form)} />
    </Container>
  )
}

function SettingGroup({ group, ...props }: GroupProps & { group: Group }) {
  const { value, version } = props.entry
  const [texts, setTexts] = useState(() => toTexts(group, value))
  const [saving, setSaving] = useState(() =>
    value.prepaid_saving ? toSavingTexts(value.prepaid_saving as Saving) : null,
  )
  useEffect(() => {
    setTexts(toTexts(group, value))
    setSaving(value.prepaid_saving ? toSavingTexts(value.prepaid_saving as Saving) : null)
  }, [version])
  const state = useSave(group.name, props)
  const read = (): Values => ({
    ...toValues(group, value, texts),
    ...(saving ? { prepaid_saving: toSaving(saving) } : {}),
  })
  return (
    <Container className="flex flex-col gap-y-4 px-6 py-4">
      <Heading level="h2">{group.title}</Heading>
      {group.note && (
        <Text size="small" className="text-ui-fg-subtle">
          {group.note}
        </Text>
      )}
      {saving && (
        <>
          <SwitchRow
            id="saving-percent"
            label="Saving for paying online is a percentage"
            checked={saving.type === "percent"}
            onChange={(on) => setSaving({ ...saving, type: on ? "percent" : "flat" })}
          />
          {saving.type === "flat" ? (
            <TextField
              label="Saving for paying online (₹)"
              hint="Normally 50. 0: no saving"
              value={saving.amount}
              onChange={(amount) => setSaving({ ...saving, amount })}
            />
          ) : (
            <>
              <TextField
                label="Saving for paying online (%)"
                hint="Such as 5"
                value={saving.percent}
                onChange={(percent) => setSaving({ ...saving, percent })}
              />
              <TextField
                label="But never more than (₹)"
                value={saving.cap}
                onChange={(cap) => setSaving({ ...saving, cap })}
              />
            </>
          )}
        </>
      )}
      {group.fields.map(({ name, label, hint, kind }) => (
        <TextField
          key={name}
          label={label}
          {...(hint ? { hint } : {})}
          long={kind === "pincodes" || kind === "holidays" || kind === "long"}
          value={texts[name] ?? ""}
          onChange={(text) => setTexts((all) => ({ ...all, [name]: text }))}
        />
      ))}
      <SaveRow state={state} onSave={() => void state.save(read)} />
    </Container>
  )
}

/** Shop settings and emergency switches (Task 5.1; AD-13, AD-22), and who changed them. */
const ShopSettingsPage = () => {
  const { data, error, reload } = useLoad<{ settings: Settings }>("/shop-settings")
  const history = useLoad<{ changes: Change[] }>("/shop-settings/history")
  const onSaved = async () => {
    await Promise.all([reload(), history.reload()])
  }
  const titles = new Map<string, string>([
    ["switches", "Emergency switches"],
    ["login_codes", "Login codes"],
    ...GROUPS.map((group) => [group.name, group.title] as const),
  ])
  const settings = data?.settings
  return (
    <div className="flex flex-col gap-y-3">
      <Container className="px-6 py-4">
        <Heading>Shop settings</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          Amounts in rupees. Every change is recorded with your name. PAN or Form 97 is asked for
          above ₹2,00,000: the law fixes that amount, so it can&apos;t be changed here.
        </Text>
        <Problem text={error || history.error} />
      </Container>
      {settings?.switches && <Switches entry={settings.switches} onSaved={onSaved} />}
      {GROUPS.map((group) => {
        const entry = settings?.[group.name]
        return entry ? (
          <SettingGroup key={group.name} group={group} entry={entry} onSaved={onSaved} />
        ) : null
      })}
      <Container className="flex flex-col gap-y-3 px-6 py-4">
        <Heading level="h2">Last changes</Heading>
        {history.data?.changes.length === 0 && <Text size="small">No changes yet.</Text>}
        {history.data?.changes.map((change) => (
          <div key={change.id}>
            <Text size="small" className="text-ui-fg-subtle">
              {showTime(change.changed_at)} · {titles.get(change.name) ?? change.name} ·{" "}
              {change.changed_by}
            </Text>
            {describeChange(change.previous, change.value).map((line) => (
              <Text key={line} size="small">
                {line}
              </Text>
            ))}
          </div>
        ))}
      </Container>
    </div>
  )
}

export const config = defineRouteConfig({ label: "Shop settings" })

export default ShopSettingsPage
