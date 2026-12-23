"use client"

import {
  requestLoginCode,
  verifyLoginCode,
  type LoginMethods,
  type LoginState,
} from "@lib/data/login"
import HumanCheck from "@modules/account/components/human-check"
import ErrorMessage from "@modules/checkout/components/error-message"
import { SubmitButton } from "@modules/checkout/components/submit-button"
import Input from "@modules/common/components/input"
import { useActionState } from "react"

/** Plain working login (Task 4.2). The designed screens come in Phase 13. */
const Login = ({ methods }: { methods: LoginMethods }) => {
  const [state, action] = useActionState(
    (current: LoginState, formData: FormData): Promise<LoginState> | LoginState => {
      if (formData.get("step") === "back") return { ...current, step: "contact", error: null }
      return current.step === "code"
        ? verifyLoginCode(current, formData)
        : requestLoginCode(current, formData)
    },
    { step: "contact", contact: "", requestId: "", validMinutes: 0, error: null },
  )
  const label = methods.whatsapp
    ? methods.email
      ? "Email or mobile number"
      : "Mobile number"
    : "Email"

  return (
    <div className="max-w-sm w-full flex flex-col" data-testid="login-page">
      <h1 className="text-large-semi mb-2">Log in or create an account</h1>
      {state.step === "contact" ? (
        <form action={action} key="contact">
          <p className="text-base-regular mb-6">
            We send you a code. You don&apos;t need a password.
          </p>
          <Input
            label={label}
            name="contact"
            type={methods.whatsapp ? "text" : "email"}
            autoComplete={methods.whatsapp ? "username" : "email"}
            defaultValue={state.contact}
            required
            data-testid="contact-input"
          />
          <HumanCheck attempt={state} />
          <ErrorMessage error={state.error} data-testid="login-error-message" />
          <SubmitButton className="w-full mt-4" data-testid="send-code-button">
            Send code
          </SubmitButton>
        </form>
      ) : (
        <>
          <form action={action} key="code">
            <p className="text-base-regular mb-6">
              We sent a 6-digit code to <strong>{state.contact}</strong>. It works for{" "}
              {state.validMinutes} minutes. If you don&apos;t see the email, please check your spam
              folder.
            </p>
            <input type="hidden" name="contact" value={state.contact} />
            <input type="hidden" name="request_id" value={state.requestId} />
            <Input
              label="6-digit code"
              name="code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              pattern="[0-9]{6}"
              title="Enter the 6 digits of the code"
              required
              data-testid="code-input"
            />
            <ErrorMessage error={state.error} data-testid="login-error-message" />
            <SubmitButton className="w-full mt-4" data-testid="log-in-button">
              Log in
            </SubmitButton>
          </form>
          <form action={action} className="mt-4">
            <input type="hidden" name="step" value="back" />
            <button type="submit" className="underline text-small-regular">
              Send a new code or change the {methods.whatsapp ? "email or number" : "email"}
            </button>
          </form>
        </>
      )}
    </div>
  )
}

export default Login
