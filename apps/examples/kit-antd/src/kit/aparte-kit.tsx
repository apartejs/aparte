// aparté's chat, drawn with this app's own Ant Design components. The files are yours to edit: this one, its sheet and the icons.
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { StyleProvider, createCache } from '@ant-design/cssinjs'
import {
  Button,
  Checkbox,
  ConfigProvider,
  Dropdown,
  Input,
  Modal,
  Radio,
  Select,
  Spin,
  Tabs,
  Tag,
  Tooltip,
  Typography,
  theme,
  type ButtonProps,
  type MenuProps,
} from 'antd'
import type { Emphasis, MenuBody, MenuEntry, Role, SelectOption, Size, Tone } from '@aparte/core/kit'
import { defineKit, useRoleSlot, useText, type KitProps } from '@aparte/react/kit'
import './aparte-kit.css'

// ─── Your theme, said to the chat ────────────────────────────────────────────

/** `#141414`, `#111` or `rgb(20, 20, 20)`: what a theme of Ant Design says its ground is. */
function isDark(colour: string): boolean {
  const hex = /^#([\da-f]{3,8})$/i.exec(colour)?.[1]
  const [r = 255, g = 255, b = 255] = hex
    ? (hex.length < 6 ? [...hex].map((c) => c + c) : hex.match(/../g)!).map((c) => parseInt(c, 16))
    : (colour.match(/[\d.]+/g) ?? []).map(Number)
  return r * 0.299 + g * 0.587 + b * 0.114 < 128
}
/** Once, anywhere inside your `ConfigProvider`: the chat takes the colours, the corners and the font of your theme, and follows it when it changes. */
export function ChatTheme(): ReactNode {
  const { token: t } = theme.useToken()
  const words = (colour: string): string => `color-mix(in oklab, ${colour} 40%, ${t.colorText})`
  const dark = isDark(t.colorBgContainer)
  const variables = {
    'font-family': t.fontFamily,
    'font-scale': String(t.fontSize / 15),
    'radius-unit': `${t.borderRadius / 3}px`,
    'actions-height': `${t.controlHeightSM}px`,
    bg: t.colorBgContainer,
    'surface-1': t.colorBgContainer,
    'surface-2': t.colorFillQuaternary,
    text: t.colorText,
    'text-muted': t.colorTextSecondary,
    border: t.colorBorderSecondary,
    primary: t.colorPrimary,
    'primary-hover': t.colorPrimaryHover,
    'on-primary': t.colorTextLightSolid,
    'on-intent': t.colorTextLightSolid,
    secondary: t.colorInfo,
    neutral: t.colorTextSecondary,
    info: t.colorInfo,
    success: t.colorSuccess,
    warning: t.colorWarning,
    error: t.colorError,
    'error-solid': t.colorError,
    'error-text': words(t.colorError),
    'error-bg': t.colorErrorBg,
    'error-border': t.colorErrorBorder,
    'shadow-rest': t.boxShadowTertiary,
    'shadow-composer': t.boxShadowTertiary,
    'shadow-float': t.boxShadowSecondary,
    'shadow-relief': 'none',
    'scroll-btn-shadow': t.boxShadowSecondary,
    'menu-shadow': t.boxShadowSecondary,
    'popover-shadow': t.boxShadowSecondary,
    'composer-overlay-shadow': t.boxShadowSecondary,
    scrim: t.colorBgMask,
    'photo-bg': dark ? '#dedad5' : '#f2f2f3',
    paper: dark ? '#cfcad9' : '#fff',
    'raised-share': dark ? '18%' : '0%',
    'ink-l': dark ? '.85' : '.4',
  }
  // What the chat works out for itself, on each chat: said there.
  const own = {
    'surface-3': t.colorFillTertiary,
    'border-control': t.colorBorder,
    'border-focus': t.colorPrimary,
    'primary-ink': words(t.colorPrimary),
    'info-ink': words(t.colorInfo),
    'success-ink': words(t.colorSuccess),
    'warning-ink': words(t.colorWarning),
    'error-ink': words(t.colorError),
    'neutral-ink': t.colorTextSecondary,
  }
  const lines = (values: Record<string, string>): string =>
    Object.entries(values)
      .map(([name, value]) => `--aparte-${name}:${value}`)
      .join(';')
  return (
    <style>{`:root:root{${lines(variables)}}:root:root,:root :is(aparte-chat,[data-aparte-chat],[data-aparte-host]){${lines(own)}}`}</style>
  )
}

