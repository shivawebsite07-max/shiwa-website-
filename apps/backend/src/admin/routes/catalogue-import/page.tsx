import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Badge, Button, Container, Heading, Table, Text } from "@medusajs/ui"
import { useEffect, useRef, useState } from "react"

import { api, messageOf, showTime, useLoad } from "../../lib/api"
import { Field, Problem, TickField } from "../../lib/fields"

type Job = {
  id: string
  status: "uploaded" | "checking" | "ready" | "queued" | "running" | "done" | "failed" | "cancelled"
  file_name: string
  publish: boolean
  total: number
  processed: number
  error: string | null
  created_at: string
  summary: {
    create: number
    update: number
    unchanged: number
    error: number
    warnings: number
    unused_photos: string[]
    results?: Record<string, number>
  } | null
}
type Row = {
  id: string
  row_number: number
  product_code: string | null
  name: string | null
  action: string
  result: string
  errors: string[]
  warnings: string[]
  changes: string[]
}

const WORDS: Record<Job["status"], string> = {
  uploaded: "Waiting to be checked",
  checking: "Checking the sheet and photos…",
  ready: "Checked. Nothing has been changed yet.",
  queued: "Waiting to start",
  running: "Importing…",
  done: "Finished",
  failed: "Stopped",
  cancelled: "Cancelled",
}
const BUSY = ["uploaded", "checking", "queued", "running"]
const COLOUR: Record<string, "green" | "blue" | "grey" | "red" | "orange"> = {
  create: "green",
  created: "green",
  update: "blue",
  updated: "blue",
  error: "red",
  failed: "red",
  skipped: "orange",
}

