import { AbstractAuthModuleProvider, ModuleProvider, Modules } from "@medusajs/framework/utils"
import type {
  AuthenticationInput,
  AuthenticationResponse,
  AuthIdentityProviderService,
} from "@medusajs/framework/types"

/**
 * Medusa's side of logging in with a code (Task 4.2, ADR 0014): keeps which email or phone belongs to which login.
 * The code itself is checked in src/auth. `proven` is set only by our own server code: Medusa's public
 * /auth/:actor/:provider routes pass url, headers, query, body and protocol, so nobody can log in through them.
 */
export type ProvenInput = AuthenticationInput & { proven: string }

class CodeLoginProvider extends AbstractAuthModuleProvider {
  static override identifier = "code-login"
  static override DISPLAY_NAME = "Login code"

  async authenticate(
    data: AuthenticationInput,
    identities: AuthIdentityProviderService,
  ): Promise<AuthenticationResponse> {
    const { proven } = data as Partial<ProvenInput>
    if (typeof proven !== "string" || !proven) {
      return { success: false, error: "Log in with a code from the shop" }
    }
    try {
      return { success: true, authIdentity: await identities.retrieve({ entity_id: proven }) }
    } catch (error) {
      if ((error as { type?: string }).type !== "not_found") throw error
      return { success: true, authIdentity: await identities.create({ entity_id: proven }) }
    }
  }

  override async register(): Promise<AuthenticationResponse> {
    return { success: false, error: "Log in with a code from the shop" }
  }

  override async update(): Promise<AuthenticationResponse> {
    return { success: false, error: "Not available" }
  }
}

export default ModuleProvider(Modules.AUTH, { services: [CodeLoginProvider] })