// ─── Shared ──────────────────────────────────────────────────────────────────

const SIZE = { sm: 'small', md: 'middle', lg: 'middle' } as const satisfies Record<Size, string>
const COLOR = {
  neutral: 'default',
  primary: 'primary',
  success: 'green',
  warning: 'orange',
  danger: 'danger',
} as const satisfies Record<Tone, string>
const look = (
  tone: Tone,
  emphasis: Emphasis,
  pressed: boolean | null = null,
): Pick<ButtonProps, 'color' | 'variant'> =>
  pressed
    ? { color: 'primary', variant: 'filled' }
    : {
        color: emphasis === 'solid' && tone === 'neutral' ? 'primary' : COLOR[tone],
        variant: ({ quiet: 'text', soft: 'outlined', solid: 'solid' } as const)[emphasis],
      }
const part = (id: string): object => ({ 'data-aparte-part': id })
/** The red of Ant Design under white words, and as words, is too pale to read: the sheet darkens it. */
const red = (tone: Tone): string => (tone === 'danger' ? 'kit-danger' : '')

function Glyph({ name, className = '' }: { name: string | null; className?: string }): ReactNode {
  const svg = useRoleSlot().icon(name ?? '')
  // The same object while the drawing is the same: a new one takes the icon from under the pointer, and the click is lost.
  const html = useMemo(() => ({ __html: svg }), [svg])
  return svg && <span className={`anticon kit-glyph ${className}`} aria-hidden dangerouslySetInnerHTML={html} />
}

/** The button of every role, and its name on hover when only its icon is seen. */
function Act({
  label,
  icon,
  iconOnly,
  tone,
  emphasis = 'quiet',
  size = 'md',
  pressed = null,
  hint = true,
  children,
  ...rest
}: {
  label: string
  icon: string | null
  iconOnly: boolean
  tone: Tone
  emphasis?: Emphasis
  size?: Size
  pressed?: boolean | null
  hint?: boolean
} & Omit<ButtonProps, 'size' | 'icon' | 'color' | 'variant'>): ReactNode {
  const button = (
    <Button
      autoInsertSpace={false}
      {...rest}
      className={`${red(tone)} ${rest.className ?? ''}`}
      {...look(tone, emphasis, pressed)}
      size={SIZE[size]}
      icon={icon ? <Glyph name={icon} /> : undefined}
      aria-label={iconOnly ? label : rest['aria-label']}
      aria-pressed={pressed ?? undefined}
    >
      {iconOnly ? undefined : (children ?? label)}
    </Button>
  )
  return iconOnly ? (
    <Tooltip title={hint ? label : undefined} mouseEnterDelay={0.4} classNames={{ root: 'kit-tip' }}>
      {button}
    </Tooltip>
  ) : (
    button
  )
}
/** An Escape that closes something of ours is ours alone: neither the app nor a dialog around hears it. */
const escape =
  (close: () => void) =>
  (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
    e.preventDefault()
    e.stopPropagation()
    close()
  }
/** An Escape that cancels a word being composed is the word's, not the list's: Safari sends it afterwards, with 229 alone. */
const keepWord = (e: KeyboardEvent): void => {
  if (e.key === 'Escape' && (e.nativeEvent.isComposing || e.keyCode === 229)) e.stopPropagation()
}
/** Inside what Ant Design opens: says that it is in the page, and that it has left it, which nothing else does. */
function Inside({ arrived, gone }: { arrived(around: HTMLElement): void; gone?(): void }): ReactNode {
  const tell = useRef({ arrived, gone }),
    here = useRef<HTMLSpanElement>(null)
  tell.current = { arrived, gone }
  useLayoutEffect(() => {
    tell.current.arrived(here.current!.parentElement!)
  }, [])
  useEffect(
    () => () => {
      const { gone: left } = tell.current
      if (left) queueMicrotask(left)
    },
    [],
  )
  return <span hidden ref={here} />
}

