// aparté's chat, drawn with this app's own MUI components. The files are yours to edit: this one and its sheet.
import {
  forwardRef,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import createCache, { type EmotionCache } from '@emotion/cache'
import { CacheProvider } from '@emotion/react'
import Autocomplete from '@mui/material/Autocomplete'
import Button from '@mui/material/Button'
import Checkbox from '@mui/material/Checkbox'
import Chip from '@mui/material/Chip'
import CircularProgress from '@mui/material/CircularProgress'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogContentText from '@mui/material/DialogContentText'
import DialogTitle from '@mui/material/DialogTitle'
import Divider from '@mui/material/Divider'
import FormControl from '@mui/material/FormControl'
import FormControlLabel from '@mui/material/FormControlLabel'
import FormGroup from '@mui/material/FormGroup'
import FormHelperText from '@mui/material/FormHelperText'
import FormLabel from '@mui/material/FormLabel'
import IconButton, { type IconButtonProps } from '@mui/material/IconButton'
import ListItemIcon from '@mui/material/ListItemIcon'
import ListItemText from '@mui/material/ListItemText'
import ListSubheader from '@mui/material/ListSubheader'
import Menu, { type MenuProps } from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import Radio from '@mui/material/Radio'
import RadioGroup from '@mui/material/RadioGroup'
import Stack from '@mui/material/Stack'
import Tab from '@mui/material/Tab'
import Tabs from '@mui/material/Tabs'
import TextField from '@mui/material/TextField'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import { useForkRef } from '@mui/material/utils'
import { ThemeProvider, useTheme, type Theme } from '@mui/material/styles'
import rtlPlugin from '@mui/stylis-plugin-rtl'
import { prefixer } from 'stylis'
import type { MenuBody, MenuEntry, Role, SelectGroup, SelectOption, Size, Tone } from '@aparte/core'
import { defineKit, useRoleSlot, useText, type KitProps } from '@aparte/react/kit'
import './aparte-kit.css'

const SIZE = { sm: 'small', md: 'medium', lg: 'large' } as const satisfies Record<Size, string>
const COLOR = {
  neutral: 'inherit',
  primary: 'primary',
  success: 'success',
  warning: 'warning',
  danger: 'error',
} as const satisfies Record<Tone, string>
const VARIANT = { quiet: 'text', soft: 'outlined', solid: 'contained' } as const
const part = (id: string): object => ({ 'data-aparte-part': id })

function Glyph({ name }: { name: string | null }): ReactNode {
  const svg = useRoleSlot().icon(name ?? '')
  // The same object while the drawing is the same: React writes a new one again, and a press on an icon
  // written again before the release is no click.
  const html = useMemo(() => ({ __html: svg }), [svg])
  // MuiSvgIcon refuses a ready-made SVG (`children` is always set): its class, not its component.
  return svg && <span className="MuiSvgIcon-root kit-glyph" aria-hidden dangerouslySetInnerHTML={html} />
}
const Keys = ({ keys }: { keys: string }): ReactNode => (
  <Typography component="kbd" variant="caption" className="kit-keys">
    {keys}
  </Typography>
)

const onScreen = (el: Element | null | undefined): el is Element => !!el && el.getBoundingClientRect().width > 0
/** MUI complains of a button that has just been taken away with its message: what hung on it hangs on the page, and goes. */
const anchor = (el: Element | null | undefined): Element => (onScreen(el) ? el : document.documentElement)

/** What a small icon button is, in the three places that have one: alone, in a row, on a menu. */
interface IconActProps extends Omit<IconButtonProps, 'size' | 'color'> {
  label: string
  icon: string | null
  tone: Tone
  size: Size
  solid?: boolean
  hint?: string
}
const IconAct = forwardRef<HTMLButtonElement, IconActProps>(function IconAct(
  { label, icon, tone, size, solid = false, hint = label, ...rest },
  ref,
) {
  const { layer } = useRoleSlot()
  const own = useRef<HTMLButtonElement>(null)
  // Where the button is, asked when the tooltip is placed: the button may have left between two drawings.
  const at = useRef({ getBoundingClientRect: () => anchor(own.current).getBoundingClientRect() })
  const button = (
    <IconButton
      {...rest}
      ref={useForkRef(own, ref)}
      aria-label={label}
      size={SIZE[size]}
      color={COLOR[tone]}
      className={solid ? `kit-solid kit-solid-${COLOR[tone]}` : undefined}
    >
      <Glyph name={icon} />
    </IconButton>
  )
  // A disabled button gives no events: MUI asks for a span around it.
  return (
    <Tooltip title={hint} disableInteractive slotProps={{ popper: { container: layer, anchorEl: at.current } }}>
      {rest.disabled ? <span>{button}</span> : button}
    </Tooltip>
  )
})

function KitButton(p: KitProps<'button'>): ReactNode {
  const id = useId()
  const common = {
    ...part('root'),
    disabled: p.disabled,
    onClick: () => p.onAct(),
    'aria-pressed': p.pressed ?? undefined,
    'aria-expanded': p.expanded ?? undefined,
    'aria-keyshortcuts': p.keys ?? undefined,
  }
  if (p.iconOnly) {
    return (
      <IconAct
        {...common}
        label={p.label}
        icon={p.icon}
        tone={p.pressed && p.tone === 'neutral' ? 'primary' : p.tone}
        size={p.size}
        solid={p.emphasis === 'solid'}
        hint={p.description ? `${p.label}: ${p.description}` : p.label}
      />
    )
  }
  return (
    <Button
      {...common}
      aria-labelledby={p.badge ? `${id}l ${id}b` : `${id}l`}
      aria-describedby={p.description ? `${id}d` : undefined}
      variant={VARIANT[p.emphasis]}
      color={p.pressed && p.tone === 'neutral' ? 'primary' : COLOR[p.tone]}
      size={SIZE[p.size]}
      fullWidth={p.shape === 'block'}
      startIcon={p.icon ? <Glyph name={p.icon} /> : undefined}
      className={`kit-button kit-${p.shape}`}
    >
      <span className="kit-body">
        <span id={`${id}l`}>{p.label}</span>
        {p.description && (
          <Typography component="span" variant="caption" id={`${id}d`} className="kit-description">
            {p.description}
          </Typography>
        )}
      </span>
      {p.badge && <Chip component="span" size="small" label={p.badge} id={`${id}b`} />}
      {p.keys && <Keys keys={p.keys} />}
    </Button>
  )
}

const partOf = (el: Element): string | null =>
  el.closest('[data-aparte-part]')?.getAttribute('data-aparte-part') ?? null
/** MUI has no toolbar of its own (its Toolbar is a layout): one tab stop, the arrows, Home and End are written here. */
function KitActions({ label, size, items, onAct }: KitProps<'actions'>): ReactNode {
  const { dir } = useRoleSlot()
  const row = useRef<HTMLDivElement>(null)
  const [stop, setStop] = useState<string | null>(null)
  const usable = items.filter((item) => !item.disabled)
  const current = usable.find((item) => item.id === stop)?.id ?? usable[0]?.id
  const walk = (e: KeyboardEvent): void => {
    const at = usable.findIndex((item) => item.id === partOf(e.target as Element))
    if (at < 0 || !row.current!.contains(e.target as Node)) return // a menu of the row, drawn in the layer
    const [next, back] = dir === 'rtl' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowRight', 'ArrowLeft']
    const to = {
      [next]: (at + 1) % usable.length,
      [back]: (at + usable.length - 1) % usable.length,
      Home: 0,
      End: usable.length - 1,
    }[e.key]
    if (to === undefined) return
    e.preventDefault()
    row.current!.querySelector<HTMLElement>(`[data-aparte-part="${CSS.escape(usable[to]!.id)}"]`)?.focus()
  }
  return (
    <Stack
      direction="row"
      role="toolbar"
      aria-label={label}
      className="kit-row"
      ref={row}
      onFocus={(e) => {
        const id = partOf(e.target)
        if (id) setStop(id)
      }}
      onKeyDown={walk}
    >
      {items.map((item) => (
        <RowItem key={item.id} item={item} size={size} onAct={onAct} tabIndex={item.id === current ? 0 : -1} />
      ))}
    </Stack>
  )
}
function RowItem({
  item,
  size,
  onAct,
  tabIndex,
}: {
  item: KitProps<'actions'>['items'][number]
  size: Size
  tabIndex: number
  onAct(id: string): void
}): ReactNode {
  const [button, setButton] = useState<HTMLElement | null>(null)
  const { menu } = item
  const common = {
    ...part(item.id),
    tabIndex,
    disabled: item.disabled,
    'aria-pressed': item.pressed ?? undefined,
    ...(menu ? { 'aria-haspopup': 'menu' as const, 'aria-expanded': menu.open } : {}),
    onClick: () => (menu ? menu.onOpenChange(!menu.open, 'trigger') : onAct(item.id)),
  }
  const tone = item.pressed && item.tone === 'neutral' ? 'primary' : item.tone
  return (
    <>
      {item.iconOnly ? (
        <IconAct {...common} ref={setButton} label={item.label} icon={item.icon} tone={tone} size={size} />
      ) : (
        <Button
          {...common}
          ref={setButton}
          size={SIZE[size]}
          color={COLOR[tone]}
          startIcon={item.icon ? <Glyph name={item.icon} /> : undefined}
        >
          {item.label}
        </Button>
      )}
      {menu && <Floating menu={menu} label={item.label} on={button} />}
    </>
  )
}

// ─── Menus ───────────────────────────────────────────────────────────────────

function KitMenu(p: KitProps<'menu'>): ReactNode {
  const [button, setButton] = useState<HTMLElement | null>(null)
  const { trigger, at } = p
  const common = {
    ...part('trigger'),
    ref: setButton,
    'aria-haspopup': 'menu' as const,
    'aria-expanded': p.open,
    onClick: () => p.onOpenChange(!p.open, 'trigger'),
  }
  return (
    <>
      {trigger &&
        (trigger.iconOnly ? (
          <IconAct
            {...common}
            label={trigger.label}
            icon={trigger.icon}
            disabled={trigger.disabled}
            tone="neutral"
            size={trigger.size}
          />
        ) : (
          <Button
            {...common}
            disabled={trigger.disabled}
            size={SIZE[trigger.size]}
            color="inherit"
            startIcon={trigger.icon ? <Glyph name={trigger.icon} /> : undefined}
          >
            {trigger.label}
          </Button>
        ))}
      <Floating
        menu={p}
        label={p.label}
        {...(trigger
          ? { on: button }
          : {
              anchorReference: 'anchorPosition' as const,
              anchorPosition: at ? { left: at.x, top: at.y } : { left: 0, top: 0 },
            })}
      />
    </>
  )
}

const CAUSE = { escapeKeyDown: 'escape', backdropClick: 'outside', tabKeyDown: 'other' } as const

/** After a choice what it was made in leaves at once: MUI times its exits itself, the chat cannot cut them. */
const leave = (slot: ReturnType<typeof useRoleSlot>): { transitionDuration?: number } =>
  slot.picked ? { transitionDuration: 0 } : {}

/** `on`: the button it opens from; without one, `place` says the point. */
function Floating({
  menu,
  label,
  on,
  ...place
}: { menu: MenuBody; label: string; on?: HTMLElement | null } & Partial<MenuProps>): ReactNode {
  const slot = useRoleSlot()
  return (
    <Menu
      {...place}
      {...(on === undefined ? {} : { anchorEl: () => anchor(on) })}
      open={menu.open && (on === undefined || onScreen(on))}
      variant="menu"
      container={slot.layer}
      {...leave(slot)}
      onClose={(e: Event, reason: keyof typeof CAUSE) => {
        e.preventDefault()
        menu.onOpenChange(false, CAUSE[reason])
      }}
      slotProps={{ list: { 'aria-label': label, dense: true }, transition: { onExited: () => menu.onClosed() } }}
    >
      {menu.entries ? (
        <Entries entries={menu.entries} onAct={menu.onAct} />
      ) : (
        <MenuItem disabled>
          <ListItemIcon>
            <CircularProgress size={16} />
          </ListItemIcon>
          {menu.loadingLabel}
        </MenuItem>
      )}
    </Menu>
  )
}

function Entries({ entries, onAct }: { entries: readonly MenuEntry[]; onAct(id: string): void }): ReactNode {
  return entries.map((entry, i) => {
    if (entry.kind === 'separator') return <Divider key={i} component="li" />
    if (entry.kind === 'sub') return <Sub key={entry.id} entry={entry} onAct={onAct} />
    if (entry.kind === 'group') {
      return [
        <ListSubheader key={i} role="presentation" className="kit-group">
          {entry.label}
        </ListSubheader>,
        <Entries key={`${i}e`} entries={entry.entries} onAct={onAct} />,
      ]
    }
    return (
      <MenuItem
        key={entry.id}
        {...part(entry.id)}
        disabled={entry.disabled}
        selected={entry.checked === true}
        onClick={() => onAct(entry.id)}
        {...(entry.checked === null ? {} : { role: 'menuitemcheckbox', 'aria-checked': entry.checked })}
        aria-keyshortcuts={entry.keys ?? undefined}
        className={entry.tone === 'neutral' ? undefined : `kit-tone-${COLOR[entry.tone]}`}
      >
        {(entry.icon || entry.checked !== null) && (
          <ListItemIcon>
            {entry.icon ? <Glyph name={entry.icon} /> : entry.checked && <Glyph name="check" />}
          </ListItemIcon>
        )}
        <ListItemText primary={entry.label} secondary={entry.description} />
        {entry.keys && (
          <span aria-hidden className="kit-entry-keys">
            <Keys keys={entry.keys} />
          </span>
        )}
        {entry.icon && entry.checked && <Glyph name="check" />}
      </MenuItem>
    )
  })
}

/** MUI has no sub-menu: a second Menu beside its entry, with the keys the pattern asks for. */
function Sub({ entry, onAct }: { entry: Extract<MenuEntry, { kind: 'sub' }>; onAct(id: string): void }): ReactNode {
  const slot = useRoleSlot()
  const item = useRef<HTMLLIElement>(null)
  const [open, setOpen] = useState(false)
  const [inwards, outwards] = slot.dir === 'rtl' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowRight', 'ArrowLeft']
  const [near, far] = slot.dir === 'rtl' ? (['left', 'right'] as const) : (['right', 'left'] as const)
  return (
    <>
      <MenuItem
        ref={item}
        {...part(entry.id)}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === inwards) {
            e.preventDefault()
            setOpen(true)
          }
        }}
      >
        {entry.icon && (
          <ListItemIcon>
            <Glyph name={entry.icon} />
          </ListItemIcon>
        )}
        <ListItemText primary={entry.label} />
        <span className="kit-chevron">
          <Glyph name="nextBranch" />
        </span>
      </MenuItem>
      <Menu
        open={open}
        onClose={(e: Event) => {
          e.preventDefault()
          setOpen(false)
        }}
        {...leave(slot)}
        anchorEl={() => item.current!}
        container={slot.layer}
        anchorOrigin={{ vertical: 'top', horizontal: near }}
        transformOrigin={{ vertical: 'top', horizontal: far }}
        slotProps={{ list: { 'aria-label': entry.label, dense: true } }}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === outwards) setOpen(false)
        }}
      >
        <Entries entries={entry.entries} onAct={onAct} />
      </Menu>
    </>
  )
}

