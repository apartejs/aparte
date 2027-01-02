'use client'
// aparté's chat, drawn with this app's own shadcn/ui components (Radix flavour). The file is yours to edit.
// Update: npx shadcn@latest add @aparte/chat-kit-file --diff
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  BotIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CircleAlertIcon,
  CopyIcon,
  DownloadIcon,
  EllipsisIcon,
  FileIcon,
  FolderIcon,
  ImageIcon,
  InfoIcon,
  ListRestartIcon,
  Loader2Icon,
  Maximize2Icon,
  MenuIcon,
  MessageSquareIcon,
  Minimize2Icon,
  PaperclipIcon,
  PauseIcon,
  PencilIcon,
  PinIcon,
  RefreshCwIcon,
  SquareIcon,
  SquarePenIcon,
  TerminalIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
  Trash2Icon,
  TriangleAlertIcon,
  WrenchIcon,
  XIcon,
  type LucideIcon,
} from 'lucide-react'
import { Direction, Portal, Toolbar } from 'radix-ui'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button, buttonVariants } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import type {
  Emphasis,
  MenuBody,
  MenuEntry,
  OpenCause,
  Opens,
  RoleProps,
  SelectOption,
  Size,
  Tone,
} from '@aparte/core/kit'
import { cn } from '@/lib/utils'
import { defineKit, useRoleSlot, useText } from '@aparte/react/kit'
import './aparte-kit.css'

type P = RoleProps<ReactNode>

// ─── Shared ──────────────────────────────────────────────────────────────────

/** aparté's names, in this app's icons. A name that is not here is drawn by aparté. */
const ICONS: Record<string, LucideIcon> = {
  alertTriangle: TriangleAlertIcon,
  archive: ArchiveIcon,
  check: CheckIcon,
  close: XIcon,
  collapse: ChevronUpIcon,
  copy: CopyIcon,
  download: DownloadIcon,
  edit: PencilIcon,
  error: CircleAlertIcon,
  expand: ChevronDownIcon,
  file: FileIcon,
  folder: FolderIcon,
  image: ImageIcon,
  info: InfoIcon,
  loading: Loader2Icon,
  maximize: Maximize2Icon,
  menu: MenuIcon,
  messageSquare: MessageSquareIcon,
  minimize: Minimize2Icon,
  more: EllipsisIcon,
  newChat: SquarePenIcon,
  nextBranch: ChevronRightIcon,
  paperclip: PaperclipIcon,
  pause: PauseIcon,
  pin: PinIcon,
  prevBranch: ChevronLeftIcon,
  retry: RefreshCwIcon,
  scrollDown: ArrowDownIcon,
  send: ArrowUpIcon,
  stop: SquareIcon,
  subagent: BotIcon,
  terminal: TerminalIcon,
  thumbDown: ThumbsDownIcon,
  thumbUp: ThumbsUpIcon,
  tool: WrenchIcon,
  trash: Trash2Icon,
  unarchive: ArchiveRestoreIcon,
  'custom:regenerate-with': ListRestartIcon,
}
function Icon({ name }: { name: string | null }) {
  const slot = useRoleSlot(),
    Known = name ? ICONS[name] : undefined
  if (Known)
    return <Known aria-hidden className={name === 'loading' ? 'animate-spin' : undefined} />
  const svg = name ? slot.icon(name) : ''
  return svg ? (
    <span
      aria-hidden
      className="contents [&_svg]:size-4"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  ) : null
}
/** Every portal of Radix goes where its provider says: nothing to change in the shadcn files. */
function Frame({ children }: { children: ReactNode }) {
  const { dir, layer } = useRoleSlot()
  return (
    <Direction.Provider dir={dir}>
      <Portal.PortalProvider container={layer}>
        <TooltipProvider delayDuration={400}>{children}</TooltipProvider>
      </Portal.PortalProvider>
    </Direction.Provider>
  )
}
/** Radix says neither why it closes nor when it is gone: the cause is noted on the way, the end is `gone` leaving the page. */
function useOpens(p: Opens) {
  const cause = useRef<OpenCause>('other'),
    last = useRef(p),
    shown = useRef(false)
  last.current = p
  if (p.open) shown.current = true
  const because = (c: OpenCause) => () => {
    cause.current = c
  }
  return {
    root: {
      open: p.open,
      onOpenChange: (open: boolean) => {
        last.current.onOpenChange(open, open ? 'trigger' : cause.current)
        cause.current = 'other'
      },
    },
    content: {
      onEscapeKeyDown: (e: globalThis.KeyboardEvent) => {
        if (!e.defaultPrevented) cause.current = 'escape'
      },
    },
    outside: { onPointerDownOutside: because('outside') },
    because,
    gone: (
      <Gone
        tell={() => {
          if (!last.current.open && shown.current) {
            shown.current = false
            last.current.onClosed()
          }
        }}
      />
    ),
  }
}
function Gone({ tell }: { tell(): void }) {
  useEffect(() => tell, [])
  return null
}
const look = (tone: Tone, emphasis: Emphasis) =>
  tone === 'danger' && emphasis === 'solid'
    ? 'destructive'
    : ({ solid: 'default', soft: 'outline', quiet: 'ghost' } as const)[emphasis]
