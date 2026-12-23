/** The email or mobile number a customer logs in with. Changing it needs a code: that screen comes in Phase 13. */
const LoginContact = ({ label, value }: { label: string; value?: string | null }) => (
  <div className="text-small-regular flex flex-col">
    <span className="uppercase text-ui-fg-base">{label}</span>
    <span className="font-semibold">{value || "Not added"}</span>
  </div>
)

export default LoginContact