// ─── Dialog ──────────────────────────────────────────────────────────────────

const WIDTH = { sm: 'xs', md: 'sm', lg: 'md' } as const

function KitDialog(p: KitProps<'dialog'>): ReactNode {
  const slot = useRoleSlot()
  const id = useId()
  const alert = p.kind === 'alert'
  return (
    <Dialog
      open={p.open}
      container={slot.layer}
      {...leave(slot)}
      fullWidth
      maxWidth={WIDTH[p.size]}
      role={alert ? 'alertdialog' : 'dialog'}
      aria-describedby={p.description ? id : undefined}
      onClose={(e: Event, reason) => {
        e.preventDefault()
        if (!alert || reason === 'escapeKeyDown')
          p.onOpenChange(false, reason === 'escapeKeyDown' ? 'escape' : 'outside')
      }}
      // A press on the veil does not take the focus out of the box: Enter goes on answering.
      onMouseDown={(e) => {
        if (!(e.target as Element).closest('[role=alertdialog], [role=dialog]')) e.preventDefault()
      }}
      slotProps={{ transition: { onExited: () => p.onClosed() } }}
    >
      <DialogTitle className="kit-title">
        <span>{p.title}</span>
        {!alert && (
          <IconButton
            {...part('close')}
            aria-label={p.closeLabel}
            onClick={() => p.onOpenChange(false, 'close')}
            edge="end"
          >
            <Glyph name="close" />
          </IconButton>
        )}
      </DialogTitle>
      {(p.description || p.content) && (
        <DialogContent>
          {p.description && <DialogContentText id={id}>{p.description}</DialogContentText>}
          {p.content}
        </DialogContent>
      )}
      {p.actions.length > 0 && (
        <DialogActions>
          {p.actions.map((a) => (
            <Button
              key={a.id}
              {...part(a.id)}
              autoFocus={alert && a.safe}
              disabled={a.disabled}
              color={a.emphasis === 'solid' ? COLOR[a.tone] : a.tone === 'neutral' ? 'primary' : COLOR[a.tone]}
              variant={a.emphasis === 'solid' ? 'contained' : 'text'}
              onClick={() => p.onAct(a.id)}
            >
              {a.label}
            </Button>
          ))}
        </DialogActions>
      )}
    </Dialog>
  )
}

