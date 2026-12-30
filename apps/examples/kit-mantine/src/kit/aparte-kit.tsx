// aparté's chat, drawn with this app's own Mantine components. The files are yours to edit: this one and its sheet.
import {
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
  type RefAttributes,
} from 'react'
import { createPortal } from 'react-dom'
import {
  ActionIcon,
  Badge,
  Button,
  Checkbox,
  CheckIcon,
  Combobox,
  DirectionContext,
  Group,
  InputBase,
  Kbd,
  Loader,
  MantineContext,
  MantineProvider,
  Menu,
  Modal,
  Radio,
  ScrollArea,
  Stack,
  Tabs,
  Text,
  Textarea,
  TextInput,
  Toolbar,
  Tooltip,
  VisuallyHidden,
  useCombobox,
  type ButtonProps,
  type MantineColor,
  type ToolbarToggleProps,
} from '@mantine/core'
import { defineKit, useRoleSlot, useText, type KitProps } from '@aparte/react/kit'
import {
  filterGroups,
  type Emphasis,
  type IconName,
  type MenuBody,
  type MenuEntry,
  type OpenCause,
  type RoleSlot,
  type Size,
  type Tone,
} from '@aparte/core/kit'
import './aparte-kit.css'

// ─── What aparté says, in Mantine's words ────────────────────────────────────

/** `undefined`: the theme's primary colour. */
const COLOR: Record<Tone, MantineColor | undefined> = {
  neutral: 'gray',
  primary: undefined,
  success: 'green',
  warning: 'yellow',
  danger: 'red.9',
}
/** As words, those colours are too pale to read: the chat's inks, which come from them. */
const INK: Record<Tone, string | undefined> = {
  neutral: undefined,
  primary: 'var(--aparte-primary-ink)',
  success: 'var(--aparte-success-ink)',
  warning: 'var(--aparte-warning-ink)',
  danger: 'var(--aparte-error-ink)',
}
const BUTTON: Record<Size, string> = { sm: 'xs', md: 'sm', lg: 'md' }
const ICON: Record<Size, string> = { sm: 'md', md: 'lg', lg: 'input-sm' }
const INPUT: Record<Size, string> = { sm: 'xs', md: 'sm', lg: 'md' }

function look(tone: Tone, emphasis: Emphasis, pressed: boolean | null = null): Pick<ButtonProps, 'variant' | 'color'> {
  if (pressed) return { variant: 'light', color: tone === 'neutral' ? undefined : COLOR[tone] }
  if (emphasis === 'quiet') return { variant: 'subtle', color: COLOR[tone] }
  if (tone === 'neutral') return emphasis === 'soft' ? { variant: 'default' } : { variant: 'filled' }
  return { variant: emphasis === 'soft' ? 'light' : 'filled', color: COLOR[tone] }
}

/** The app's own glyph, at the size of the place it is in. */
function Icon({ name }: { name: IconName }): ReactNode {
  const svg = useRoleSlot().icon(name)
  // The same object while the drawing is the same: a new one takes the icon from under the pointer, and the click is lost.
  const html = useMemo(() => ({ __html: svg }), [svg])
  return <span className="kit-icon" aria-hidden dangerouslySetInnerHTML={html} />
}
const icon = (name: IconName | null): ReactNode => name && <Icon name={name} />

/** Nothing clips the chat's layer: what opens has the whole window, and not what Mantine finds around the button. */
const WINDOW = { flip: { boundary: [] as Element[] }, shift: { boundary: [] as Element[] } }

/** Mantine closes with `onChange(false)` and no reason; the event it is handling says why. */
function cause(): OpenCause {
  const type = window.event?.type
  return type === 'keydown'
    ? 'escape'
    : type === 'click'
      ? 'trigger'
      : type === 'mousedown' || type === 'touchstart'
        ? 'outside'
        : 'other'
}
/** The Escape that closed something of ours is not the app's. */
const keepEscape = (event: React.KeyboardEvent): void => {
  if (event.key !== 'Escape') return
  event.preventDefault()
  event.stopPropagation()
}
/** An Escape that cancels a word being composed is the word's, not the list's: Safari sends it afterwards, with 229 alone. */
const keepWord = (e: React.KeyboardEvent): void => {
  if (e.key === 'Escape' && (e.nativeEvent.isComposing || e.keyCode === 229)) e.stopPropagation()
}
/** A choice is acting: what it leaves goes at once. */
const leaving = (slot: RoleSlot, duration: number) => ({ duration, exitDuration: slot.picked ? 0 : duration })

