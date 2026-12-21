import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"

import { emitEvent } from "../catalogue/events"
import { IMPORT_EVENT, workOnImport, type ImportPhase } from "../catalogue/import/job"

/**
 * Works on a catalogue import in the background (Task 3.3). A run does a few products and then queues itself
 * again, so orders and messages in the same queue never wait for a long import.
 */
export default async function catalogueImport({
  event: { data },
  container,
}: SubscriberArgs<{ job_id: string; phase: ImportPhase }>): Promise<void> {
  const { more } = await workOnImport(container, data.job_id, data.phase)
  if (more) await emitEvent(container, IMPORT_EVENT, data)
}

export const config: SubscriberConfig = {
  event: IMPORT_EVENT,
  context: { subscriberId: "catalogue-import" },
}
