import { Metadata } from "next"

import { retrieveCustomer } from "@lib/data/customer"
import { loginMethods } from "@lib/data/login"
import LoginTemplate from "@modules/account/templates/login-template"

/** Next.js loads this page beside the account too, and its title would win there */
export async function generateMetadata(): Promise<Metadata> {
  if (await retrieveCustomer()) return {}
  return { title: "Log in", description: "Log in to your Shiva Jewel account." }
}

export default async function Login() {
  return <LoginTemplate methods={await loginMethods()} />
}