/**
 * Inside what floats: says it has left the page. Mantine's `onExitTransitionEnd` comes one render
 * before that, the focus still in it, and what it takes away then takes the focus along.
 */
function Left({ say }: { say(): void }): ReactNode {
  useEffect(() => say, [say])
  return null
}

const Hint = ({ id, children }: { id?: string; children: ReactNode }): ReactNode => (
  <Text span id={id} display="block" size="xs" c="var(--aparte-text-muted)" fw={400} lh={1.35}>
    {children}
  </Text>
)
const Mark = ({ children }: { children: ReactNode }): ReactNode => (
  <>
    {' '}
    <Badge component="span" size="xs" variant="default" tt="none">
      {children}
    </Badge>
  </>
)
const Keys = ({ children }: { children: ReactNode }): ReactNode => (
  <Kbd size="xs" aria-hidden style={{ whiteSpace: 'nowrap' }}>
    {children}
  </Kbd>
)
function Tip({ label, off, children }: { label: string; off?: boolean; children: ReactNode }): ReactNode {
  return (
    <Tooltip label={label} disabled={off} openDelay={400} portalProps={{ target: useRoleSlot().layer }}>
      {children}
    </Tooltip>
  )
}

// ─── The eight roles ─────────────────────────────────────────────────────────

function KitButton(b: KitProps<'button'>): ReactNode {
  const id = useId()
  const act = {
    'data-aparte-part': 'root',
    disabled: b.disabled,
    onClick: () => b.onAct(),
    'aria-pressed': b.pressed ?? undefined,
    'aria-expanded': b.expanded ?? undefined,
    'aria-keyshortcuts': b.keys ?? undefined,
    radius: b.shape === 'round' ? 'xl' : undefined,
    ...look(b.tone, b.emphasis, b.pressed),
  }
  if (b.iconOnly && b.icon) {
    return (
      <Tip label={b.description ? `${b.label}: ${b.description}` : b.label} off={b.disabled}>
        <ActionIcon size={ICON[b.size]} aria-label={b.label} {...act}>
          {icon(b.icon)}
        </ActionIcon>
      </Tip>
    )
  }
  const block = b.shape === 'block'
  // A round one with words is a suggestion, as long as its author writes it.
  const wraps = block || b.shape === 'round' || !!b.description
  return (
    <Button
      size={BUTTON[b.size]}
      fullWidth={block}
      justify={block ? 'flex-start' : undefined}
      leftSection={icon(b.icon)}
      rightSection={b.keys && <Keys>{b.keys}</Keys>}
      className={wraps ? 'kit-tall' : undefined}
      mod={{ block }}
      {...act}
      aria-label={b.description ? [b.label, b.badge].filter(Boolean).join(' ') : undefined}
      aria-describedby={b.description ? id : undefined}
    >
      <span>
        {b.label}
        {b.badge && <Mark>{b.badge}</Mark>}
        {b.description && <Hint id={id}>{b.description}</Hint>}
      </span>
    </Button>
  )
}

/** One button of a row: `Toolbar.Toggle` is the piece Mantine's toolbar moves the focus between. */
function RowButton({
  name,
  glyph,
  bare,
  open,
  ...props
}: {
  name: string
  glyph: IconName | null
  /** The icon alone. */ bare: boolean
  open?: boolean
  'data-aparte-part': string
  onClick?(): void
} & ToolbarToggleProps &
  RefAttributes<HTMLButtonElement>): ReactNode {
  const button = (
    <Toolbar.Toggle aria-label={bare ? name : undefined} autoWidth={!bare} {...props}>
      {icon(glyph)}
      {!bare && name}
    </Toolbar.Toggle>
  )
  return bare ? (
    <Tip label={name} off={open || props.disabled}>
      {button}
    </Tip>
  ) : (
    button
  )
}

