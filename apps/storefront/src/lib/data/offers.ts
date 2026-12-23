"use server"

// Yes or no to offers by email, for people without an account (CO-09). The link in our email proves the mailbox.
import { sdk } from "@lib/config"
import { messageOf, visitorHeaders } from "@lib/util/backend-call"

export type OffersState = { saved: "yes" | "no" | null; error: string | null }

export async function answerOffers(_state: OffersState, formData: FormData): Promise<OffersState> {
  const yes = formData.get("answer") === "yes"
  try {
    await sdk.client.fetch("/store/consent/email", {
      method: "POST",
      headers: await visitorHeaders(),
      body: { token: String(formData.get("token") ?? ""), marketing_email: yes },
    })
    return { saved: yes ? "yes" : "no", error: null }
  } catch (error) {
    return { saved: null, error: messageOf(error) }
  }
}