// ─── Fields ──────────────────────────────────────────────────────────────────

function KitField(p: KitProps<'field'>): ReactNode {
  const [text, type] = useText(p)
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.nativeEvent.isComposing) return
    const act = e.key === 'Escape' ? p.onEscape : e.key === 'Enter' && !(p.multiline && e.shiftKey) ? p.onEnter : null
    if (!act) return
    e.preventDefault()
    if (e.key === 'Escape') e.stopPropagation()
    act()
  }
  return (
    <TextField
      fullWidth
      value={text}
      onChange={(e) => type(e.target.value)}
      onBlur={() => p.onLeave()}
      onKeyDown={onKeyDown}
      label={p.hideLabel ? undefined : p.label}
      placeholder={p.placeholder ?? undefined}
      multiline={p.multiline}
      minRows={p.multiline ? 3 : undefined}
      size={p.size === 'lg' ? 'medium' : 'small'}
      disabled={p.disabled}
      error={p.error !== null}
      helperText={[p.help, p.error].filter(Boolean).join(' ') || undefined}
      slotProps={{
        htmlInput: {
          ...part('input'),
          'aria-label': p.hideLabel ? p.label : undefined,
          maxLength: p.maxLength ?? undefined,
        },
      }}
    />
  )
}

function KitChoice(p: KitProps<'choice'>): ReactNode {
  const id = useId()
  const Group = p.multiple ? FormGroup : RadioGroup
  const pick = (value: string, on: boolean): void =>
    p.onValue(
      p.multiple ? p.options.map((o) => o.value).filter((v) => (v === value ? on : p.value.includes(v))) : [value],
    )
  return (
    <FormControl component="fieldset" error={p.error !== null} disabled={p.disabled} fullWidth>
      {!p.hideLabel && (
        <FormLabel component="legend" id={`${id}l`}>
          {p.label}
        </FormLabel>
      )}
      <Group
        {...(p.multiple ? { role: 'group' } : { value: p.value[0] ?? '' })}
        aria-label={p.hideLabel ? p.label : undefined}
        aria-labelledby={p.hideLabel ? undefined : `${id}l`}
        aria-describedby={p.error ? `${id}e` : undefined}
      >
        {p.options.map((o, i) => {
          const input = {
            ...part(o.value),
            'aria-describedby': o.description ? `${id}${i}` : undefined,
            'aria-keyshortcuts': o.keys ?? undefined,
          }
          const common = {
            size: 'small' as const,
            onChange: (_: unknown, on: boolean) => pick(o.value, on),
            slotProps: { input },
          }
          return (
            <FormControlLabel
              key={o.value}
              value={o.value}
              disabled={p.disabled || o.disabled}
              className="kit-option"
              control={
                p.multiple ? <Checkbox {...common} checked={p.value.includes(o.value)} /> : <Radio {...common} />
              }
              label={
                <span className="kit-option-label">
                  <span className="kit-body">
                    <span>
                      {o.label}
                      {o.badge && (
                        <>
                          {' '}
                          <Chip component="span" size="small" label={o.badge} />
                        </>
                      )}
                    </span>
                    {o.description && (
                      <Typography component="span" variant="body2" color="textSecondary" id={`${id}${i}`} aria-hidden>
                        {o.description}
                      </Typography>
                    )}
                  </span>
                  {o.keys && (
                    <span aria-hidden>
                      <Keys keys={o.keys} />
                    </span>
                  )}
                </span>
              }
            />
          )
        })}
      </Group>
      {p.error && <FormHelperText id={`${id}e`}>{p.error}</FormHelperText>}
    </FormControl>
  )
}