function KitActions({ label, size, items, onAct }: KitProps<'actions'>): ReactNode {
  return (
    <Toolbar aria-label={label} className="kit-row" size={size} withBorder={false} variant="light">
      {items.map((a) => {
        const button = {
          name: a.label,
          glyph: a.icon,
          bare: a.iconOnly && a.icon !== null,
          disabled: a.disabled,
          active: a.pressed ?? undefined,
          'data-aparte-part': a.id,
          c: INK[a.tone],
        }
        return a.menu ? (
          <KitMenuBody key={a.id} label={a.label} body={a.menu}>
            <Menu.Target>
              <RowButton {...button} open={a.menu.open} />
            </Menu.Target>
          </KitMenuBody>
        ) : (
          <RowButton key={a.id} {...button} onClick={() => onAct(a.id)} />
        )
      })}
    </Toolbar>
  )
}

function Entry({ entry, onAct }: { entry: MenuEntry; onAct(id: string): void }): ReactNode {
  const [open, setOpen] = useState(false)
  if (entry.kind === 'separator') return <Menu.Divider role="separator" />
  if (entry.kind === 'group')
    return (
      <div role="group" aria-label={entry.label}>
        <Menu.Label>{entry.label}</Menu.Label>
        <Entries entries={entry.entries} onAct={onAct} />
      </div>
    )
  if (entry.kind === 'sub') {
    return (
      <Menu.Sub
        opened={open}
        onChange={setOpen}
        middlewares={{ ...WINDOW, shift: { ...WINDOW.shift, crossAxis: true } }}
      >
        <Menu.Sub.Target>
          {/* Mantine opens a sub-menu on hover and with the right arrow; Enter and a tap open it too. */}
          <Menu.Sub.Item data-aparte-part={entry.id} leftSection={icon(entry.icon)} onClick={() => setOpen(true)}>
            {entry.label}
          </Menu.Sub.Item>
        </Menu.Sub.Target>
        <Menu.Sub.Dropdown>
          <Entries entries={entry.entries} onAct={onAct} />
        </Menu.Sub.Dropdown>
      </Menu.Sub>
    )
  }
  const shared = {
    'data-aparte-part': entry.id,
    disabled: entry.disabled,
    closeMenuOnClick: false,
    color: entry.tone === 'neutral' ? undefined : COLOR[entry.tone],
    c: INK[entry.tone],
    rightSection: entry.keys && <Keys>{entry.keys}</Keys>,
    'aria-keyshortcuts': entry.keys ?? undefined,
  }
  const words = (
    <>
      {entry.label}
      {entry.description && <Hint>{entry.description}</Hint>}
    </>
  )
  return entry.checked === null ? (
    <Menu.Item leftSection={icon(entry.icon)} onClick={() => onAct(entry.id)} {...shared}>
      {words}
    </Menu.Item>
  ) : (
    <Menu.CheckboxItem checked={entry.checked} onChange={() => onAct(entry.id)} {...shared}>
      {words}
    </Menu.CheckboxItem>
  )
}
const Entries = ({ entries, onAct }: { entries: readonly MenuEntry[]; onAct(id: string): void }): ReactNode =>
  entries.map((entry, i) => <Entry key={'id' in entry ? entry.id : i} entry={entry} onAct={onAct} />)

function KitMenuBody({ label, body, children }: { label: string; body: MenuBody; children: ReactNode }): ReactNode {
  const slot = useRoleSlot()
  return (
    <Menu
      opened={body.open}
      onChange={(open) => body.onOpenChange(open, cause())}
      returnFocus={false}
      withInitialFocusPlaceholder={false}
      position="bottom-start"
      offset={4}
      middlewares={WINDOW}
      preventPositionChangeWhenVisible={false} // its entries may come once it is open
      shadow="md"
      portalProps={{ target: slot.layer }}
      transitionProps={leaving(slot, 150)}
    >
      {children}
      <Menu.Dropdown aria-label={label} aria-labelledby={undefined} onKeyDown={keepEscape}>
        <Left say={body.onClosed} />
        {body.entries ? (
          <Entries entries={body.entries} onAct={body.onAct} />
        ) : (
          <Menu.Label role="status">
            <Group gap="xs">
              <Loader size={12} />
              {body.loadingLabel}
            </Group>
          </Menu.Label>
        )}
      </Menu.Dropdown>
    </Menu>
  )
}