/** After a choice, what it was made in leaves at once, without its exit: what the person types next goes where the choice led. */
function useCut(open: boolean): { transitionName?: string; maskTransitionName?: string } {
  const slot = useRoleSlot(),
    cut = useRef(false)
  cut.current = open ? false : cut.current || slot.picked
  return cut.current ? { transitionName: '', maskTransitionName: '' } : {}
}

// ─── Buttons ─────────────────────────────────────────────────────────────────

const Badge = ({ text }: { text: string | null }): ReactNode =>
  text && (
    <>
      {' '}
      <Tag color="blue">{text}</Tag>
    </>
  )
function ButtonRole(p: KitProps<'button'>): ReactNode {
  const id = useId()
  return (
    <Act
      {...part('root')}
      label={p.label}
      icon={p.icon}
      iconOnly={p.iconOnly}
      tone={p.tone}
      emphasis={p.emphasis}
      size={p.size}
      pressed={p.pressed}
      disabled={p.disabled}
      onClick={() => p.onAct()}
      shape={p.shape === 'round' ? (p.iconOnly ? 'circle' : 'round') : undefined}
      block={p.shape === 'block'}
      className={p.shape === 'block' || p.description ? 'kit-tall' : undefined}
      aria-label={p.description || p.keys ? [p.label, p.badge].filter(Boolean).join(' ') : undefined}
      aria-describedby={p.description ? id : undefined}
      aria-expanded={p.expanded ?? undefined}
      aria-keyshortcuts={p.keys ?? undefined}
    >
      <span className="kit-lines">
        <span>
          {p.label}
          <Badge text={p.badge} />
        </span>
        {p.description && (
          <span className="kit-note" id={id}>
            {p.description}
          </span>
        )}
      </span>
      {p.keys && (
        <Typography.Text keyboard className="kit-keys" aria-hidden>
          {p.keys}
        </Typography.Text>
      )}
    </Act>
  )
}

const partOf = (el: Element): string | null =>
  el.closest('[data-aparte-part]')?.getAttribute('data-aparte-part') ?? null
/** Ant Design has no toolbar: one tab stop, the arrows, Home and End are written here. */
function ActionsRole({ label, size, items, onAct }: KitProps<'actions'>): ReactNode {
  const { dir } = useRoleSlot(),
    row = useRef<HTMLDivElement>(null),
    [stop, setStop] = useState<string | null>(null)
  const usable = items.filter((i) => !i.disabled),
    current = usable.find((i) => i.id === stop)?.id ?? usable[0]?.id
  const walk = (e: KeyboardEvent): void => {
    if (!row.current!.contains(e.target as Node)) return // a menu of the row, drawn in the layer
    const at = usable.findIndex((i) => i.id === partOf(e.target as Element)),
      step = dir === 'rtl' ? -1 : 1,
      last = usable.length
    const to = { ArrowRight: at + step, ArrowLeft: at - step, Home: 0, End: last - 1 }[e.key]
    if (at < 0 || to === undefined) return
    e.preventDefault()
    row
      .current!.querySelector<HTMLElement>(`[data-aparte-part="${CSS.escape(usable[(to + last) % last]!.id)}"]`)
      ?.focus()
  }
  return (
    <div
      role="toolbar"
      aria-label={label}
      className="kit-row"
      ref={row}
      onKeyDown={walk}
      onFocus={(e) => {
        const id = partOf(e.target)
        if (id && row.current!.contains(e.target)) setStop(id)
      }}
    >
      {items.map((i) => {
        const same = {
          ...part(i.id),
          label: i.label,
          icon: i.icon,
          iconOnly: i.iconOnly,
          tone: i.tone,
          size,
          pressed: i.pressed,
          disabled: i.disabled,
          tabIndex: i.id === current ? 0 : -1,
        }
        return i.menu ? (
          <Floating key={i.id} menu={i.menu} label={i.label}>
            <Act {...same} hint={!i.menu.open} aria-haspopup="menu" aria-expanded={i.menu.open} />
          </Floating>
        ) : (
          <Act key={i.id} {...same} onClick={() => onAct(i.id)} />
        )
      })}
    </div>
  )
}