// ─── Lists ───────────────────────────────────────────────────────────────────

interface Row extends SelectOption {
  group: string
}
/** MUI cannot fold a group: every group is asked for as the list opens, and one still loading says so in a row. */
const rows = (groups: readonly SelectGroup[], loading: string): Row[] =>
  groups.flatMap((g) => [
    ...g.options.map((o) => ({ ...o, group: g.label ?? '' })),
    ...(g.loading
      ? [{ value: `loading:${g.id}`, label: loading, description: null, disabled: true, group: g.label ?? '' }]
      : []),
  ])
const openAll = (p: KitProps<'select'>): void => {
  p.onOpenChange(true)
  for (const g of p.groups) if (!g.open) p.onGroupOpen(g.id)
}

/** An Escape that cancels a word being composed is the word's, not the list's: Safari sends it afterwards, with 229 alone. */
const keepWord = (e: KeyboardEvent): void => {
  if (e.key === 'Escape' && (e.nativeEvent.isComposing || e.keyCode === 229)) e.stopPropagation()
}
function KitSelect(p: KitProps<'select'>): ReactNode {
  const { layer } = useRoleSlot()
  const [open, setOpen] = useState(false)
  /** What is looked for, while the list is open; `null`: the field says the choice. */
  const [typed, setTyped] = useState<string | null>(null)
  const all = rows(p.groups, p.loadingLabel)
  const found = all.find((o) => o.value === p.value)
  // The same object while the choice is the same: MUI writes a new one in the field, over what is being typed there.
  const chosen = useMemo(() => found ?? null, [found?.value, found?.label])
  const change = (next: boolean): void => {
    setOpen(next)
    setTyped(null)
    if (next) openAll(p)
    else p.onOpenChange(false)
  }
  const quiet = p.emphasis === 'quiet'
  const look = {
    variant: quiet ? ('standard' as const) : ('outlined' as const),
    size: p.size === 'lg' ? ('medium' as const) : ('small' as const),
    label: p.hideLabel ? undefined : p.label,
    disabled: p.disabled,
  }
  if (p.search) {
    return (
      <Autocomplete<Row, false, true>
        options={all}
        value={chosen as Row}
        inputValue={typed ?? chosen?.label ?? ''}
        onInputChange={(_, text, reason) => setTyped(reason === 'input' ? text : null)}
        disableClearable
        openOnFocus={false}
        open={open}
        onOpen={() => change(true)}
        onClose={() => change(false)}
        onChange={(_, o) => p.onValue(o.value)}
        groupBy={(o) => o.group}
        getOptionDisabled={(o) => o.disabled}
        getOptionKey={(o) => o.value}
        isOptionEqualToValue={(a, b) => a.value === b?.value}
        noOptionsText={p.search.empty}
        disabled={p.disabled}
        className={quiet ? 'kit-select kit-quiet' : 'kit-select'}
        onKeyDownCapture={keepWord}
        slotProps={{ popper: { container: layer, className: 'kit-popper', placement: 'bottom-start' } }}
        renderOption={({ key, ...props }, o) => (
          <li key={key} {...props} {...part(o.value)}>
            <ListItemText primary={o.label} secondary={o.description} />
          </li>
        )}
        renderGroup={(g) => (
          // MUI's own puts options in a plain list, and a listbox may not hold one
          <li key={g.key} role="group" aria-label={g.group || undefined}>
            {g.group && (
              <ListSubheader component="div" aria-hidden className="kit-list-group">
                {g.group}
              </ListSubheader>
            )}
            <ul role="presentation" className="kit-options">
              {g.children}
            </ul>
          </li>
        )}
        renderInput={(params) => (
          <TextField
            {...params}
            {...look}
            placeholder={open ? p.search!.placeholder : p.placeholder}
            slotProps={{
              ...params.slotProps,
              inputLabel: { ...params.slotProps.inputLabel, shrink: true }, // at rest it hides the placeholder
              input: { ...params.slotProps.input, ...(quiet ? { disableUnderline: true } : {}) },
              htmlInput: {
                ...params.slotProps.htmlInput,
                ...part('trigger'),
                'aria-label': p.hideLabel ? p.label : undefined,
              },
            }}
          />
        )}
      />
    )
  }
  return (
    <TextField
      select
      fullWidth={!quiet}
      {...look}
      value={all.some((o) => o.value === p.value) ? p.value : ''}
      onChange={(e) => p.onValue(e.target.value)}
      className="kit-select"
      slotProps={{
        inputLabel: { shrink: true },
        input: quiet ? { disableUnderline: true } : {},
        select: {
          open,
          onOpen: () => change(true),
          onClose: (e) => {
            if ('key' in e && e.key === 'Escape') e.preventDefault()
            change(false)
          },
          displayEmpty: true,
          renderValue: (value) =>
            all.find((o) => o.value === value)?.label ?? (
              <Typography component="span" color="textSecondary">
                {p.placeholder}
              </Typography>
            ),
          SelectDisplayProps: { ...part('trigger'), 'aria-label': p.hideLabel ? p.label : undefined },
          MenuProps: { container: layer },
        },
      }}
    >
      {p.groups.flatMap((g) => [
        g.label && <ListSubheader key={`g${g.id}`}>{g.label}</ListSubheader>,
        ...rows([g], p.loadingLabel).map((o) => (
          <MenuItem key={o.value} value={o.value} disabled={o.disabled} {...part(o.value)}>
            <ListItemText primary={o.label} secondary={o.description} />
          </MenuItem>
        )),
      ])}
    </TextField>
  )
}