function KitMenu({ label, trigger, at, ...body }: KitProps<'menu'>): ReactNode {
  const { layer } = useRoleSlot()
  return (
    <KitMenuBody label={label} body={body}>
      {trigger ? (
        <Menu.Target>
          <Trigger {...trigger} open={body.open} />
        </Menu.Target>
      ) : (
        at &&
        createPortal(
          // Mantine opens a menu from an element, never from a point: a dot, there.
          <Menu.Target>
            <span key={`${at.x} ${at.y}`} style={{ position: 'fixed', left: at.x, top: at.y }} />
          </Menu.Target>,
          layer,
        )
      )}
    </KitMenuBody>
  )
}
function Trigger({
  label,
  icon: glyph,
  iconOnly,
  size,
  open,
  ...props
}: NonNullable<KitProps<'menu'>['trigger']> & { open: boolean } & RefAttributes<HTMLButtonElement>): ReactNode {
  const shared = { 'data-aparte-part': 'trigger', variant: 'subtle', color: 'gray', ...props }
  return iconOnly && glyph ? (
    <Tip label={label} off={open}>
      <ActionIcon size={ICON[size]} aria-label={label} {...shared}>
        {icon(glyph)}
      </ActionIcon>
    </Tip>
  ) : (
    <Button size={BUTTON[size]} leftSection={icon(glyph)} {...shared}>
      {label}
    </Button>
  )
}

function KitDialog(d: KitProps<'dialog'>): ReactNode {
  const slot = useRoleSlot()
  const alert = d.kind === 'alert'
  return (
    <Modal.Root
      opened={d.open}
      size={d.size}
      centered
      returnFocus={false}
      portalProps={{ target: slot.layer }}
      transitionProps={leaving(slot, 200)}
      closeOnClickOutside={false}
      closeOnEscape={false}
      onClose={() => d.onOpenChange(false, 'close')}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
          keepEscape(e)
          d.onOpenChange(false, 'escape')
        }
      }}
    >
      {/* A click on the veil leaves the focus inside: the Escape above is heard there. */}
      <Modal.Overlay
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          if (!alert) d.onOpenChange(false, 'outside')
        }}
      />
      {/* Mantine writes `role="dialog"` after what it is given: a question says what it is on the element. */}
      <Modal.Content
        ref={(el) => {
          el?.setAttribute('role', alert ? 'alertdialog' : 'dialog')
        }}
        // Two Mantine modals open at once both close on one Escape: with this mark, a menu's, the app's leaves us the key.
        data-mantine-escape-popover
      >
        <Left say={d.onClosed} />
        <Modal.Header>
          <Modal.Title fw={600}>{d.title}</Modal.Title>
          {!alert && <Modal.CloseButton data-aparte-part="close" aria-label={d.closeLabel} />}
        </Modal.Header>
        <Modal.Body>
          {d.description && (
            <Text size="sm" c={alert ? undefined : 'var(--aparte-text-muted)'}>
              {d.description}
            </Text>
          )}
          {d.content}
          {d.actions.length > 0 && (
            <Group justify="flex-end" gap="sm" mt="lg">
              {d.actions.map((a) => (
                <Button
                  key={a.id}
                  data-aparte-part={a.id}
                  data-autofocus={(alert && a.safe) || undefined}
                  disabled={a.disabled}
                  onClick={() => d.onAct(a.id)}
                  {...look(a.tone, a.emphasis)}
                >
                  {a.label}
                </Button>
              ))}
            </Group>
          )}
        </Modal.Body>
      </Modal.Content>
    </Modal.Root>
  )
}

function KitField(f: KitProps<'field'>): ReactNode {
  const [text, type] = useText(f)
  const props = {
    'data-aparte-part': 'input',
    value: text,
    size: INPUT[f.size],
    disabled: f.disabled,
    placeholder: f.placeholder ?? undefined,
    maxLength: f.maxLength ?? undefined,
    label: f.hideLabel ? undefined : f.label,
    'aria-label': f.hideLabel ? f.label : undefined,
    description: f.help,
    error: f.error,
    // Mantine's own mark: a dialog around the field leaves it this Escape.
    'data-mantine-stop-propagation': f.onEscape ? true : undefined,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => type(e.target.value),
    onBlur: f.onLeave,
    onKeyDown: (e: React.KeyboardEvent) => {
      const act = e.key === 'Enter' && !(f.multiline && e.shiftKey) ? f.onEnter : e.key === 'Escape' ? f.onEscape : null
      if (!act || e.nativeEvent.isComposing || e.keyCode === 229) return
      e.preventDefault()
      if (e.key === 'Escape') e.stopPropagation()
      act()
    },
  }
  return f.multiline ? <Textarea autosize minRows={2} maxRows={8} {...props} /> : <TextInput {...props} />
}

