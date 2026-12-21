import { createServer, type Server } from "node:net"
import { afterEach, describe, expect, it } from "vitest"

import { readiness, redisPing } from "../health"

describe("readiness", () => {
  it("is ok when every check passes", async () => {
    const ok = async () => undefined
    const { result, errors } = await readiness({ database: ok, redis: ok, migrations: ok })
    expect(result).toEqual({
      status: "ok",
      checks: { database: "ok", redis: "ok", migrations: "ok" },
    })
    expect(errors).toEqual({})
  })

  it("fails when one check fails or is too slow, and keeps the errors for the server log only", async () => {
    const { result, errors } = await readiness(
      {
        database: async () => undefined,
        redis: () => Promise.reject(new Error("ECONNREFUSED 10.0.0.5:6379 password=hunter2")),
        migrations: () => new Promise(() => undefined), // never answers
      },
      50,
    )
    expect(result).toEqual({
      status: "fail",
      checks: { database: "ok", redis: "fail", migrations: "fail" },
    })
    // The public answer has no error text at all
    expect(JSON.stringify(result)).not.toMatch(/ECONNREFUSED|hunter2|timed out/)
    expect((errors.migrations as Error).message).toBe("migrations check timed out")
  })
})

/** A tiny fake Redis that answers each RESP command with the next line from `answers`. */
function fakeRedis(
  answers: string[],
): Promise<{ server: Server; url: string; received: string[] }> {
  const received: string[] = []
  const server = createServer((socket) => {
    socket.on("data", (chunk) => {
      received.push(chunk.toString())
      socket.write(answers.join(""))
    })
  })
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address()
      const port = typeof address === "object" && address ? address.port : 0
      resolve({ server, url: `redis://127.0.0.1:${port}`, received })
    })
  })
}

describe("redisPing", () => {
  let server: Server | undefined
  afterEach(() => server?.close())

  it("resolves on PONG", async () => {
    const fake = await fakeRedis(["+PONG\r\n"])
    server = fake.server
    await expect(redisPing(fake.url)).resolves.toBeUndefined()
    expect(fake.received.join("")).toBe("*1\r\n$4\r\nPING\r\n")
  })

  it("sends AUTH first when the URL has a password", async () => {
    const fake = await fakeRedis(["+OK\r\n", "+PONG\r\n"])
    server = fake.server
    const url = fake.url.replace("redis://", "redis://app:s%40cret@")
    await expect(redisPing(url)).resolves.toBeUndefined()
    expect(fake.received.join("")).toBe(
      "*3\r\n$4\r\nAUTH\r\n$3\r\napp\r\n$6\r\ns@cret\r\n*1\r\n$4\r\nPING\r\n",
    )
  })

  it("rejects when Redis refuses, answers oddly, or doesn't answer", async () => {
    const refused = await fakeRedis(["-WRONGPASS invalid password\r\n"])
    await expect(redisPing(refused.url.replace("//", "//:x@"))).rejects.toThrow(
      "Redis refused the command",
    )
    refused.server.close()

    const odd = await fakeRedis(["+HELLO\r\n"])
    await expect(redisPing(odd.url)).rejects.toThrow("Unexpected answer from Redis")
    odd.server.close()

    const silent = await fakeRedis([])
    await expect(redisPing(silent.url, 50)).rejects.toThrow("Redis did not answer in time")
    silent.server.close()
  })

  it("rejects a closed port and a non-Redis URL", async () => {
    await expect(redisPing("redis://127.0.0.1:1")).rejects.toThrow()
    await expect(redisPing("http://127.0.0.1:6379")).rejects.toThrow("must start with redis://")
  })
})
