import { Module } from "@medusajs/framework/utils"

import PincodesModuleService from "./service"

export const PINCODES_MODULE = "pincodes"

export default Module(PINCODES_MODULE, { service: PincodesModuleService })
