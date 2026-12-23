import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Button, Container, Heading, Label, Switch, Text } from "@medusajs/ui"
import { useEffect, useState } from "react"

import { api, messageOf, useLoad } from "../../lib/api"
import { Problem, TextField } from "../../lib/fields"

const NUMBERS = [
  ["per_receiver_10_min", "Codes for one customer in 10 minutes", "Normally 3"],
  ["per_receiver_day", "Codes for one customer in a day", "Normally 10"],
  ["per_ip_hour", "Codes for one internet address in an hour", "Normally 20"],
  [
    "email_per_day",
    "Codes by email in a day, all customers",
    "Normally 300. Gmail sends about 500 emails a day.",
  ],
  [
    "whatsapp_per_day",
    "Codes on WhatsApp in a day, all customers",
    "Normally 500. Each code costs money.",
  ],
] as const
type NumberName = (typeof NUMBERS)[number][0]
type Settings = Record<NumberName, number> & { whatsapp_login: boolean }
type Answer = {
  settings: Settings
  today: { email: number; whatsapp: number }
  whatsapp: "off" | "test inbox"
}

/** Limits that protect against robots asking for thousands of codes, and today's count (Task 4.2, PRD §12). */
const LoginCodesPage = () => {
  const { data, error, reload } = useLoad<Answer>("/login-codes")
  const [numbers, setNumbers] = useState<Partial<Record<NumberName, string>>>({})
  const [whatsapp, setWhatsapp] = useState(false)
  const [problem, setProblem] = useState("")
  const [saved, setSaved] = useState(false)
  useEffect(() => {
    if (!data) return
    setNumbers(Object.fromEntries(NUMBERS.map(([name]) => [name, String(data.settings[name])])))
    setWhatsapp(data.settings.whatsapp_login)
  }, [data])

  const save = async () => {
    setProblem("")
    setSaved(false)
    try {
      const body = Object.fromEntries(
        NUMBERS.map(([name]) => [name, numbers[name]?.trim() ? Number(numbers[name]) : null]),
      )
      await api("/login-codes", { body: { ...body, whatsapp_login: whatsapp } })
      await reload()
      setSaved(true)
    } catch (failure) {
      setProblem(messageOf(failure))
    }
  }

  return (
    <Container className="flex flex-col gap-y-4 px-6 py-4">
      <Heading>Login codes</Heading>
      <Text size="small" className="text-ui-fg-subtle">
        Customers log in with a 6-digit code. These limits stop robots from asking for thousands of
        codes. A tenth of the daily limit (at most 50) is kept for customers who are already logged
        in or track an order. You get a Telegram alert when the rest is used up.
      </Text>
      {data && (
        <Text>
          Codes asked for today: {data.today.email} of {data.settings.email_per_day} by email,{" "}
          {data.today.whatsapp} of {data.settings.whatsapp_per_day} on WhatsApp.
        </Text>
      )}
      {NUMBERS.map(([name, label, hint]) => (
        <TextField
          key={name}
          label={label}
          hint={hint}
          value={numbers[name] ?? ""}
          onChange={(value: string) => setNumbers((all) => ({ ...all, [name]: value }))}
        />
      ))}
      <div className="flex items-center gap-x-2">
        <Switch id="whatsapp-login" checked={whatsapp} onCheckedChange={setWhatsapp} />
        <Label htmlFor="whatsapp-login">Customers can log in with a WhatsApp code</Label>
      </div>
      {data?.whatsapp === "test inbox" && (
        <Text size="small" className="text-ui-fg-subtle">
          WhatsApp is not connected yet. Switch this on only to try it: the codes go to the test
          inbox, not to a phone.
        </Text>
      )}
      <Problem text={problem || error} />
      <div className="flex items-center gap-x-3">
        <Button size="small" onClick={() => void save()} disabled={!data}>
          Save
        </Button>
        {saved && <Text size="small">Saved.</Text>}
      </div>
    </Container>
  )
}

export const config = defineRouteConfig({ label: "Login codes" })

export default LoginCodesPage