/** shadcn's own destructive button is 3.8:1: under the 4.5 a text needs. */
const reddened = (tone: Tone, emphasis: Emphasis) =>
  tone !== 'danger'
    ? ''
    : emphasis === 'solid'
      ? 'bg-destructive! text-white! dark:text-black!'
      : 'text-destructive'
const sized = (size: Size, square: boolean) =>
  (square
    ? ({ sm: 'icon-sm', md: 'icon', lg: 'icon-lg' } as const)
    : ({ sm: 'sm', md: 'default', lg: 'lg' } as const))[size]
const face = (p: { label: string; icon: string | null; iconOnly: boolean }) => (
  <>
    <Icon name={p.icon} />
    {!(p.iconOnly && p.icon) && p.label}
  </>
)
const named = (p: { label: string; icon: string | null; iconOnly: boolean }) =>
  p.iconOnly && p.icon ? p.label : undefined

// ─── Buttons ─────────────────────────────────────────────────────────────────

const Badge = ({ text }: { text: string | null }) =>
  text && (
    <>
      {' '}
      <span className="rounded-full border px-1.5 text-xs font-normal">{text}</span>
    </>
  )
function ButtonRole(p: P['button']) {
  const id = useId(),
    square = !!p.icon && p.iconOnly
  return (
    <Button
      type="button"
      data-aparte-part="root"
      variant={look(p.tone, p.emphasis)}
      size={sized(p.size, square)}
      disabled={p.disabled}
      onClick={() => p.onAct()}
      className={`${p.shape === 'round' ? 'rounded-full' : p.shape === 'block' ? 'w-full justify-start' : ''} ${p.description || p.shape === 'block' ? 'h-auto py-1.5 text-start whitespace-normal' : ''} ${reddened(p.tone, p.emphasis)} aria-pressed:bg-muted`}
      aria-label={p.description ? ids(p.label, p.badge) : named(p)}
      title={named(p)}
      aria-describedby={p.description ? id : undefined}
      aria-pressed={p.pressed ?? undefined}
      aria-expanded={p.expanded ?? undefined}
      aria-keyshortcuts={p.keys ?? undefined}
    >
      {p.description ? (
        <>
          <Icon name={p.icon} />
          <span className="flex flex-col">
            <span>
              {p.label}
              <Badge text={p.badge} />
            </span>
            <span id={id} className="font-normal text-muted-foreground">
              {p.description}
            </span>
          </span>
        </>
      ) : (
        <>
          {face(p)}
          <Badge text={p.badge} />
        </>
      )}
      {p.keys && !square && (
        <kbd aria-hidden className="ms-auto text-xs text-muted-foreground">
          {p.keys}
        </kbd>
      )}
    </Button>
  )
}
const Hint = ({ label, children }: { label?: string; children: ReactNode }) =>
  label ? (
    <Tooltip disableHoverableContent>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  ) : (
    children
  )
