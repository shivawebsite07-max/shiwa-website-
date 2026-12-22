/**
 * Versions of the privacy notice (content/policies/privacy.md), newest last. Each consent notes which one was shown.
 * Add the new date here whenever the text of the notice changes in a way that matters.
 */
export const NOTICE_VERSIONS = ["2026-12-22"] as const

export const CURRENT_NOTICE = NOTICE_VERSIONS[NOTICE_VERSIONS.length - 1] as string