// ─── Menu ────────────────────────────────────────────────────────────────────

type Item = NonNullable<MenuProps['items']>[number]
const items = (entries: readonly MenuEntry[]): Item[] =>
  entries.map((e, n): Item => {
    if (e.kind === 'separator') return { key: `-${n}`, type: 'divider' }
    if (e.kind === 'group') return { key: `-${n}`, type: 'group', label: e.label, children: items(e.entries) }
    const same = { key: e.id, icon: e.icon ? <Glyph name={e.icon} /> : undefined, ...part(e.id) }
    if (e.kind === 'sub') return { ...same, label: e.label, children: items(e.entries) }
    return {
      ...same,
      disabled: e.disabled,
      danger: e.tone === 'danger',
      className: red(e.tone),
      extra:
        e.keys || e.checked ? (
          <>
            {e.keys && <kbd aria-hidden>{e.keys}</kbd>}
            {e.checked && <Glyph name="check" />}
          </>
        ) : undefined,
      ...(e.keys ? { 'aria-keyshortcuts': e.keys } : {}),
      ...(e.checked === null ? {} : { role: 'menuitemcheckbox', 'aria-checked': e.checked }),
      label: e.description ? (
        <span className="kit-lines">
          <span>{e.label}</span>
          <span className="kit-note">{e.description}</span>
        </span>
      ) : (
        e.label
      ),
    } as Item
  })

/**
 * Enter or Space on an entry is a click on it. Ant Design acts on the key, then looks through its list once
 * more: a menu that left with the choice has none by then, and it throws.
 */
const choose = (event: KeyboardEvent<HTMLElement>): void => {
  const entry = (event.target as Element).closest<HTMLElement>('[role^=menuitem]:not([aria-haspopup])')
  if (!entry || (event.key !== 'Enter' && event.key !== ' ') || event.nativeEvent.isComposing) return
  event.preventDefault()
  event.stopPropagation()
  if (!event.repeat) entry.click()
}