function ActionsRole(p: P['actions']) {
  return (
    <Toolbar.Root aria-label={p.label} className="flex items-center gap-0.5">
      {p.items.map((i) => {
        const button = (
          <Toolbar.Button
            type="button"
            data-aparte-part={i.id}
            disabled={i.disabled}
            aria-label={named(i)}
            aria-pressed={i.pressed ?? undefined}
            onClick={i.menu ? undefined : () => p.onAct(i.id)}
            className={`${buttonVariants({ variant: look(i.tone, 'quiet'), size: sized(p.size, !!named(i)) })} ${reddened(i.tone, 'quiet')} aria-pressed:bg-muted`}
          >
            {face(i)}
          </Toolbar.Button>
        )
        return i.menu ? (
          <Menu
            key={i.id}
            body={i.menu}
            trigger={
              <Hint label={named(i)}>
                <DropdownMenuTrigger asChild>{button}</DropdownMenuTrigger>
              </Hint>
            }
          />
        ) : (
          <Hint key={i.id} label={named(i)}>
            {button}
          </Hint>
        )
      })}
    </Toolbar.Root>
  )
}

// ─── Menu ────────────────────────────────────────────────────────────────────

const Entries = ({ list, act }: { list: readonly MenuEntry[]; act(id: string): void }): ReactNode =>
  list.map((e, n) => {
    if (e.kind === 'separator') return <DropdownMenuSeparator key={`-${n}`} />
    if (e.kind === 'group')
      return (
        <DropdownMenuGroup key={`-${n}`}>
          <DropdownMenuLabel>{e.label}</DropdownMenuLabel>
          <Entries list={e.entries} act={act} />
        </DropdownMenuGroup>
      )
    if (e.kind === 'sub')
      return (
        <DropdownMenuSub key={e.id}>
          <DropdownMenuSubTrigger data-aparte-part={e.id}>
            <Icon name={e.icon} />
            {e.label}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <Entries list={e.entries} act={act} />
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      )
    const same = {
      'data-aparte-part': e.id,
      disabled: e.disabled,
      'aria-keyshortcuts': e.keys ?? undefined,
      onSelect: (ev: Event) => {
        if (e.keepOpen) ev.preventDefault()
        act(e.id)
      },
    }
    const inside = (
      <>
        <Icon name={e.icon} />
        {e.description ? (
          <span className="flex flex-col">
            <span>{e.label}</span>
            <span className="text-xs text-muted-foreground">{e.description}</span>
          </span>
        ) : (
          e.label
        )}
        {e.keys && (
          <DropdownMenuShortcut aria-hidden className="whitespace-nowrap">
            {e.keys}
          </DropdownMenuShortcut>
        )}
      </>
    )
    return e.checked === null ? (
      <DropdownMenuItem
        key={e.id}
        {...same}
        variant={e.tone === 'danger' ? 'destructive' : 'default'}
      >
        {inside}
      </DropdownMenuItem>
    ) : (
      <DropdownMenuCheckboxItem key={e.id} {...same} checked={e.checked}>
        {inside}
      </DropdownMenuCheckboxItem>
    )
  })
