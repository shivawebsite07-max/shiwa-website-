import { afterAll, afterEach, beforeAll } from "vitest"
import { mswServer } from "../helpers/msw"

beforeAll(() => mswServer.listen({ onUnhandledFrame: "error" }))
afterEach(() => mswServer.resetHandlers())
afterAll(() => mswServer.close())
