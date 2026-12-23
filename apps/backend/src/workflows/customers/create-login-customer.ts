import {
  createWorkflow,
  transform,
  WorkflowResponse,
  type WorkflowData,
} from "@medusajs/framework/workflows-sdk"
import { createCustomersWorkflow, setAuthAppMetadataStep } from "@medusajs/medusa/core-flows"

type Input = { auth_identity_id: string; email: string | null; phone: string | null }

/** A new customer for a login that has none yet. Medusa's own account workflow insists on an email address. */
export const createLoginCustomerWorkflow = createWorkflow(
  "create-login-customer",
  (input: WorkflowData<Input>) => {
    const customersData = transform({ input }, ({ input: { email, phone } }) => [
      { email, phone, has_account: true },
    ])
    const customers = createCustomersWorkflow.runAsStep({ input: { customersData } })
    const customerId = transform({ customers }, ({ customers }) => customers[0]!.id)
    setAuthAppMetadataStep({
      authIdentityId: input.auth_identity_id,
      actorType: "customer",
      value: customerId,
    })
    return new WorkflowResponse(customerId)
  },
)