/** A `Dropdown` around a button, or around a point. */
function Floating({
  menu,
  label,
  later = false,
  children,
}: {
  menu: MenuBody
  label: string
  /** What it hangs on is in the layer, which is measured once it is shown. */ later?: boolean
  children: ReactNode
}): ReactNode {
  const { layer, dir } = useRoleSlot(),
    panel = useRef<HTMLDivElement>(null),
    home = useRef<HTMLSpanElement>(null),
    close = useRef(menu.onOpenChange),
    [ready, setReady] = useState(!later),
    { transitionName } = useCut(menu.open)
  close.current = menu.onOpenChange
  const [side, setSide] = useState<'bottomLeft' | 'bottomRight' | 'topLeft' | 'topRight'>('bottomLeft')
  // Ant Design keeps a menu inside whatever clips around it, and nothing clips the layer: the window is what it must fit in.
  const fit = (box: HTMLElement): void => {
    const on = home.current?.firstElementChild?.getBoundingClientRect()
    if (!on) return
    const room = 8,
      up = on.bottom + box.offsetHeight + room > innerHeight && on.top > innerHeight - on.bottom
    const right = on.left + box.offsetWidth + room > innerWidth,
      left = on.right - box.offsetWidth - room < 0
    setSide(`${up ? 'top' : 'bottom'}${(dir === 'rtl' ? !left : right) ? 'Right' : 'Left'}`)
  }
  useEffect(() => {
    if (!later) return
    if (!menu.open) {
      setReady(false)
      return
    }
    const frame = requestAnimationFrame(() => setReady(true))
    return () => cancelAnimationFrame(frame)
  }, [later, menu.open])
  // Opened with the mouse, Ant Design leaves the focus on the button: a menu of the chat takes it.
  useLayoutEffect(() => {
    if (!menu.open) return
    if (panel.current) fit(panel.current) // what is in it has come since
    let tries = 20,
      frame = 0
    const take = (): void => {
      const first =
        panel.current?.querySelector<HTMLElement>('[role^=menuitem]:not([aria-disabled=true])') ?? panel.current
      first?.focus({ preventScroll: true })
      if (tries-- > 0 && (!first || (first.getRootNode() as Document | ShadowRoot).activeElement !== first))
        frame = requestAnimationFrame(take)
    }
    take()
    return () => cancelAnimationFrame(frame)
  }, [menu.open, menu.entries === null, ready])
  // Until then an Escape is pressed on the button, or on nothing: it closes this menu, and not a dialog of the app's around.
  useLayoutEffect(() => {
    if (!menu.open) return
    const early = (event: globalThis.KeyboardEvent): void => {
      const { activeElement } = layer.getRootNode() as Document | ShadowRoot
      if (event.key !== 'Escape' || event.isComposing || layer.contains(activeElement)) return
      event.preventDefault()
      event.stopPropagation()
      close.current(false, 'escape')
    }
    addEventListener('keydown', early, true)
    return () => removeEventListener('keydown', early, true)
  }, [menu.open, layer])
  return (
    <span ref={home} className="kit-home">
      <Dropdown
        transitionName={transitionName}
        open={menu.open && ready}
        placement={side}
        autoAdjustOverflow={false}
        trigger={['click']}
        destroyOnHidden
        getPopupContainer={() => layer}
        onOpenChange={(open, { source }) => {
          if (source === 'trigger')
            menu.onOpenChange(open, open || window.event?.type === 'click' ? 'trigger' : 'outside')
        }}
        menu={
          {
            items: menu.entries
              ? items(menu.entries)
              : [
                  {
                    key: ' ',
                    disabled: true,
                    label: (
                      <span role="status">
                        <Spin size="small" /> {menu.loadingLabel}
                      </span>
                    ),
                  },
                ],
            'aria-label': label,
            'aria-busy': menu.entries === null,
            triggerSubMenuAction: 'click',
            getPopupContainer: () => layer,
            onClick: ({ key }) => menu.onAct(key),
            selectable: false,
          } as MenuProps
        }
        popupRender={(list) => (
          <div
            ref={panel}
            tabIndex={-1}
            onKeyDown={escape(() => menu.onOpenChange(false, 'escape'))}
            onKeyDownCapture={choose}
          >
            {list}
            <Inside arrived={fit} gone={menu.onClosed} />
          </div>
        )}
      >
        {children}
      </Dropdown>
    </span>
  )
}
function MenuRole(p: KitProps<'menu'>): ReactNode {
  const { layer } = useRoleSlot(),
    { trigger: t } = p,
    last = useRef(p.at)
  last.current = p.at ?? last.current // it leaves from where it was
  return t ? (
    <Floating menu={p} label={p.label}>
      <Act {...part('trigger')} {...t} tone="neutral" hint={!p.open} aria-haspopup="menu" aria-expanded={p.open} />
    </Floating>
  ) : (
    createPortal(
      <Floating key={`${last.current?.x} ${last.current?.y}`} later menu={p} label={p.label}>
        <span className="kit-point" style={{ left: last.current?.x, top: last.current?.y }} />
      </Floating>,
      layer,
    )
  )
}

// ─── Dialog ──────────────────────────────────────────────────────────────────

