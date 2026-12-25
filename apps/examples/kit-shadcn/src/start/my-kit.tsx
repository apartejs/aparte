/**
 * A kit of your own, to start from: three roles, drawn by plain elements. Put your components where an arrow is and keep
 * the rest, which is what the chat counts on. The five other roles are the browser's elements until you write them.
 *
 *     aparteGlobalConfig.setKit(myKit)
 *     console.table(await checkKit(myKit))    what is still missing
 */
import { useEffect, useId, useMemo, useRef, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { defineKit, useRoleSlot, useText, type KitProps } from '@aparte/react/kit'

/** The chat's own icon for a name. Yours: a table from the name to your component. */
function Icon({ name }: { name: string }) {
  const svg = useRoleSlot().icon(name)
  const html = useMemo(() => ({ __html: svg }), [svg]) // the same object: a new one takes the icon from under the pointer
  return <span aria-hidden dangerouslySetInnerHTML={html} />
}

function Button(p: KitProps<'button'>) {
  const id = useId()
  const alone = p.iconOnly && !!p.icon
  return (
    <button // ← your Button
      className={`my-button my-button--${p.emphasis} my-button--${p.size} my-button--${p.tone}`}
      type="button"
      data-aparte-part="root"
      disabled={p.disabled}
      onClick={() => p.onAct()}
      title={alone ? p.label : undefined}
      aria-label={alone ? p.label : p.description ? [p.label, p.badge].filter(Boolean).join(' ') : undefined}
      aria-describedby={p.description && !alone ? id : undefined}
      aria-pressed={p.pressed ?? undefined}
      aria-expanded={p.expanded ?? undefined}
      aria-keyshortcuts={p.keys ?? undefined}
    >
      {p.icon && <Icon name={p.icon} />}
      {!alone && p.label}
      {!alone && p.badge && <small> {p.badge}</small>}
      {!alone && p.keys && <kbd aria-hidden>{p.keys}</kbd>}
      {!alone && p.description && <small id={id}>{p.description}</small>}
    </button>
  )
}

function Field(p: KitProps<'field'>) {
  const id = useId()
  const [text, type] = useText(p) // holds what is typed, and takes what the chat writes
  const same = {
    id,
    className: 'my-input',
    'data-aparte-part': 'input',
    value: text,
    placeholder: p.placeholder ?? undefined,
    disabled: p.disabled,
    maxLength: p.maxLength ?? undefined,
    'aria-label': p.hideLabel ? p.label : undefined,
    'aria-invalid': !!p.error || undefined,
    'aria-describedby': [p.help && `${id}h`, p.error && `${id}e`].filter(Boolean).join(' ') || undefined,
    onChange: (e: { target: { value: string } }) => type(e.target.value),
    onBlur: () => p.onLeave(),
    // A key nobody listens to goes on: a dialog around the field closes, a form sends.
    onKeyDown: (e: KeyboardEvent) => {
      const answer = e.nativeEvent.isComposing ? null : e.key === 'Enter' ? p.onEnter : e.key === 'Escape' ? p.onEscape : null
      if (!answer) return
      e.preventDefault()
      if (e.key === 'Escape') e.stopPropagation()
      answer()
    },
  }
  return (
    <div className="my-field">
      {!p.hideLabel && <label htmlFor={id}>{p.label}</label>}
      {p.multiline ? <textarea {...same} /> : <input {...same} type="text" />}{/* ← your Textarea, your Input */}
      {p.help && <small id={`${id}h`}>{p.help}</small>}
      {p.error && <small id={`${id}e`}>{p.error}</small>}
    </div>
  )
}

function Dialog(p: KitProps<'dialog'>) {
  const id = useId()
  const { layer } = useRoleSlot() // above the page, in the chat's colours: your dialog goes there too
  const box = useRef<HTMLDialogElement>(null)
  const shown = useRef(false)
  const safe = p.actions.find((a) => a.safe)
  useEffect(() => {
    if (p.open && !shown.current) {
      box.current!.showModal()
      // A question gives the focus to the answer that changes nothing.
      if (safe) box.current!.querySelector<HTMLElement>(`[data-aparte-part="${CSS.escape(safe.id)}"]`)?.focus()
    }
    // It has left the page. With an exit animation, say it once that is over.
    if (!p.open && shown.current) p.onClosed()
    shown.current = p.open
  })
  if (!p.open) return null
  return createPortal(
    <dialog // ← your Dialog
      ref={box}
      className={`my-dialog my-dialog--${p.size}`}
      role={p.kind === 'alert' ? 'alertdialog' : 'dialog'}
      aria-labelledby={id}
      aria-describedby={p.description ? `${id}d` : undefined}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented || e.nativeEvent.isComposing) return
        e.preventDefault()
        e.stopPropagation() // or a dialog of your app around the chat closes on the same press
        p.onOpenChange(false, 'escape')
      }}
    >
      <h2 id={id}>{p.title}</h2>
      {p.description && <p id={`${id}d`}>{p.description}</p>}
      {p.content}
      {p.actions.map((a) => (
        <button // ← your Button
          key={a.id}
          className={`my-button my-button--${a.emphasis} my-button--${a.tone}`}
          type="button"
          data-aparte-part={a.id}
          disabled={a.disabled}
          onClick={() => p.onAct(a.id)}
        >
          {a.label}
        </button>
      ))}
      {p.kind === 'dialog' && (
        <button type="button" data-aparte-part="close" aria-label={p.closeLabel} onClick={() => p.onOpenChange(false, 'close')}>
          ×
        </button>
      )}
    </dialog>,
    layer,
  )
}

export const myKit = defineKit({
  contract: 1, // the contract this file was written for: a number, not an import
  name: 'mine',
  roles: { button: Button, field: Field, dialog: Dialog },
})
