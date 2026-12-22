import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Button, Container, Heading, Table, Text } from "@medusajs/ui"
import { useState } from "react"

import { api, messageOf, showTime, useLoad } from "../../lib/api"
import { Problem, TextField, TickField } from "../../lib/fields"

type Report = {
  top: { query: string; searches: number; visitors: number; clicks: number }[]
  zero_results: { query: string; searches: number; visitors: number; last_searched: string }[]
}
type Synonym = { id: string; label: string; terms: string[]; is_active: boolean }

/** What visitors search for, and which words mean the same (Task 3.6; SR-03, SR-05, SR-06). */
const SearchPage = () => {
  const report = useLoad<Report>("/search-report?days=30")
  const words = useLoad<{ synonyms: Synonym[] }>("/search-synonyms")
  const [newTerms, setNewTerms] = useState("")
  const [problem, setProblem] = useState("")

  const change = async (work: () => Promise<unknown>) => {
    setProblem("")
    try {
      await work()
      await words.reload()
    } catch (failure) {
      setProblem(messageOf(failure))
    }
  }
  const split = (text: string) => text.split(",")
  const head = (titles: string[]) => (
    <Table.Header>
      <Table.Row>
        {titles.map((title) => (
          <Table.HeaderCell key={title}>{title}</Table.HeaderCell>
        ))}
      </Table.Row>
    </Table.Header>
  )

  return (
    <div className="flex flex-col gap-y-3">
      <Problem text={report.error || words.error || problem} />
      <Container className="divide-y p-0">
        <div className="px-6 py-4">
          <Heading>Searches that found nothing (30 days)</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Either a piece you could stock, or a spelling to add below.
          </Text>
        </div>
        <Table>
          {head(["Search", "Times", "Visitors", "Last"])}
          <Table.Body>
            {report.data?.zero_results.map((row) => (
              <Table.Row key={row.query}>
                <Table.Cell>{row.query}</Table.Cell>
                <Table.Cell>{row.searches}</Table.Cell>
                <Table.Cell>{row.visitors}</Table.Cell>
                <Table.Cell>{showTime(row.last_searched)}</Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      </Container>
      <Container className="divide-y p-0">
        <Heading level="h2" className="px-6 py-4">
          Top searches (30 days)
        </Heading>
        <Table>
          {head(["Search", "Times", "Visitors", "Opened a product"])}
          <Table.Body>
            {report.data?.top.map((row) => (
              <Table.Row key={row.query}>
                <Table.Cell>{row.query}</Table.Cell>
                <Table.Cell>{row.searches}</Table.Cell>
                <Table.Cell>{row.visitors}</Table.Cell>
                <Table.Cell>{row.clicks}</Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      </Container>
      <Container className="flex flex-col gap-y-4">
        <Heading level="h2">Words that mean the same</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          A search for one word of a group finds all of them. Separate the words with commas.
        </Text>
        <div className="flex items-end gap-x-2">
          <div className="grow">
            <TextField label="New group" value={newTerms} onChange={setNewTerms} />
          </div>
          <Button
            size="small"
            onClick={() =>
              change(async () => {
                await api("/search-synonyms", { body: { terms: split(newTerms) } })
                setNewTerms("")
              })
            }
          >
            Add
          </Button>
        </div>
        {words.data?.synonyms.map((group) => (
          <Group
            key={group.id + group.terms.join() + String(group.is_active)}
            group={group}
            onSave={(terms, is_active) =>
              change(() =>
                api(`/search-synonyms/${group.id}`, { body: { terms: split(terms), is_active } }),
              )
            }
            onDelete={() => change(() => api(`/search-synonyms/${group.id}`, { method: "DELETE" }))}
          />
        ))}
      </Container>
    </div>
  )
}

function Group({
  group,
  onSave,
  onDelete,
}: {
  group: Synonym
  onSave: (terms: string, active: boolean) => void
  onDelete: () => void
}) {
  const [terms, setTerms] = useState(group.terms.join(", "))
  const [active, setActive] = useState(group.is_active)
  return (
    <div className="flex items-end gap-x-3">
      <div className="grow">
        <TextField label={group.label} value={terms} onChange={setTerms} />
      </div>
      <TickField label="On" checked={active} onChange={setActive} />
      <Button size="small" variant="secondary" onClick={() => onSave(terms, active)}>
        Save
      </Button>
      <Button size="small" variant="transparent" onClick={onDelete}>
        Delete
      </Button>
    </div>
  )
}

export const config = defineRouteConfig({ label: "Search words" })

export default SearchPage
