import type { LoginMethods } from "@lib/data/login"
import Login from "@modules/account/components/login"

const LoginTemplate = ({ methods }: { methods: LoginMethods }) => (
  <div className="w-full flex justify-start px-8 py-8">
    <Login methods={methods} />
  </div>
)

export default LoginTemplate
