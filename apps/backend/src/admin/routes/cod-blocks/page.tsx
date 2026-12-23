import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Button, Container, Heading, Table, Text } from "@medusajs/ui"
import { useState } from "react"

import { api, messageOf, showTime, useLoad } from "../../lib/api"
import { Problem, TextField } from "../../lib/fields"

type Block = {
  id: string
  label: string
  reason: string
  created_at: string
  lifted_at: string | null
}

/** Customers and phone numbers that may not pay in cash (Task 5.4, CO-07). */
const CodBlocksPage = () => {
  const { data, error, reload } = useLoad<{ cod_blocks: Block[] }>("/cod-blocks")
  const [who, setWho] = useState("")
  const [reason, setReason] = useState("")
  const [problem, setProblem] = useState("")
  const [busy, setBusy] = useState(false)
  const change = async (work: () => Promise<unknown>) => {
    setProblem("")
    setBusy(true)
    try {
      await work()
      await reload()
    } catch (failure) {
      setProblem(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }
  const add = async () => {
    await api("/cod-blocks", { body: { who, reason } })
    setWho("")
    setReason("")
  }
  return (
    <Container className="divide-y p-0">
      <div className="flex flex-col gap-y-4 px-6 py-4">
        <Heading>COD blocks</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          These customers can only pay online. They see that cash on delivery isn't available for
          their order, but not why. Customers who refused too many parcels are blocked automatically
          and are not in this list; the number is in Shop settings.
        </Text>
        <div className="flex flex-col gap-4 md:flex-row md:items-end">
          <TextField
            label="Mobile number, or email of an account"
            value={who}
            onChange={setWho}
            disabled={busy}
          />
          <TextField
            label="Reason (only staff see it)"
            value={reason}
            onChange={setReason}
            disabled={busy}
          />
          <Button
            size="small"
            disabled={busy || !who.trim() || !reason.trim()}
            onClick={() => void change(add)}
          >
            Block COD
          </Button>
        </div>
        <Problem text={problem || error} />
        {data?.cod_blocks.length === 0 && <Text size="small">Nobody is blocked.</Text>}
      </div>
      <Table>
        <Table.Body>
          {data?.cod_blocks.map((block) => (
            <Table.Row key={block.id}>
              <Table.Cell>{block.label}</Table.Cell>
              <Table.Cell>{block.reason}</Table.Cell>
              <Table.Cell>Blocked {showTime(block.created_at)}</Table.Cell>
              <Table.Cell>
                {block.lifted_at ? (
                  `Allowed again ${showTime(block.lifted_at)}`
                ) : (
                  <Button
                    size="small"
                    variant="transparent"
                    disabled={busy}
                    onClick={() =>
                      void change(() => api(`/cod-blocks/${block.id}/lift`, { body: {} }))
                    }
                  >
                    Allow COD again
                  </Button>
                )}
              </Table.Cell>
            </Table.Row>
          ))}
        </Table.Body>
      </Table>
    </Container>
  )
}

export const config = defineRouteConfig({ label: "COD blocks" })

export default CodBlocksPage
