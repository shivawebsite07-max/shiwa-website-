import { deleteLineItem } from "@lib/data/cart"
import { NOT_REACHED, notifyCartUpdated } from "@lib/util/cart-events"
import { Spinner, Trash } from "@medusajs/icons"
import ErrorMessage from "@modules/checkout/components/error-message"
import { clx } from "@modules/common/components/ui"
import { useState } from "react"

const DeleteButton = ({
  id,
  children,
  className,
}: {
  id: string
  children?: React.ReactNode
  className?: string
}) => {
  const [isDeleting, setIsDeleting] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const handleDelete = async (id: string) => {
    setIsDeleting(true)
    const { error } = await deleteLineItem(id).catch(() => NOT_REACHED)
    setProblem(error)
    if (error) setIsDeleting(false)
    else notifyCartUpdated()
  }

  return (
    <div className={clx("flex items-center justify-between text-small-regular", className)}>
      <button
        className="flex gap-x-1 text-ui-fg-subtle hover:text-ui-fg-base cursor-pointer"
        onClick={() => handleDelete(id)}
      >
        {isDeleting ? <Spinner className="animate-spin" /> : <Trash />}
        <span>{children}</span>
      </button>
      <ErrorMessage error={problem} data-testid="delete-line-error" />
    </div>
  )
}

export default DeleteButton
