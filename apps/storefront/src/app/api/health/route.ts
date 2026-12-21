import { NextRequest, NextResponse } from "next/server"

// Liveness check for UptimeRobot and Docker (Task 2A.5): the storefront process is up and answering.
// Whether the backend is ready is checked separately at the backend's /health/ready.
export const dynamic = "force-dynamic"

export function GET(req: NextRequest) {
  // No inputs accepted (CLAUDE.md rule 8): any query string is refused
  if (req.nextUrl.search) {
    return NextResponse.json(
      { type: "invalid_data", message: "This endpoint takes no parameters." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    )
  }
  return NextResponse.json(
    { status: "ok", service: "shiva-jewel-storefront", time: new Date().toISOString() },
    { headers: { "Cache-Control": "no-store" } },
  )
}