/** Import catalogue (Task 3.3, AD-01): upload, read the report, then confirm. */
const ImportPage = () => {
  const { data, error, reload } = useLoad<{ imports: Job[] }>("/catalogue/imports")
  const [openId, setOpenId] = useState("")
  return (
    <div className="flex flex-col gap-y-3">
      <Upload
        onStarted={(id) => {
          setOpenId(id)
          void reload()
        }}
      />
      {openId ? <Report key={openId} id={openId} onChange={reload} /> : null}
      <Container className="divide-y p-0">
        <Heading level="h2" className="px-6 py-4">
          Last imports
        </Heading>
        <Problem text={error} />
        <Table>
          <Table.Body>
            {data?.imports.map((job) => (
              <Table.Row key={job.id} className="cursor-pointer" onClick={() => setOpenId(job.id)}>
                <Table.Cell>
                  <button type="button" className="underline">
                    {job.file_name}
                  </button>
                </Table.Cell>
                <Table.Cell>{showTime(job.created_at)}</Table.Cell>
                <Table.Cell>{WORDS[job.status]}</Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      </Container>
    </div>
  )
}

function Upload({ onStarted }: { onStarted: (id: string) => void }) {
  const sheet = useRef<HTMLInputElement>(null)
  const photos = useRef<HTMLInputElement>(null)
  const [incoming, setIncoming] = useState(false)
  const [publish, setPublish] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState("")

  const send = async () => {
    setBusy(true)
    setProblem("")
    try {
      const body = new FormData()
      body.append("image_source", incoming ? "incoming" : "zip")
      body.append("publish", String(publish))
      const sheetFile = sheet.current?.files?.[0]
      const photoFile = photos.current?.files?.[0]
      if (sheetFile) body.append("sheet", sheetFile)
      if (photoFile && !incoming) body.append("photos", photoFile)
      const { id } = await api<{ id: string }>("/catalogue/imports", { body })
      onStarted(id)
    } catch (failure) {
      setProblem(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Container className="flex flex-col gap-y-4">
      <div className="flex items-center justify-between">
        <Heading>Import catalogue</Heading>
        <Button asChild variant="secondary" size="small">
          <a href="/admin/catalogue/export">Export all products (CSV)</a>
        </Button>
      </div>
      <Text size="small" className="text-ui-fg-subtle">
        First the sheet is only checked, and you see what would change. Nothing in the shop changes
        until you confirm. The stock numbers in the sheet replace the ones in the shop, so export a
        fresh sheet before you edit it.
      </Text>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Field label="Product sheet (CSV UTF-8)">
          <input ref={sheet} type="file" accept=".csv,text/csv" />
        </Field>
        {incoming ? null : (
          <Field
            label="Photos (ZIP)"
            hint="Named by code: SJ-NS-0142_01.jpg. Up to 100 MB on the live site."
          >
            <input ref={photos} type="file" accept=".zip,application/zip" />
          </Field>
        )}
      </div>
      <TickField
        label="The photos are already in the storage folder “incoming”"
        checked={incoming}
        onChange={setIncoming}
      />
      <TickField
        label="Show the products in the shop straight away (otherwise new ones are drafts)"
        checked={publish}
        onChange={setPublish}
      />
      <Problem text={problem} />
      <div>
        <Button size="small" isLoading={busy} onClick={send}>
          Upload and check
        </Button>
      </div>
    </Container>
  )
}

function Report({ id, onChange }: { id: string; onChange: () => Promise<void> }) {
  const { data, error, reload } = useLoad<{ import: Job; rows: Row[] }>(`/catalogue/imports/${id}`)
  const [problem, setProblem] = useState("")
  const job = data?.import
  const busy = job ? BUSY.includes(job.status) : false
  useEffect(() => {
    if (!busy) return
    const timer = setInterval(() => void reload(), 2000)
    return () => clearInterval(timer)
  }, [busy, reload])
  const status = job?.status
  useEffect(() => {
    if (status) void onChange()
    // Only when the status changes, not on every new `onChange` function
  }, [status])

  const act = async (what: "confirm" | "cancel") => {
    setProblem("")
    try {
      await api(`/catalogue/imports/${id}/${what}`, { body: {} })
      await reload()
    } catch (failure) {
      setProblem(messageOf(failure))
    }
  }
  if (!job) return <Problem text={error} />
  const { summary } = job
  const toSave = summary ? summary.create + summary.update : 0
  const finished = job.status === "done" || job.status === "cancelled"
  return (
    <Container className="divide-y p-0">
      <div className="flex flex-col gap-y-2 px-6 py-4">
        <Heading level="h2">{job.file_name}</Heading>
        <Text aria-live="polite">
          {WORDS[job.status]}
          {job.status === "running" ? ` ${job.processed} of ${job.total}` : ""}
        </Text>
        <Problem text={job.error ?? ""} />
        {summary ? (
          <Text>
            Create {summary.create}, update {summary.update}, unchanged {summary.unchanged}, with
            errors {summary.error}, warnings {summary.warnings}.
          </Text>
        ) : null}
        {summary?.results ? (
          <Text>
            Result:{" "}
            {Object.entries(summary.results)
              .map(([name, count]) => `${name} ${count}`)
              .join(", ")}
          </Text>
        ) : null}
        {summary?.unused_photos.length ? (
          <Text size="small">Photos no row uses: {summary.unused_photos.join(", ")}</Text>
        ) : null}
        <Problem text={problem || error} />
        <div className="flex gap-x-2">
          {job.status === "ready" && toSave > 0 ? (
            <Button size="small" onClick={() => act("confirm")}>
              Import {toSave} products
              {summary?.error ? ` (leave out ${summary.error} with errors)` : ""}
            </Button>
          ) : null}
          {["ready", "queued", "running"].includes(job.status) ? (
            <Button size="small" variant="secondary" onClick={() => act("cancel")}>
              {job.status === "running" ? "Stop (saved products stay)" : "Cancel"}
            </Button>
          ) : null}
        </div>
      </div>
      <Table>
        <Table.Header>
          <Table.Row>
            {["Row", "Code", "Name", "What", "Notes"].map((title) => (
              <Table.HeaderCell key={title}>{title}</Table.HeaderCell>
            ))}
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {data?.rows.map((row) => {
            const state = finished || row.result !== "pending" ? row.result : row.action
            const shown = job.status === "ready" ? row.action : state
            return (
              <Table.Row key={row.id}>
                <Table.Cell>{row.row_number}</Table.Cell>
                <Table.Cell>{row.product_code}</Table.Cell>
                <Table.Cell>{row.name}</Table.Cell>
                <Table.Cell>
                  <Badge size="2xsmall" color={COLOUR[shown] ?? "grey"}>
                    {shown}
                  </Badge>
                </Table.Cell>
                <Table.Cell className="whitespace-normal py-2">
                  <Problem text={row.errors.join("\n")} />
                  {[...row.changes, ...row.warnings.map((w) => `⚠ ${w}`)].map((note) => (
                    <p key={note} className="txt-small">
                      {note}
                    </p>
                  ))}
                </Table.Cell>
              </Table.Row>
            )
          })}
        </Table.Body>
      </Table>
    </Container>
  )
}

export const config = defineRouteConfig({ label: "Import catalogue" })

export default ImportPage
