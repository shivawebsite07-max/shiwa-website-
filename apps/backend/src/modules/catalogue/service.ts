import { MedusaService } from "@medusajs/framework/utils"

import ImportJob from "./models/import-job"
import ImportRow from "./models/import-row"
import PriceHistory from "./models/price-history"
import SearchLog from "./models/search-log"
import SearchSynonym from "./models/search-synonym"
import ShopCollection from "./models/shop-collection"

/**
 * Owns the catalogue tables: price history, collections, synonyms, search log and import jobs, plus the listing
 * index and search documents (plain SQL tables, see the migration). The SQL that joins them with Medusa's own
 * tables is in src/catalogue/ (docs/adr/0008).
 */
class CatalogueModuleService extends MedusaService({
  PriceHistory,
  ShopCollection,
  SearchSynonym,
  SearchLog,
  ImportJob,
  ImportRow,
}) {}

export default CatalogueModuleService