const WIDTH = { sm: 416, md: 520, lg: 800 }
function DialogRole(p: KitProps<'dialog'>): ReactNode {
  const { layer } = useRoleSlot(),
    id = useId(),
    inside = useRef<HTMLDivElement>(null),
    alert = p.kind === 'alert',
    cut = useCut(p.open)
  // Ant Design writes `role="dialog"` itself: a question says what it is.
  const arrived = (around: HTMLElement): void => {
    const box = around.closest('[role=dialog], [role=alertdialog]')
    box?.setAttribute('role', alert ? 'alertdialog' : 'dialog')
    if (p.description) box?.setAttribute('aria-describedby', id)
    box?.querySelector('.ant-modal-close')?.setAttribute('data-aparte-part', 'close')
    enter(around)
  }
  const enter = (around: HTMLElement | null): void => {
    const safe = p.actions.find((a) => a.safe)
    if (alert && safe) around?.querySelector<HTMLElement>(`[data-aparte-part="${CSS.escape(safe.id)}"]`)?.focus()
  }
  return (
    <Modal
      {...cut}
      open={p.open}
      title={p.title}
      centered
      width={WIDTH[p.size]}
      getContainer={() => layer}
      footer={null}
      keyboard={false}
      mask={{ closable: true, blur: false }}
      focusable={{ focusTriggerAfterClose: false }}
      destroyOnHidden
      closable={
        alert
          ? false
          : {
              'aria-label': p.closeLabel,
              closeIcon: <Glyph name="close" />,
            }
      }
      onCancel={(e) => {
        if (alert) enter(inside.current)
        else p.onOpenChange(false, (e.target as Element).closest('.ant-modal-close') ? 'close' : 'outside')
      }}
      afterClose={() => p.onClosed()}
      wrapProps={{ onKeyDown: escape(() => p.onOpenChange(false, 'escape')) }}
    >
      <div ref={inside}>
        <Inside arrived={arrived} />
        {p.description && <Typography.Paragraph id={id}>{p.description}</Typography.Paragraph>}
        {p.content}
        {p.actions.length > 0 && (
          <div className="ant-modal-footer">
            {p.actions.map((a) => (
              <Button
                key={a.id}
                autoInsertSpace={false}
                className={red(a.tone)}
                {...part(a.id)}
                {...look(a.tone, a.emphasis === 'quiet' ? 'soft' : a.emphasis)}
                disabled={a.disabled}
                onClick={() => p.onAct(a.id)}
              >
                {a.label}
              </Button>
            ))}
          </div>
        )}
      </div>
    </Modal>
  )
}

// ─── Field, choice, tabs ─────────────────────────────────────────────────────

const ids = (...list: (string | false | null | undefined)[]): string | undefined =>
  list.filter(Boolean).join(' ') || undefined
function FieldRole(p: KitProps<'field'>): ReactNode {
  const id = useId(),
    [text, type] = useText(p)
  const same = {
    ...part('input'),
    id,
    value: text,
    size: SIZE[p.size],
    disabled: p.disabled,
    status: p.error ? ('error' as const) : undefined,
    placeholder: p.placeholder ?? undefined,
    maxLength: p.maxLength ?? undefined,
    'aria-invalid': !!p.error || undefined,
    'aria-label': p.hideLabel ? p.label : undefined,
    'aria-describedby': ids(p.help && `${id}h`, p.error && `${id}e`),
    onChange: (e: { target: { value: string } }) => type(e.target.value),
    onBlur: () => p.onLeave(),
    onKeyDown: (e: KeyboardEvent) => {
      if (e.nativeEvent.isComposing) return
      if (e.key === 'Enter' && p.onEnter) {
        e.preventDefault()
        p.onEnter()
      }
      if (e.key === 'Escape' && p.onEscape) escape(p.onEscape)(e)
    },
  }
  return (
    <div className="kit-field">
      {!p.hideLabel && <label htmlFor={id}>{p.label}</label>}
      {p.multiline ? <Input.TextArea {...same} autoSize={{ minRows: 2, maxRows: 8 }} /> : <Input {...same} />}
      {p.help && (
        <span className="kit-note" id={`${id}h`}>
          {p.help}
        </span>
      )}
      {p.error && (
        <span className="kit-error" id={`${id}e`}>
          {p.error}
        </span>
      )}
    </div>
  )
}

