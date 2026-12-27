import { documentAddress } from "@lib/data/orders"
import { NextResponse } from "next/server"

type Props = { params: Promise<{ id: string; documentId: string }> }

/** Leads to the PDF of an invoice (OP-03). The backend checks whose it is, and gives an address that ends after a few minutes. */
export async function GET(_request: Request, props: Props) {
  const { id, documentId } = await props.params
  const url = await documentAddress(id, documentId)
  const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" }
  if (!url) {
    return new NextResponse("This invoice isn't here. Please open it from your order again.", {
      status: 404,
      headers,
    })
  }
  return NextResponse.redirect(url, { status: 303, headers })
}
