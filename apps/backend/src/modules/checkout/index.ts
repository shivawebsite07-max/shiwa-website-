import { Module } from "@medusajs/framework/utils"

import CheckoutModuleService from "./service"

export const CHECKOUT_MODULE = "checkoutExtras"

export default Module(CHECKOUT_MODULE, { service: CheckoutModuleService })