function KitChoice(c: KitProps<'choice'>): ReactNode {
  const One = c.multiple ? Checkbox : Radio
  const id = useId()
  const options = (
    <Stack gap="xs" mt={c.hideLabel ? 0 : 'xs'} mb={c.error ? 'xs' : 0}>
      {c.options.map((o, n) => (
        <One
          key={o.value}
          value={o.value}
          data-aparte-part={o.value}
          disabled={c.disabled || o.disabled}
          classNames={{ labelWrapper: 'kit-line', label: 'kit-line' }}
          aria-describedby={o.description ? `${id}${n}` : undefined}
          aria-keyshortcuts={o.keys ?? undefined}
          // The second line too: Mantine's own `description` is out of the label, where a press answers nothing.
          label={
            <>
              {o.label}
              {o.badge && <Mark>{o.badge}</Mark>}
              {o.keys && (
                <>
                  {' '}
                  <Keys>{o.keys}</Keys>
                </>
              )}
              {o.description && (
                <span aria-hidden>
                  <Hint id={`${id}${n}`}>{o.description}</Hint>
                </span>
              )}
            </>
          }
        />
      ))}
    </Stack>
  )
  const group = {
    label: c.hideLabel ? <VisuallyHidden>{c.label}</VisuallyHidden> : c.label,
    error: c.error,
    children: options,
  }
  return c.multiple ? (
    <Checkbox.Group {...group} value={[...c.value]} onChange={(value) => c.onValue(value)} />
  ) : (
    <Radio.Group {...group} value={c.value[0] ?? null} onChange={(value) => c.onValue([value])} />
  )
}

function KitSelect(s: KitProps<'select'>): ReactNode {
  const { layer } = useRoleSlot()
  const [query, setQuery] = useState('')
  const box = useCombobox({
    onDropdownOpen() {
      s.onOpenChange(true)
      for (const group of s.groups) if (!group.open) s.onGroupOpen(group.id) // Mantine's groups do not fold
      if (s.search) box.focusSearchInput()
      box.updateSelectedOptionIndex('active', { scrollIntoView: true })
    },
    onDropdownClose() {
      s.onOpenChange(false)
      box.resetSelectedOption()
      setQuery('')
    },
  })
  const groups = filterGroups(s.groups, query)
  const { selectFirstOption } = box
  useEffect(() => {
    if (query) selectFirstOption()
  }, [query, selectFirstOption])
  const chosen = s.groups.flatMap((g) => g.options).find((o) => o.value === s.value)
  const trigger = {
    'data-aparte-part': 'trigger',
    disabled: s.disabled,
    onClick: () => box.toggleDropdown(),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (box.dropdownOpened) keepEscape(e)
    },
  }
  const quiet = s.emphasis === 'quiet'
  return (
    // Around the list too, which hears it as React does, wherever it is drawn: Mantine closes on any Escape.
    <div style={{ display: 'contents' }} onKeyDownCapture={keepWord}>
      <Combobox
        store={box}
        size={INPUT[s.size]}
        position="bottom-start"
        shadow="md"
        width="max-content"
        portalProps={{ target: layer }}
        middlewares={{
          ...WINDOW,
          size: {
            apply: ({ rects, elements }) => {
              elements.floating.style.minWidth = `${Math.max(rects.reference.width, 240)}px`
            },
          },
        }}
        onOptionSubmit={(value) => {
          s.onValue(value)
          box.closeDropdown()
          box.focusTarget()
        }}
      >
        <Combobox.Target targetType="button" withExpandedAttribute>
          {quiet ? (
            <Button
              size={BUTTON[s.size]}
              variant="subtle"
              color="gray"
              rightSection={<Combobox.Chevron />}
              aria-label={s.label}
              {...trigger}
            >
              {chosen?.label ?? s.placeholder}
            </Button>
          ) : (
            <InputBase
              component="button"
              type="button"
              pointer
              size={INPUT[s.size]}
              variant={s.emphasis === 'solid' ? 'filled' : 'default'}
              rightSection={<Combobox.Chevron />}
              rightSectionPointerEvents="none"
              label={s.hideLabel ? undefined : s.label}
              aria-label={s.hideLabel ? s.label : undefined}
              {...trigger}
            >
              {chosen?.label ?? (
                <Text span inherit c="var(--aparte-text-muted)">
                  {s.placeholder}
                </Text>
              )}
            </InputBase>
          )}
        </Combobox.Target>
        <Combobox.Dropdown onKeyDown={keepEscape}>
          {s.search && (
            <Combobox.Search
              value={query}
              onChange={(e) => setQuery(e.currentTarget.value)}
              placeholder={s.search.placeholder}
              aria-label={s.search.placeholder}
            />
          )}
          <Combobox.Options aria-label={s.label}>
            <ScrollArea.Autosize mah={260} type="scroll">
              {groups.map((g) => (
                <Combobox.Group key={g.id} label={g.label}>
                  {g.options.map((o) => (
                    <Combobox.Option key={o.value} value={o.value} disabled={o.disabled} active={o.value === s.value}>
                      <Group gap="xs" wrap="nowrap" justify="space-between">
                        <span>
                          {o.label}
                          {o.description && <Hint>{o.description}</Hint>}
                        </span>
                        {o.value === s.value && <CheckIcon size={12} />}
                      </Group>
                    </Combobox.Option>
                  ))}
                  {g.loading && (
                    <Combobox.Empty role="status">
                      <Group gap="xs" justify="center">
                        <Loader size={12} />
                        {s.loadingLabel}
                      </Group>
                    </Combobox.Empty>
                  )}
                </Combobox.Group>
              ))}
              {s.search && groups.length === 0 && <Combobox.Empty>{s.search.empty}</Combobox.Empty>}
            </ScrollArea.Autosize>
          </Combobox.Options>
        </Combobox.Dropdown>
      </Combobox>
    </div>
  )
}

