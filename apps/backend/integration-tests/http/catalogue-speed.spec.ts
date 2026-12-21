/// <reference types="jest" />
/** Speed with 2,000 products, over HTTP (Task 3.5: p95 under 300 ms; Task 3.6: suggest p95 under 150 ms). */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import {
  CATEGORY_TREE,
  COLOURS,
  FINISHES,
  OCCASIONS,
  STONES,
  STYLES,
} from "../../src/lib/catalogue"
import { sqlFrom, type Sql } from "../../src/lib/db"
import { saveProduct, seedShop, sheetProduct } from "../helpers/shop"

// Every request comes from another visitor, so the search limits don't slow anything down
process.env.TRUSTED_IP_HEADER = "x-test-ip"
jest.setTimeout(180 * 1000)

const PRODUCTS = 2000
const ROUNDS = 12

/** 2,000 different pieces with 3 sizes each, written straight into the index: saving them one by one takes long. */
async function fillIndex(sql: Sql, channelId: string): Promise<void> {
  const pick = (list: readonly string[], step: number) =>
    `(array[${list.map((v) => `'${v.replace(/'/g, "''")}'`).join(",")}])[1 + (n * ${step}) % ${list.length}]`
  await sql(
    `insert into catalogue_product (product_id, product_code, code_number, handle, name, sales_channel_ids,
       category_ids, styles, occasions, finish, stones, colours, country_code, country_name, anti_tarnish,
       is_bestseller, featured_rank, stock_buffer, images, price_paise, max_price_paise, mrp_paise,
       prior_price_paise, on_sale, discount_bp, sales_count, created_at)
     select 'prod_speed' || n, 'SJ-NS-' || lpad((n + 1000)::text, 4, '0'), lpad((n + 1000)::text, 4, '0'), 'speed-' || n,
       ${pick(STYLES, 1)} || ' ' || ${pick(STONES, 3)} || ' piece ' || n, array[?],
       (select array[c.id, c.parent_category_id] from product_category c where c.parent_category_id is not null
        order by c.id offset n % 30 limit 1),
       array[${pick(STYLES, 1)}], array[${pick(OCCASIONS, 1)}], ${pick(FINISHES, 1)},
       array[${pick(STONES, 3)}], array[${pick(COLOURS, 1)}, ${pick(COLOURS, 7)}],
       case when n % 9 = 0 then 'CN' else 'IN' end, case when n % 9 = 0 then 'China' else 'India' end,
       n % 5 = 0, n % 20 = 0, case when n < 10 then n end, 0, array['a.jpg', 'b.jpg'],
       10000 + n * 100, 10000 + n * 100, 15000 + n * 120, 10000 + n * 100, n % 6 = 0, (n * 37) % 6000, n % 50,
       now() - make_interval(hours => n)
     from generate_series(1, ${PRODUCTS}) n`,
    [channelId],
  )
  await sql(
    `insert into inventory_item (id, sku) select 'iitem_speed' || n || '_' || s, 'SPEED-' || n || '-' || s
     from generate_series(1, ${PRODUCTS}) n, generate_series(1, 3) s`,
  )
  await sql(
    `insert into inventory_level (id, inventory_item_id, location_id, stocked_quantity, reserved_quantity,
       raw_stocked_quantity, raw_reserved_quantity)
     select 'ilev_' || i.id, i.id, l.id, abs(hashtext(i.id)) % 6, 0,
       jsonb_build_object('value', (abs(hashtext(i.id)) % 6)::text, 'precision', 20), '{"value": "0", "precision": 20}'
     from inventory_item i, stock_location l where i.id like 'iitem_speed%'`,
  )
  await sql(
    `insert into catalogue_variant (variant_id, product_id, inventory_item_id, sku, size, rank, manage_inventory,
       price_paise, mrp_paise, on_sale)
     select 'variant_speed' || n || '_' || s, 'prod_speed' || n, 'iitem_speed' || n || '_' || s,
       'SPEED-' || n || '-' || s, (array['2.4', '2.6', '2.8'])[s], s, true, 10000 + n * 100, 15000 + n * 120, false
     from generate_series(1, ${PRODUCTS}) n, generate_series(1, 3) s`,
  )
  await sql(
    `insert into search_document (product_id, name, document, fuzzy_text)
     select product_id, name, setweight(to_tsvector('english', name), 'A') ||
       setweight(to_tsvector('english', 'necklace set haar brass ' || colours[1] || ' ' || finish), 'B'),
       lower(name || ' necklace haar ' || colours[1])
     from catalogue_product where product_id like 'prod_speed%'`,
  )
  await sql(
    "analyze catalogue_product, catalogue_variant, search_document, inventory_level, inventory_item",
  )
}

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    it("answers fast enough with 2,000 products", async () => {
      const container = getContainer()
      const { key, channelId } = await seedShop(container)
      await saveProduct(container, sheetProduct("SJ-NS-0001"))
      await fillIndex(sqlFrom(container), channelId)

      let visitor = 0
      const p95 = async (paths: string[]) => {
        const times: number[] = []
        for (let round = 0; round < ROUNDS; round++) {
          for (const path of paths) {
            visitor++
            const start = performance.now()
            await api.get(path, {
              headers: {
                "x-publishable-api-key": key,
                "x-test-ip": `10.3.${visitor >> 8}.${visitor & 255}`,
              },
            })
            // The first round fills caches and connections, as any running shop has done long ago
            if (round > 0) times.push(performance.now() - start)
          }
        }
        times.sort((a, b) => a - b)
        return Math.round(times[Math.floor(times.length * 0.95)] as number)
      }
      const text = encodeURIComponent
      const list = "/store/catalog/products"
      const { data } = await api.get(`${list}?limit=48`, {
        headers: { "x-publishable-api-key": key },
      })
      expect(data.count).toBe(PRODUCTS + 1)

      const listing = await p95([
        `${list}?limit=24`,
        `${list}?limit=48&offset=960&sort=price_asc`,
        `${list}?category=${CATEGORY_TREE[0]?.handle}&sort=bestselling`,
        `${list}?colour=Red&colour=Green&stones=Kundan&in_stock=true&sort=newest`,
        `${list}?collection=sale&min_price=50000&max_price=150000&min_discount=10`,
        `${list}?size=2.6&in_stock=true&style=${text("South Indian / temple")}&sort=biggest_discount`,
      ])
      const search = await p95([
        "/store/search?q=kundan",
        "/store/search?q=necklce+red",
        "/store/search?q=kundann",
      ])
      const suggest = await p95(
        ["ku", "kundan pi", "neckl", "haar red", "templ", "kundann", "1042"].map(
          (q) => `/store/search/suggest?q=${text(q)}`,
        ),
      )
      process.stderr.write(
        `\nSPEED p95 with ${PRODUCTS} products: listing ${listing} ms, search ${search} ms, suggest ${suggest} ms\n`,
      )
      expect(listing).toBeLessThan(300)
      expect(search).toBeLessThan(300)
      expect(suggest).toBeLessThan(150)
    })
  },
})