function ChoiceRole(p: KitProps<'choice'>): ReactNode {
  const id = useId(),
    named = {
      'aria-label': p.hideLabel ? p.label : undefined,
      'aria-labelledby': p.hideLabel ? undefined : id,
      'aria-describedby': p.error ? `${id}e` : undefined,
    }
  const One = p.multiple ? Checkbox : Radio
  const lines = p.options.map((o, n) => (
    <One
      key={o.value}
      value={o.value}
      disabled={p.disabled || o.disabled}
      className="kit-option"
      {...part(o.value)}
      aria-describedby={o.description ? `${id}${n}` : undefined}
      aria-keyshortcuts={o.keys ?? undefined}
    >
      <span className="kit-option-text">
        <span className="kit-lines">
          <span>
            {o.label}
            <Badge text={o.badge} />
          </span>
          {o.description && (
            <span className="kit-note" id={`${id}${n}`} aria-hidden>
              {o.description}
            </span>
          )}
        </span>
        {o.keys && (
          <Typography.Text keyboard className="kit-keys" aria-hidden>
            {o.keys}
          </Typography.Text>
        )}
      </span>
    </One>
  ))
  return (
    <div className="kit-field">
      {!p.hideLabel && <span id={id}>{p.label}</span>}
      {p.multiple ? (
        <Checkbox.Group
          {...named}
          role="group"
          className="kit-options"
          value={[...p.value]}
          onChange={(on) => p.onValue(p.options.map((o) => o.value).filter((v) => (on as string[]).includes(v)))}
        >
          {lines}
        </Checkbox.Group>
      ) : (
        <Radio.Group
          {...named}
          className="kit-options"
          value={p.value[0] ?? null}
          onChange={(e) => p.onValue([e.target.value as string])}
        >
          {lines}
        </Radio.Group>
      )}
      {p.error && (
        <span className="kit-error" id={`${id}e`}>
          {p.error}
        </span>
      )}
    </div>
  )
}

function TabsRole(p: KitProps<'tabs'>): ReactNode {
  const box = useRef<HTMLDivElement>(null),
    id = useId()
  // Ant Design names its own tabs and panels: these are the chat's.
  useLayoutEffect(() => {
    box.current?.querySelector('[role=tablist]')?.setAttribute('aria-label', p.label)
    for (const t of p.items) {
      const tab = box.current?.querySelector(`[data-node-key="${CSS.escape(t.id)}"] [role=tab]`)
      tab?.setAttribute('id', t.tabId)
      tab?.setAttribute('aria-controls', t.panelId)
      tab?.setAttribute('data-aparte-part', t.id)
    }
  })
  /** Its arrows move the focus alone: a step of a question is shown as it takes it. */
  const follow = (e: KeyboardEvent): void => {
    if (!e.key.startsWith('Arrow') && e.key !== 'Home' && e.key !== 'End') return
    setTimeout(() => {
      const at = partOf((e.target as Element).ownerDocument.activeElement!)
      if (at && at !== p.value && p.items.some((t) => t.id === at)) p.onValue(at)
    }, 0)
  }
  return (
    <div ref={box} onKeyUp={follow}>
      <Tabs
        id={id}
        className="kit-tabs"
        size="small"
        activeKey={p.value}
        onChange={(to) => p.onValue(to)}
        items={p.items.map((t) => ({
          key: t.id,
          disabled: t.disabled,
          icon: t.done ? <Glyph name="check" /> : undefined,
          label: (
            <>
              {t.label}
              {t.done && p.doneLabel && <span className="kit-hidden">, {p.doneLabel}</span>}
            </>
          ),
        }))}
      />
    </div>
  )
}

// ─── Select ──────────────────────────────────────────────────────────────────

