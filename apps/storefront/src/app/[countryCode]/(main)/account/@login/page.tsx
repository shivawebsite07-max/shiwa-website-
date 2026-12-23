import { Metadata } from "next"

import { loginMethods } from "@lib/data/login"
import LoginTemplate from "@modules/account/templates/login-template"

export const metadata: Metadata = {
  title: "Log in",
  description: "Log in to your Shiva Jewel account.",
}

export default async function Login() {
  return <LoginTemplate methods={await loginMethods()} />
}
