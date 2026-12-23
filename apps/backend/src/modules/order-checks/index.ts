import { Module } from "@medusajs/framework/utils"

import OrderChecksModuleService from "./service"

export const ORDER_CHECKS_MODULE = "orderChecks"

export default Module(ORDER_CHECKS_MODULE, { service: OrderChecksModuleService })