const words = (text: string, query: string): boolean => text.toLowerCase().includes(query.trim().toLowerCase())
function SelectRole(p: KitProps<'select'>): ReactNode {
  const id = useId(),
    [open, setOpen] = useState(false)
  const row = (o: SelectOption): object => ({
    value: o.value,
    label: o.label,
    disabled: o.disabled,
    description: o.description,
  })
  const groups = p.groups
    .map((g) => {
      const rows = [
        ...g.options.map(row),
        ...(g.loading ? [{ value: `loading:${g.id}`, label: p.loadingLabel, disabled: true, description: null }] : []),
      ]
      return g.label === null ? rows : [{ label: g.label, title: g.label, options: rows }]
    })
    .flat()
  const chosen = p.groups.flatMap((g) => g.options).find((o) => o.value === p.value)
  const change = (next: boolean): void => {
    setOpen(next)
    p.onOpenChange(next)
    if (next) for (const g of p.groups) if (!g.open) p.onGroupOpen(g.id) // its list does not fold
  }
  return (
    <div className="kit-field" onKeyDownCapture={keepWord}>
      {!p.hideLabel && (
        <span aria-hidden id={id}>
          {p.label}
        </span>
      )}
      {/* Ant Design writes the choice beside its field, which stays empty: a screen reader hears it from here. */}
      <span hidden id={`${id}v`}>
        {chosen?.label ?? p.placeholder}
      </span>
      <Select
        {...part('trigger')}
        aria-label={p.label}
        aria-describedby={`${id}v`}
        value={p.value ?? undefined}
        placeholder={open && p.search ? p.search.placeholder : p.placeholder}
        options={groups as never}
        disabled={p.disabled}
        size={SIZE[p.size]}
        variant={p.emphasis === 'quiet' ? 'borderless' : 'outlined'}
        open={open}
        onOpenChange={change}
        onChange={(value: string) => p.onValue(value)}
        virtual={false}
        popupMatchSelectWidth={false}
        notFoundContent={p.search?.empty}
        showSearch={
          p.search
            ? {
                filterOption: (query, o) => {
                  const one = o as unknown as { label?: string; description?: string | null }
                  return words(`${one.label} ${one.description ?? ''}`, query)
                },
              }
            : false
        }
        optionRender={(o) => {
          const { description } = o.data as { description?: string | null }
          return description ? (
            <span className="kit-lines">
              <span>{o.label}</span>
              <span className="kit-note">{description}</span>
            </span>
          ) : (
            o.label
          )
        }}
        onKeyDown={(e) => {
          if (open) escape(() => change(false))(e)
        }}
      />
    </div>
  )
}

/** Ant Design writes its styles in the head of the page: a chat in a shadow root needs a set of its own. */
const caches = new WeakMap<Node, ReturnType<typeof createCache>>()
function Styles({ root, children }: { root: Node; children: ReactNode }): ReactNode {
  if (!(root instanceof ShadowRoot)) return children
  if (!caches.has(root)) caches.set(root, createCache())
  return (
    <StyleProvider cache={caches.get(root)!} container={root}>
      {children}
    </StyleProvider>
  )
}
/** Everything that floats goes into the chat's layer, in the chat's reading direction. */
function framed<R extends Role>(Drawn: ComponentType<KitProps<R>>): ComponentType<KitProps<R>> {
  return function Framed(props) {
    const slot = useRoleSlot()
    return (
      <Styles root={slot.layer.getRootNode()}>
        <ConfigProvider direction={slot.dir} getPopupContainer={() => slot.layer}>
          <Drawn {...props} />
        </ConfigProvider>
      </Styles>
    )
  }
}
/** The roles, for a file of yours: defineKit({ contract: 1, name: 'mine', roles: { ...chatRoles, button: MyButton } }) */
export const chatRoles = {
  button: framed<'button'>(ButtonRole),
  actions: framed<'actions'>(ActionsRole),
  menu: framed<'menu'>(MenuRole),
  dialog: framed<'dialog'>(DialogRole),
  field: framed<'field'>(FieldRole),
  choice: framed<'choice'>(ChoiceRole),
  select: framed<'select'>(SelectRole),
  tabs: framed<'tabs'>(TabsRole),
}
export const antdKit = defineKit({
  contract: 1, // the contract this FILE was written for: do not raise it without taking the new file
  name: 'antd',
  roles: chatRoles,
})
