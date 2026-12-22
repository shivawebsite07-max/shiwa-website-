import { MedusaService } from "@medusajs/framework/utils"

import PincodeImport from "./models/pincode-import"
import PincodeOffice from "./models/pincode-office"

/** Owns the tables. Loading and looking up are plain SQL in src/pincodes (over 150,000 rows, one transaction). */
class PincodesModuleService extends MedusaService({ PincodeOffice, PincodeImport }) {}

export default PincodesModuleService
