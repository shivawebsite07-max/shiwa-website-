"use client"

// Cloudflare Turnstile, the "are you human" check (PRD §12). It adds a hidden field "cf-turnstile-response" to the
// form around it. A token works once: change `attempt` to get a new one.
import Script from "next/script"
import { useEffect, useRef, useState } from "react"

type Turnstile = {
  render: (element: HTMLElement, options: { sitekey: string; action: string }) => string
  remove: (widgetId: string) => void
}
declare global {
  interface Window {
    turnstile?: Turnstile
  }
}

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY

const HumanCheck = ({ attempt }: { attempt: unknown }) => {
  const box = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const { turnstile } = window
    // Cloudflare throws an error for an empty key, which would take the whole page away
    if (!SITE_KEY || !ready || !turnstile || !box.current) return
    const id = turnstile.render(box.current, { sitekey: SITE_KEY, action: "login" })
    return () => turnstile.remove(id)
  }, [ready, attempt])

  return (
    <div className="mt-4 min-h-[65px]" data-testid="human-check">
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        onReady={() => setReady(true)}
        onError={() => setFailed(true)}
      />
      <div ref={box} />
      {(failed || !SITE_KEY) && (
        <p className="text-rose-500 text-small-regular">
          The check that you&apos;re a person could not load. Please reload the page.
        </p>
      )}
    </div>
  )
}

export default HumanCheck
