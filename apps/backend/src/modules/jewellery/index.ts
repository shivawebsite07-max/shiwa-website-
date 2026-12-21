import { Module } from "@medusajs/framework/utils"

import JewelleryModuleService from "./service"

export const JEWELLERY_MODULE = "jewellery"

export default Module(JEWELLERY_MODULE, { service: JewelleryModuleService })