function Menu({ body: p, trigger, label }: { body: MenuBody; trigger: ReactNode; label?: string }) {
  const o = useOpens(p)
  return (
    <DropdownMenu {...o.root}>
      {trigger}
      <DropdownMenuContent
        className="w-auto min-w-44"
        aria-label={label}
        {...(label && {
          'aria-labelledby': undefined,
          onCloseAutoFocus: (e: Event) => e.preventDefault(),
        })}
        {...o.content}
        {...o.outside}
      >
        {p.entries ? (
          <Entries
            list={p.entries}
            act={(id) => {
              o.because('pick')()
              p.onAct(id)
            }}
          />
        ) : (
          <div
            role="status"
            className="flex items-center gap-1.5 px-1.5 py-1 text-sm text-muted-foreground"
          >
            <Loader2Icon aria-hidden className="size-4 animate-spin" />
            {p.loadingLabel}
          </div>
        )}
        {o.gone}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
function MenuRole(p: P['menu']) {
  const { layer } = useRoleSlot(),
    { trigger: t } = p,
    last = useRef(p.at)
  last.current = p.at ?? last.current // it leaves from where it was
  return (
    <Menu
      body={p}
      label={t ? undefined : p.label}
      trigger={
        t ? (
          <DropdownMenuTrigger
            data-aparte-part="trigger"
            className={buttonVariants({ variant: 'ghost', size: sized(t.size, !!named(t)) })}
            aria-label={named(t)}
            title={named(t)}
            disabled={t.disabled}
          >
            {face(t)}
          </DropdownMenuTrigger>
        ) : (
          // No trigger: one of a pixel, at the point. No focus goes back to it.
          createPortal(
            <DropdownMenuTrigger asChild>
              <span
                tabIndex={-1}
                aria-hidden
                style={{
                  position: 'fixed',
                  left: last.current?.x,
                  top: last.current?.y,
                  width: 1,
                  height: 1,
                  pointerEvents: 'none',
                }}
              />
            </DropdownMenuTrigger>,
            layer,
          )
        )
      }
    />
  )
}

// ─── Dialog ──────────────────────────────────────────────────────────────────

const WIDTH = { sm: '', md: 'sm:max-w-md', lg: 'sm:max-w-3xl' }
/** A press on the veil of a dialog does not take the focus out of it: Escape and Enter go on answering. */
function useVeil() {
  const { layer } = useRoleSlot()
  useEffect(() => {
    const keep = (e: Event) => {
      if ((e.target as Element).matches('[data-slot$=overlay]')) e.preventDefault()
    }
    layer.addEventListener('mousedown', keep)
    return () => layer.removeEventListener('mousedown', keep)
  }, [layer])
}
function DialogRole(p: P['dialog']) {
  useVeil()
  const o = useOpens(p),
    text = p.description ? {} : { 'aria-describedby': undefined }
  const safe = p.actions.find((a) => a.safe)
  if (p.kind === 'alert')
    return (
      <AlertDialog {...o.root}>
        <AlertDialogContent {...o.content} {...text}>
          <AlertDialogHeader>
            <AlertDialogTitle>{p.title}</AlertDialogTitle>
            {p.description && <AlertDialogDescription>{p.description}</AlertDialogDescription>}
          </AlertDialogHeader>
          {p.content}
          <AlertDialogFooter>
            {p.actions.map((a) => {
              const Answer = a.id === safe?.id ? AlertDialogCancel : AlertDialogAction
              return (
                <Answer
                  key={a.id}
                  data-aparte-part={a.id}
                  variant={look(a.tone, a.emphasis)}
                  className={reddened(a.tone, a.emphasis)}
                  disabled={a.disabled}
                  onClick={() => p.onAct(a.id)}
                >
                  {a.label}
                </Answer>
              )
            })}
          </AlertDialogFooter>
          {o.gone}
        </AlertDialogContent>
      </AlertDialog>
    )
  return (
    <Dialog {...o.root}>
      <DialogContent
        showCloseButton={false}
        className={WIDTH[p.size]}
        {...o.content}
        {...o.outside}
        {...text}
      >
        <DialogHeader>
          <DialogTitle>{p.title}</DialogTitle>
          {p.description && <DialogDescription>{p.description}</DialogDescription>}
        </DialogHeader>
        {p.content}
        {p.actions.length > 0 && (
          <DialogFooter>
            {p.actions.map((a) => (
              <Button
                type="button"
                key={a.id}
                data-aparte-part={a.id}
                variant={look(a.tone, a.emphasis)}
                className={reddened(a.tone, a.emphasis)}
                disabled={a.disabled}
                onClick={() => p.onAct(a.id)}
              >
                {a.label}
              </Button>
            ))}
          </DialogFooter>
        )}
        <DialogClose
          data-aparte-part="close"
          className={`${buttonVariants({ variant: 'ghost', size: 'icon-sm' })} absolute top-2 end-2`}
          aria-label={p.closeLabel}
          onClick={o.because('close')}
        >
          <XIcon aria-hidden />
        </DialogClose>
        {o.gone}
      </DialogContent>
    </Dialog>
  )
}

// ─── Field, choice, tabs ─────────────────────────────────────────────────────

const ids = (...list: (string | false | null | undefined)[]) =>
  list.filter(Boolean).join(' ') || undefined
function FieldRole(p: P['field']) {
  const id = useId(),
    [text, type] = useText(p),
    takesEscape = !!p.onEscape
  // A Radix dialog, yours included, hears Escape before the field does, and leaves a cancelled one alone.
  useEffect(() => {
    if (!takesEscape) return
    const mine = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing && (e.composedPath()[0] as Element).id === id)
        e.preventDefault()
    }
    window.addEventListener('keydown', mine, true)
    return () => window.removeEventListener('keydown', mine, true)
  }, [takesEscape, id])
  const same = {
    id,
    'data-aparte-part': 'input',
    value: text,
    placeholder: p.placeholder ?? undefined,
    disabled: p.disabled,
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
      if (e.key === 'Escape' && p.onEscape) {
        e.preventDefault()
        e.stopPropagation()
        p.onEscape()
      }
    },
  }
  return (
    <Field data-invalid={!!p.error || undefined} data-disabled={p.disabled || undefined}>
      {!p.hideLabel && <FieldLabel htmlFor={id}>{p.label}</FieldLabel>}
      {p.multiline ? <Textarea {...same} /> : <Input {...same} type="text" />}
      {p.help && <FieldDescription id={`${id}h`}>{p.help}</FieldDescription>}
      {p.error && <FieldError id={`${id}e`}>{p.error}</FieldError>}
    </Field>
  )
}
function ChoiceRole(p: P['choice']) {
  const id = useId()
  const lines = p.options.map((o, n) => {
    const same = {
      id: `${id}${n}`,
      'data-aparte-part': o.value,
      disabled: p.disabled || o.disabled,
      'aria-describedby': o.description ? `${id}${n}d` : undefined,
      'aria-keyshortcuts': o.keys ?? undefined,
    }
    return (
      <Field key={o.value} orientation="horizontal" data-disabled={same.disabled || undefined}>
        {p.multiple ? (
          <Checkbox
            {...same}
            checked={p.value.includes(o.value)}
            onCheckedChange={(on) =>
              p.onValue(on ? [...p.value, o.value] : p.value.filter((v) => v !== o.value))
            }
          />
        ) : (
          <RadioGroupItem {...same} value={o.value} />
        )}
        <FieldContent>
          {/* The label is the whole line, from the control to the end: a press on any of it answers. */}
          <FieldLabel htmlFor={same.id} className="-ms-2 w-auto flex-col items-start gap-0.5 ps-2">
            <span>
              {o.label}
              <Badge text={o.badge} />
            </span>
            {/* It describes the control, and is not in its name. */}
            {o.description && (
              <FieldDescription id={`${id}${n}d`} aria-hidden>
                {o.description}
              </FieldDescription>
            )}
          </FieldLabel>
        </FieldContent>
        {o.keys && (
          <kbd aria-hidden className="text-xs text-muted-foreground">
            {o.keys}
          </kbd>
        )}
      </Field>
    )
  })
  return (
    <FieldSet aria-describedby={p.error ? `${id}e` : undefined}>
      <FieldLegend variant="label" id={id} className={p.hideLabel ? 'sr-only' : undefined}>
        {p.label}
      </FieldLegend>
      {p.multiple ? (
        <FieldGroup data-slot="checkbox-group">{lines}</FieldGroup>
      ) : (
        <RadioGroup
          aria-labelledby={id}
          aria-invalid={!!p.error || undefined}
          value={p.value[0] ?? ''}
          onValueChange={(v) => p.onValue([v])}
        >
          {lines}
        </RadioGroup>
      )}
      {p.error && <FieldError id={`${id}e`}>{p.error}</FieldError>}
    </FieldSet>
  )
}
const TabsRole = (p: P['tabs']) => (
  <Tabs value={p.value} onValueChange={(v) => p.onValue(v)}>
    <TabsList aria-label={p.label}>
      {p.items.map((i) => (
        <TabsTrigger
          key={i.id}
          data-aparte-part={i.id}
          value={i.id}
          id={i.tabId}
          aria-controls={i.panelId}
          disabled={i.disabled}
        >
          {i.done && <CheckIcon aria-hidden />}
          {i.label}
          {i.done && p.doneLabel && <span className="sr-only">{`, ${p.doneLabel}`}</span>}
        </TabsTrigger>
      ))}
    </TabsList>
  </Tabs>
)

