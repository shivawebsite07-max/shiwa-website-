import { Module } from "@medusajs/framework/utils"

import LoginsModuleService from "./service"

export const LOGINS_MODULE = "logins"

export default Module(LOGINS_MODULE, { service: LoginsModuleService })