function KitTabs(t: KitProps<'tabs'>): ReactNode {
  // Mantine chooses the tab an arrow reaches by a click of its own, and a click goes on into the question: here the focus asks.
  const arrow = useRef(false)
  return (
    <Tabs
      value={t.value}
      activateTabWithKeyboard={false}
      onChange={(id) => {
        if (id !== null) t.onValue(id)
      }}
    >
      <Tabs.List
        aria-label={t.label}
        onKeyDownCapture={(e) => {
          arrow.current = /^(Arrow.+|Home|End)$/.test(e.key)
        }}
        onKeyUpCapture={() => {
          arrow.current = false
        }}
      >
        {t.items.map((i) => (
          <Tabs.Tab
            key={i.id}
            value={i.id}
            id={i.tabId}
            aria-controls={i.panelId}
            data-aparte-part={i.id}
            disabled={i.disabled}
            onFocus={() => {
              if (arrow.current && i.id !== t.value) t.onValue(i.id)
            }}
            rightSection={i.done && <CheckIcon size={10} color="var(--mantine-color-green-filled)" />}
          >
            {i.label}
            {i.done && t.doneLabel && <VisuallyHidden>, {t.doneLabel}</VisuallyHidden>}
          </Tabs.Tab>
        ))}
      </Tabs.List>
    </Tabs>
  )
}

// ─── The kit ─────────────────────────────────────────────────────────────────

/**
 * Around each role: the reading direction of the chat, which Mantine takes from a context and not
 * from the page; and Mantine itself for a chat written as a tag, which has no place in the tree.
 */
function inMantine<P extends object>(Role: ComponentType<P>): ComponentType<P> {
  return function InMantine(props) {
    const { dir } = useRoleSlot()
    const direction = useMemo(() => ({ dir, setDirection() {}, toggleDirection() {} }), [dir])
    const drawn = (
      <DirectionContext value={direction}>
        <Role {...props} />
      </DirectionContext>
    )
    return useContext(MantineContext) ? (
      drawn
    ) : (
      <MantineProvider withCssVariables={false} getRootElement={() => undefined}>
        {drawn}
      </MantineProvider>
    )
  }
}
/** The roles, for a file of yours: defineKit({ contract: 1, name: 'mine', roles: { ...chatRoles, button: MyButton } }) */
export const chatRoles = {
  button: inMantine(KitButton),
  actions: inMantine(KitActions),
  menu: inMantine(KitMenu),
  dialog: inMantine(KitDialog),
  field: inMantine(KitField),
  choice: inMantine(KitChoice),
  select: inMantine(KitSelect),
  tabs: inMantine(KitTabs),
}
export const mantineKit = defineKit({
  contract: 1, // the contract this FILE was written for: do not raise it without taking the new file
  name: 'mantine',
  roles: chatRoles,
})
