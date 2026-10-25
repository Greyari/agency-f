import * as React from "react"

/** Inline server-side validation message for one form field. Renders nothing when there is no message. */
function FieldError({ message, id }: { message?: string; id?: string }) {
  if (!message) return null
  return (
    <p id={id} role="alert" data-slot="field-error" className="text-sm text-destructive">
      {message}
    </p>
  )
}

export { FieldError }
