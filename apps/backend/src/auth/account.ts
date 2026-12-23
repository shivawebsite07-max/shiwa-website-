/** From a proven email or phone to a customer (Task 4.2). Only call these after checkCode() said "right". */
import type {
  IAuthModuleService,
  ICustomerModuleService,
  MedusaContainer,
} from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { updateCustomersWorkflow } from "@medusajs/medusa/core-flows"

import { sqlFrom } from "../lib/db"
import type { ProvenInput } from "../modules/code-login"
import { createLoginCustomerWorkflow } from "../workflows/customers/create-login-customer"
import { loginsOf, receiverHash } from "./codes"
import { LOGIN_PROVIDERS, type Receiver } from "./receiver"

export type Account = { customer_id: string; auth_identity_id: string; is_new: boolean }

const fieldOf = ({ channel, to }: Receiver) => ({
  email: channel === "email" ? to : null,
  phone: channel === "whatsapp" ? to : null,
})

const alone = <T>(container: MedusaContainer, key: string, work: () => Promise<T>) =>
  container.resolve(Modules.LOCKING).execute(`login:${key}`, work, { timeout: 10 })

/** Two logins, or adding and logging in, with the same email or phone go one after the other. */
const oneAtATime = <T>(container: MedusaContainer, receiver: Receiver, work: () => Promise<T>) =>
  alone(container, receiverHash(receiver), work)

/**
 * An account that no login leads to: the server stopped after making the customer and before linking the login. Without
 * this it could never be opened again, because Medusa refuses a second account with the same email.
 */
async function unlinkedAccount(
  container: MedusaContainer,
  { channel, to }: Receiver,
): Promise<string | null> {
  const [customer] = await sqlFrom(container)<{ id: string }>(
    `select c.id from customer c
     where ${channel === "email" ? "c.email" : "c.phone"} = ? and c.has_account and c.deleted_at is null
       and not exists (select 1 from auth_identity a
         where a.app_metadata->>'customer_id' = c.id and a.deleted_at is null)
       and not exists (select 1 from erasure_request r
         where r.customer_id = c.id and r.status in ('queued', 'erasing', 'failed') and r.deleted_at is null)
     order by c.created_at limit 1`,
    [to],
  )
  return customer?.id ?? null
}

/** Finds the account of this email or phone, or makes one. */
export async function accountOf(container: MedusaContainer, receiver: Receiver): Promise<Account> {
  return oneAtATime(container, receiver, async () => {
    const auth = container.resolve<IAuthModuleService>(Modules.AUTH)
    const input: ProvenInput = {
      proven: receiver.to,
      url: "",
      headers: {},
      query: {},
      body: {},
      protocol: "",
    }
    const { success, authIdentity } = await auth.authenticate(
      LOGIN_PROVIDERS[receiver.channel],
      input,
    )
    if (!success || !authIdentity) throw new Error("The login could not be read or created")
    const known = authIdentity.app_metadata?.customer_id
    if (typeof known === "string") {
      return { customer_id: known, auth_identity_id: authIdentity.id, is_new: false }
    }
    const unlinked = await unlinkedAccount(container, receiver)
    if (unlinked) {
      await auth.updateAuthIdentities({
        id: authIdentity.id,
        app_metadata: { ...authIdentity.app_metadata, customer_id: unlinked },
      })
      return { customer_id: unlinked, auth_identity_id: authIdentity.id, is_new: true }
    }
    const { result } = await createLoginCustomerWorkflow(container).run({
      input: { auth_identity_id: authIdentity.id, ...fieldOf(receiver) },
    })
    return { customer_id: result, auth_identity_id: authIdentity.id, is_new: true }
  })
}

/**
 * Adds a proven email or phone to the account of a logged-in customer, as a second way to log in. It replaces an
 * earlier one of the same kind. Refused when it already belongs to another account.
 */
export async function addContact(
  container: MedusaContainer,
  customerId: string,
  authIdentityId: string,
  receiver: Receiver,
): Promise<void> {
  const add = async () => {
    const auth = container.resolve<IAuthModuleService>(Modules.AUTH)
    const customers = container.resolve<ICustomerModuleService>(Modules.CUSTOMER)
    const provider = LOGIN_PROVIDERS[receiver.channel]
    const [owner] = await auth.listProviderIdentities({ provider, entity_id: receiver.to })
    const taken =
      (owner && owner.auth_identity_id !== authIdentityId) ||
      (receiver.channel === "email" &&
        (await customers.listCustomers({ email: receiver.to, has_account: true })).some(
          (customer) => customer.id !== customerId,
        ))
    if (taken) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `This ${receiver.channel === "email" ? "email address" : "mobile number"} already belongs to another account. Log out and log in with it to use that account.`,
      )
    }
    if (!owner) {
      await auth.createProviderIdentities([
        { provider, entity_id: receiver.to, auth_identity_id: authIdentityId },
      ])
    }
    // Also when the new one was there already: an earlier try may have stopped right here
    const earlier = (
      await auth.listProviderIdentities({ provider, auth_identity_id: authIdentityId })
    ).filter(({ entity_id }) => entity_id !== receiver.to)
    if (earlier.length > 0) {
      const contacts = earlier.map(({ entity_id }) => entity_id)
      await loginsOf(container).rememberContacts(customerId, receiver.channel, contacts)
      await auth.deleteProviderIdentities(earlier.map(({ id }) => id))
    }
    const { email, phone } = fieldOf(receiver)
    await updateCustomersWorkflow(container).run({
      input: { selector: { id: customerId }, update: email ? { email } : { phone } },
    })
  }
  // Also one change per customer at a time: two at once would each remove the other's new login
  await alone(container, customerId, () => oneAtATime(container, receiver, add))
}
