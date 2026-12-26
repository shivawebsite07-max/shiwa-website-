import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Button, Container, Heading, Table, Text } from "@medusajs/ui"
import { useState } from "react"

import { api, messageOf, showTime, useLoad } from "../../lib/api"
import { Problem, TextField } from "../../lib/fields"

type Redirect = {
  id: string
  from_path: string
  to_path: string
  created_by: string
  created_at: string
}

const PER_PAGE = 50

/** Old addresses that lead to a new page (Task 3.2, T26). Renaming a product or category adds one by itself. */
const RedirectsPage = () => {
  const [search, setSearch] = useState("")
  const [offset, setOffset] = useState(0)
  const { data, error, reload } = useLoad<{ redirects: Redirect[]; count: number }>(
    `/redirects?limit=${PER_PAGE}&offset=${offset}&q=${encodeURIComponent(search.trim())}`,
  )
  const count = data?.count ?? 0
  const shown = data?.redirects.length ?? 0
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  const [problem, setProblem] = useState("")
  const change = async (work: () => Promise<unknown>) => {
    setProblem("")
    try {
      await work()
      await reload()
    } catch (failure) {
      setProblem(messageOf(failure))
    }
  }
  return (
    <Container className="divide-y p-0">
      <div className="flex flex-col gap-y-4 px-6 py-4">
        <Heading>Redirects</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          When you rename a product or category, its old address is added here by itself. Add one by
          hand only for a page that is really gone, for example a link you printed earlier.
        </Text>
        <div className="flex items-end gap-x-2">
          <TextField label="Old address" hint="/old-page/" value={from} onChange={setFrom} />
          <TextField label="New address" hint="/necklace-sets/" value={to} onChange={setTo} />
          <Button
            size="small"
            onClick={() =>
              change(async () => {
                await api("/redirects", { body: { from_path: from, to_path: to } })
                setFrom("")
                setTo("")
              })
            }
          >
            Add
          </Button>
        </div>
        <Problem text={problem || error} />
        <TextField
          label="Search"
          hint="A part of an old or a new address"
          value={search}
          onChange={(text) => {
            setSearch(text)
            setOffset(0)
          }}
        />
      </div>
      <Table>
        <Table.Body>
          {data?.redirects.map((row) => (
            <Table.Row key={row.id}>
              <Table.Cell>{row.from_path}</Table.Cell>
              <Table.Cell>→ {row.to_path}</Table.Cell>
              <Table.Cell>{showTime(row.created_at)}</Table.Cell>
              <Table.Cell>
                <Button
                  size="small"
                  variant="transparent"
                  onClick={() => change(() => api(`/redirects/${row.id}`, { method: "DELETE" }))}
                >
                  Delete
                </Button>
              </Table.Cell>
            </Table.Row>
          ))}
        </Table.Body>
      </Table>
      <div className="flex items-center justify-between px-6 py-4">
        <Text size="small" className="text-ui-fg-subtle">
          {shown ? `${offset + 1} to ${offset + shown} of ${count}` : "No redirects here."}
        </Text>
        <div className="flex gap-x-2">
          <Button
            size="small"
            variant="secondary"
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - PER_PAGE))}
          >
            Newer
          </Button>
          <Button
            size="small"
            variant="secondary"
            disabled={offset + shown >= count}
            onClick={() => setOffset(offset + PER_PAGE)}
          >
            Older
          </Button>
        </div>
      </div>
    </Container>
  )
}

export const config = defineRouteConfig({ label: "Redirects" })

export default RedirectsPage