function KitTabs({ label, value, items, doneLabel, onValue }: KitProps<'tabs'>): ReactNode {
  return (
    <Tabs
      value={items.some((t) => t.id === value) ? value : false}
      onChange={(_, id: string) => onValue(id)}
      aria-label={label}
      variant="scrollable"
      scrollButtons="auto"
      selectionFollowsFocus
    >
      {items.map((t) => (
        <Tab
          key={t.id}
          {...part(t.id)}
          value={t.id}
          label={
            <span>
              {t.label}
              {t.done && doneLabel && <span className="kit-hidden">, {doneLabel}</span>}
            </span>
          }
          disabled={t.disabled}
          id={t.tabId}
          aria-controls={t.panelId}
          icon={t.done ? <Glyph name="check" /> : undefined}
          iconPosition="start"
        />
      ))}
    </Tabs>
  )
}

/**
 * MUI writes its styles with Emotion, for one reading direction and in the head of the page: a chat that
 * reads the other way, or one in a shadow root, needs a set of its own.
 */
const turned = {
  ltr: (theme: Theme): Theme => ({ ...theme, direction: 'ltr' }),
  rtl: (theme: Theme): Theme => ({ ...theme, direction: 'rtl' }),
}
const caches = new WeakMap<Node, Partial<Record<'ltr' | 'rtl', EmotionCache>>>()
function cacheFor(root: Node, dir: 'ltr' | 'rtl'): EmotionCache {
  const mine = caches.get(root) ?? {}
  caches.set(root, mine)
  return (mine[dir] ??= createCache({
    key: dir === 'rtl' ? 'muirtl' : 'mui',
    ...(root instanceof ShadowRoot ? { container: root } : {}),
    ...(dir === 'rtl' ? { stylisPlugins: [prefixer, rtlPlugin] } : {}),
  }))
}
function directed<R extends Role>(Drawn: ComponentType<KitProps<R>>): ComponentType<KitProps<R>> {
  return function Directed(props) {
    const { dir, layer } = useRoleSlot()
    const root = layer.getRootNode()
    const drawn = <Drawn {...props} />
    if (dir === useTheme().direction && !(root instanceof ShadowRoot)) return drawn
    return (
      <CacheProvider value={cacheFor(root, dir)}>
        <ThemeProvider theme={turned[dir]}>{drawn}</ThemeProvider>
      </CacheProvider>
    )
  }
}

export const chatRoles = {
  button: directed<'button'>(KitButton),
  actions: directed<'actions'>(KitActions),
  menu: directed<'menu'>(KitMenu),
  dialog: directed<'dialog'>(KitDialog),
  field: directed<'field'>(KitField),
  choice: directed<'choice'>(KitChoice),
  select: directed<'select'>(KitSelect),
  tabs: directed<'tabs'>(KitTabs),
}
/** `chatRoles` is for a file of yours: defineKit({ contract: 1, name: 'mine', roles: { ...chatRoles, button: MyButton } }) */
export const muiKit = defineKit({
  contract: 1, // the contract this FILE was written for: do not raise it without taking the new file
  name: 'mui',
  roles: chatRoles,
})
