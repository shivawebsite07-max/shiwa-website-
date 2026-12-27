import { fromBuffer, type Entry } from "yauzl"

/** What is in a ZIP: name → bytes. Read by another program than the one that wrote it */
export const unzip = (bytes: Buffer): Promise<Map<string, Buffer>> =>
  new Promise((done, fail) => {
    const files = new Map<string, Buffer>()
    fromBuffer(bytes, { lazyEntries: true, strictFileNames: true }, (error, zip) => {
      if (error || !zip) return fail(error)
      zip.on("error", fail)
      zip.on("end", () => done(files))
      zip.on("entry", (entry: Entry) => {
        zip.openReadStream(entry, (problem, stream) => {
          if (problem || !stream) return fail(problem)
          const parts: Buffer[] = []
          stream.on("error", fail)
          stream.on("data", (part: Buffer) => parts.push(part))
          stream.on("end", () => {
            files.set(entry.fileName, Buffer.concat(parts))
            zip.readEntry()
          })
        })
      })
      zip.readEntry()
    })
  })
