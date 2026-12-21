/// <reference types="jest" />
/** Search (Task 3.6; SR-01..SR-06, T01, T02). */
import type { MedusaContainer } from "@medusajs/framework/types"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { sqlFrom } from "../../src/lib/db"
import { adminHeaders, eventually, saveProduct, seedShop, sheetProduct } from "../helpers/shop"

process.env.TRUSTED_IP_HEADER = "x-test-ip"
jest.setTimeout(180 * 1000)
const quiet = { validateStatus: () => true }

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let container: MedusaContainer
    let options: { headers: Record<string, string>; validateStatus: () => boolean }
    let visitor = 0

    beforeEach(async () => {
      container = getContainer()
      const { key } = await seedShop(container)
      // Every test is another visitor, so the limits of one don't touch the next
      options = {
        headers: { "x-publishable-api-key": key, "x-test-ip": `10.0.0.${++visitor}` },
        ...quiet,
      }
      const pieces = [
        sheetProduct("SJ-KD-0142", {
          name: "Rajwadi Kada Pair",
          category: "Bangles & Kadas",
          subCategory: "Rajwadi kadas",
          description: "Heavy pair for weddings.",
        }),
        sheetProduct("SJ-NS-0142", { name: "Polki Rani Set", styles: ["Kundan-Polki"] }),
        sheetProduct("SJ-NS-0007", {
          name: "Kundan Choker",
          subCategory: "Short & choker sets",
          styles: ["Kundan-Polki"],
          colours: ["Green"],
        }),
        sheetProduct("SJ-ER-0003", {
          name: "Temple Jhumka",
          category: "Earrings",
          subCategory: "Jhumkas",
          returnable: false,
          stones: ["Pearls"],
        }),
        sheetProduct("SJ-RG-0009", {
          name: "Solitaire Ring",
          category: "Rings",
          subCategory: "Diamond-look / AD rings",
          stones: ["Moissanite"],
          sizes: [{ size: "Adjustable", stock: 0 }],
        }),
        sheetProduct("SJ-PD-0011", {
          name: "Moissanite Pendant",
          category: "Chains & Pendants",
          subCategory: "Diamond-look pendants",
          stones: ["Moissanite"],
        }),
        sheetProduct("SJ-MS-0005", {
          name: "Short Mangalsutra",
          category: "Mangalsutra",
          subCategory: "Short",
          returnable: false,
          stones: ["AD / CZ"],
        }),
      ]
      for (const piece of pieces) await saveProduct(container, piece)
    })

    const search = async (q: string) => {
      const { data, status } = await api.get(`/store/search?q=${encodeURIComponent(q)}`, options)
      return {
        status,
        data,
        codes: (data.products ?? []).map((p: { code: string }) => p.code.slice(3)) as string[],
      }
    }

    it("T01: a product code opens the product, however it is typed", async () => {
      for (const q of ["SJ-NS-0007", "sj-ns-0007", "SJ NS 0007", "sjns0007", "0007", " 0007 "]) {
        const { data } = await search(q)
        expect([q, data.redirect]).toEqual([
          q,
          expect.objectContaining({
            code: "SJ-NS-0007",
            handle: "kundan-choker-sj-ns-0007",
            path: "/product/kundan-choker-sj-ns-0007/",
          }),
        ])
      }
      // Two pieces have number 0142: the visitor sees those two
      const both = await search("0142")
      expect(both.data.redirect).toBeNull()
      expect([...both.codes].sort()).toEqual(["KD-0142", "NS-0142"])
      expect((await search("SJ-NS-9999")).data).toMatchObject({ redirect: null })
    })

    it("T02: Hinglish words and common misspellings find the right pieces", async () => {
      const cases: [query: string, mustFind: string][] = [
        ["kde", "KD-0142"],
        ["kada", "KD-0142"],
        ["kade", "KD-0142"],
        ["kadaa", "KD-0142"],
        ["mojonight", "PD-0011"],
        ["mozonite", "PD-0011"],
        ["moissanite ring", "RG-0009"],
        ["jhumki", "ER-0003"],
        ["jhumke", "ER-0003"],
        ["mangal sutra", "MS-0005"],
        ["mangalsutr", "MS-0005"],
        ["haar", "NS-0142"],
        ["neckless", "NS-0142"],
        ["necklce", "NS-0142"],
        ["pandant", "PD-0011"],
        ["pendent", "PD-0011"],
        ["chokar", "NS-0007"],
        ["rajwada", "KD-0142"],
        ["rajwari", "KD-0142"],
        ["kundun", "NS-0007"],
        ["polky", "NS-0142"],
        ["bangal", "KD-0142"],
        ["chudi", "KD-0142"],
        ["choodi", "KD-0142"],
        ["american diamond", "MS-0005"],
        ["cz", "MS-0005"],
        ["AD", "MS-0005"],
        // Not in the list of synonyms: found by similar spelling
        ["solitare", "RG-0009"],
        ["tempel jhumka", "ER-0003"],
        ["kundan chokker", "NS-0007"],
        ["mangalsootra", "MS-0005"],
        ["green choker", "NS-0007"],
      ]
      const missed: string[] = []
      for (const [query, mustFind] of cases) {
        // Straight to the provider would skip the route; the visitor changes so the limit is not reached
        options.headers["x-test-ip"] = `10.1.0.${++visitor}`
        const { codes } = await search(query)
        if (!codes.includes(mustFind)) missed.push(`${query}: ${codes.join(",") || "nothing"}`)
      }
      expect(missed).toEqual([])
      expect((await search("red choker")).codes).toEqual([]) // the choker is green
      expect((await search("motorcycle")).codes).toEqual([])
    })

    it("lists pieces in stock first, then the best match", async () => {
      const both = await search("moissanite")
      expect(both.codes).toEqual(["PD-0011", "RG-0009"])
      expect(both.data.products[0]).toMatchObject({
        price: 150_000,
        mrp: 200_000,
        prior_price_30d: 150_000,
      })
      // The name counts more than the style
      expect((await search("polki")).codes[0]).toBe("NS-0142")
      expect((await search("kundan")).codes[0]).toBe("NS-0007")
    })

    it("treats anything typed as plain words", async () => {
      const products = "select count(*)::int as n from product"
      const before = await sqlFrom(container)(products)
      for (const q of [
        "'; drop table product; --",
        "kada' OR '1'='1",
        "kada:* | !ring & (",
        "\\",
        "%_%",
        "<script>alert(1)</script>",
        "kada <-> pair",
        "???",
        "\u0000kada",
        "क".repeat(150),
      ]) {
        const { status } = await search(q)
        expect([q, status]).toEqual([q, 200])
      }
      expect(await sqlFrom(container)(products)).toEqual(before)
      expect((await search("x".repeat(201))).status).toBe(400)
      expect((await api.get("/store/search?q=a&evil=1", options)).status).toBe(400)
    })

    it("suggests products and categories while typing, and limits robots", async () => {
      const suggest = (q: string) =>
        api.get(`/store/search/suggest?q=${encodeURIComponent(q)}`, options)
      const jhu = (await suggest("jhu")).data
      expect(jhu.products).toEqual([
        expect.objectContaining({
          code: "SJ-ER-0003",
          name: "Temple Jhumka",
          price: 150_000,
          image: null,
        }),
      ])
      expect(jhu.categories).toEqual([
        { name: "Jhumkas", handle: "jhumkas", path: "/earrings/jhumkas/" },
      ])
      expect((await suggest("kade")).data.categories[0].path).toContain("/bangles-kadas/")
      expect((await suggest("0142")).data.products).toHaveLength(2)
      expect((await suggest("j")).status).toBe(400)
      // Another visitor: exactly 120 suggestions a minute, and searches are counted apart
      options.headers["x-test-ip"] = "10.2.0.9"
      const answers = []
      for (let i = 0; i < 121; i++) answers.push(await suggest("jhu"))
      expect(answers.slice(0, 120).every((a) => a.status === 200)).toBe(true)
      const limited = answers[120]
      expect(limited?.status).toBe(429)
      expect((await search("jhumka")).status).toBe(200)
      expect(limited?.headers["retry-after"]).toMatch(/^\d+$/)
      expect(limited?.headers["cache-control"]).toBe("no-store")
      options.headers["x-test-ip"] = "10.2.0.1"
      expect((await suggest("jhu")).status).toBe(200)
    })

    it("counts searches without personal data, and shows popular and failed ones", async () => {
      const admin = await adminHeaders(container)
      const sql = sqlFrom(container)
      const { data } = await search("Kada!")
      expect(data.search_id).toMatch(/^slog_/)
      await api.post(
        "/store/search/clicks",
        { search_id: data.search_id, product_id: data.products[0].id },
        options,
      )
      expect((await search("9810012345")).data.search_id).toBeNull()
      expect((await search("asha@example.com")).data.search_id).toBeNull()
      await search("nose pin")
      const rows = await sql(
        "select query, results_count, clicked_product_id, session_hash from search_log order by query",
      )
      expect(rows).toEqual([
        {
          query: "kada",
          results_count: 1,
          clicked_product_id: data.products[0].id,
          session_hash: expect.stringMatching(/^[0-9a-f]{16,}$/),
        },
        {
          query: "nose pin",
          results_count: 0,
          clicked_product_id: null,
          session_hash: expect.any(String),
        },
      ])
      expect(JSON.stringify(rows)).not.toContain("10.0.0.")

      // One visitor can't make a word popular; several can
      const popular = async () => (await api.get("/store/search/popular", options)).data.searches
      expect(await popular()).toEqual([])
      await sql(
        `insert into search_log (id, query, results_count, session_hash, created_at)
         select 'slog_' || n, q, r, 'visitor' || n, now() - interval '2 days'
         from generate_series(1, 10) n, (values ('kada', 1), ('nath', 0)) v(q, r) where (n % 2 = 0) = (q = 'kada')`,
      )
      expect(await popular()).toEqual(["kada"])

      const report = (await api.get("/admin/search-report?days=30", { ...admin, ...quiet })).data
      expect(report.top[0]).toEqual({ query: "kada", searches: 6, visitors: 6, clicks: 1 })
      expect(report.zero_results.map((r: { query: string }) => r.query)).toEqual([
        "nath",
        "nose pin",
      ])
      expect((await api.get("/admin/search-report", quiet)).status).toBe(401)
    })

    it("uses a synonym the owner adds, and forgets one that is switched off", async () => {
      const admin = { ...(await adminHeaders(container)), ...quiet }
      expect((await search("bichhiya")).codes).toEqual([])
      const added = await api.post(
        "/admin/search-synonyms",
        { terms: ["Bichhiya", "Solitaire ring"] },
        { headers: admin.headers, ...quiet },
      )
      expect(added.status).toBe(201)
      await eventually(async () => expect((await search("bichhiya")).codes).toEqual(["RG-0009"]))
      const url = `/admin/search-synonyms/${added.data.synonym.id}`
      const off = { terms: ["Bichhiya", "Solitaire ring"], is_active: false }
      expect((await api.post(url, off, { headers: admin.headers, ...quiet })).status).toBe(200)
      // The documents are rebuilt in the background, like when a word is added
      await eventually(async () => expect((await search("bichhiya")).codes).toEqual([]))
      const alone = await api.post(
        "/admin/search-synonyms",
        { terms: ["one"] },
        { headers: admin.headers, ...quiet },
      )
      expect(alone.status).toBe(400)
      expect((await api.delete(url, { headers: admin.headers, ...quiet })).status).toBe(200)
    })
  },
})
