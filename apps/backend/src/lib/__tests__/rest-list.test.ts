import { describe, expect, it } from "vitest"

import { RestList } from "../rest-list"

const minute = 60_000

describe("things that fail again and again", () => {
  it("are tried twice more at once, then less and less often, at most once an hour", () => {
    const list = new RestList()
    list.failedAgain("a", 0)
    list.failedAgain("a", 0)
    expect(list.resting(0)).toEqual([])
    const rests = Array.from({ length: 9 }, () => {
      list.failedAgain("a", 0)
      let minutes = 0
      while (list.resting(minutes * minute).length > 0) minutes += 1
      return minutes
    })
    expect(rests).toEqual([1, 2, 4, 8, 16, 32, 60, 60, 60])
  })

  it("don't hold up others, and begin anew once they have worked", () => {
    const list = new RestList()
    for (let tries = 0; tries < 5; tries += 1) list.failedAgain("a", 0)
    list.failedAgain("b", 0)
    expect(list.resting(minute)).toEqual(["a"])
    list.done("a")
    list.failedAgain("a", 0)
    expect(list.resting(0)).toEqual([])
  })
})