// ─── Select ──────────────────────────────────────────────────────────────────

const line = (o: SelectOption) =>
  o.description ? (
    <span className="flex flex-col items-start">
      <span>{o.label}</span>
      <span className="text-xs text-muted-foreground">{o.description}</span>
    </span>
  ) : (
    o.label
  )
const busy = (words: string | false) =>
  words && (
    <div className="flex items-center gap-1.5 px-2 py-1 text-xs text-muted-foreground">
      <Loader2Icon aria-hidden className="size-4 animate-spin" />
      {words}
    </div>
  )
function SelectRole(p: P['select']) {
  const [open, setOpen] = useState(false),
    now = p.groups.flatMap((g) => g.options).find((o) => o.value === p.value)
  const root = {
    open,
    onOpenChange: (next: boolean) => {
      setOpen(next)
      p.onOpenChange(next)
      if (next) for (const g of p.groups) if (!g.open) p.onGroupOpen(g.id)
    },
  } // neither list folds
  const part = { type: 'button' as const, 'data-aparte-part': 'trigger', 'aria-label': p.label }
  return (
    <div className="flex w-fit flex-col gap-1.5">
      {!p.hideLabel && (
        <span aria-hidden className="text-sm font-medium">
          {p.label}
        </span>
      )}
      {p.search ? (
        <Popover {...root}>
          <PopoverTrigger
            {...part}
            role="combobox"
            aria-expanded={open}
            disabled={p.disabled}
            className={cn(
              buttonVariants({
                variant: p.emphasis === 'quiet' ? 'ghost' : 'outline',
                size: sized(p.size, false),
              }),
            )}
          >
            {now?.label ?? p.placeholder}
            <ChevronDownIcon aria-hidden className="text-muted-foreground" />
          </PopoverTrigger>
          <PopoverContent aria-label={p.label} align="start" className="w-auto min-w-56 p-0">
            <Command label={p.label}>
              <CommandInput placeholder={p.search.placeholder} />
              <CommandList label={p.label} aria-label={p.label}>
                <CommandEmpty>{p.search.empty}</CommandEmpty>
                {p.groups.map((g) => (
                  <CommandGroup key={g.id} heading={g.label ?? undefined}>
                    {g.options.map((o) => (
                      <CommandItem
                        key={o.value}
                        value={o.value}
                        keywords={[o.label, o.description ?? '']}
                        disabled={o.disabled}
                        data-checked={o.value === p.value}
                        onSelect={() => {
                          p.onValue(o.value)
                          root.onOpenChange(false)
                        }}
                      >
                        {line(o)}
                      </CommandItem>
                    ))}
                    {busy(g.loading && p.loadingLabel)}
                  </CommandGroup>
                ))}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      ) : (
        <Select
          {...root}
          value={now?.value ?? ''}
          onValueChange={(v) => {
            if (v) p.onValue(v)
          }}
          disabled={p.disabled}
        >
          <SelectTrigger
            {...part}
            size={p.size === 'sm' ? 'sm' : 'default'}
            className={
              p.emphasis === 'quiet'
                ? 'border-transparent bg-transparent shadow-none dark:bg-transparent'
                : undefined
            }
          >
            <SelectValue placeholder={p.placeholder}>{now?.label}</SelectValue>
          </SelectTrigger>
          <SelectContent aria-label={p.label}>
            {p.groups.map((g) => (
              <SelectGroup key={g.id}>
                {g.label && <SelectLabel>{g.label}</SelectLabel>}
                {g.options.map((o) => (
                  <SelectItem key={o.value} value={o.value} disabled={o.disabled}>
                    {line(o)}
                  </SelectItem>
                ))}
                {busy(g.loading && p.loadingLabel)}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  )
}

const framed =
  <Q extends object>(Role: ComponentType<Q>) =>
  (p: Q) => (
    <Frame>
      <Role {...p} />
    </Frame>
  )
/** The roles, for a file of yours: defineKit({ contract: 1, name: 'mine', roles: { ...chatRoles, button: MyButton } }) */
export const chatRoles = {
  button: framed(ButtonRole),
  actions: framed(ActionsRole),
  menu: framed(MenuRole),
  dialog: framed(DialogRole),
  field: framed(FieldRole),
  choice: framed(ChoiceRole),
  select: framed(SelectRole),
  tabs: framed(TabsRole),
}
export const aparteKit = defineKit({
  contract: 1, // the contract this FILE was written for: do not raise it without taking the new file
  name: 'shadcn-radix',
  roles: chatRoles,
  // The few buttons the chat keeps drawing itself, the copy button of a code block among them.
  classes: {
    button: {
      // `cn`, as shadcn's own Button: of two classes for one thing, a border's colour, the last wins.
      root: (p) =>
        cn(
          buttonVariants({
            variant: look(p.tone, p.emphasis),
            size: sized(p.size, p.iconOnly && !!p.icon),
          }),
        ),
    },
  },
})
