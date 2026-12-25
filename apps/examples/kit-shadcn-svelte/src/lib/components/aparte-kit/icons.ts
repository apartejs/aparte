import type { Component } from 'svelte';
import Archive from '@lucide/svelte/icons/archive';
import ArchiveRestore from '@lucide/svelte/icons/archive-restore';
import ArrowDown from '@lucide/svelte/icons/arrow-down';
import ArrowUp from '@lucide/svelte/icons/arrow-up';
import Bot from '@lucide/svelte/icons/bot';
import Check from '@lucide/svelte/icons/check';
import ChevronDown from '@lucide/svelte/icons/chevron-down';
import ChevronLeft from '@lucide/svelte/icons/chevron-left';
import ChevronRight from '@lucide/svelte/icons/chevron-right';
import ChevronUp from '@lucide/svelte/icons/chevron-up';
import CircleAlert from '@lucide/svelte/icons/circle-alert';
import Copy from '@lucide/svelte/icons/copy';
import Download from '@lucide/svelte/icons/download';
import Ellipsis from '@lucide/svelte/icons/ellipsis';
import File from '@lucide/svelte/icons/file';
import Folder from '@lucide/svelte/icons/folder';
import Image from '@lucide/svelte/icons/image';
import Info from '@lucide/svelte/icons/info';
import ListRestart from '@lucide/svelte/icons/list-restart';
import LoaderCircle from '@lucide/svelte/icons/loader-circle';
import Maximize2 from '@lucide/svelte/icons/maximize-2';
import Menu from '@lucide/svelte/icons/menu';
import MessageSquare from '@lucide/svelte/icons/message-square';
import Minimize2 from '@lucide/svelte/icons/minimize-2';
import Paperclip from '@lucide/svelte/icons/paperclip';
import Pause from '@lucide/svelte/icons/pause';
import Pencil from '@lucide/svelte/icons/pencil';
import Pin from '@lucide/svelte/icons/pin';
import RefreshCw from '@lucide/svelte/icons/refresh-cw';
import Square from '@lucide/svelte/icons/square';
import SquarePen from '@lucide/svelte/icons/square-pen';
import Terminal from '@lucide/svelte/icons/terminal';
import ThumbsDown from '@lucide/svelte/icons/thumbs-down';
import ThumbsUp from '@lucide/svelte/icons/thumbs-up';
import Trash2 from '@lucide/svelte/icons/trash-2';
import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
import Wrench from '@lucide/svelte/icons/wrench';
import X from '@lucide/svelte/icons/x';

/** aparté's names, in this app's icons. A name that is not here is drawn by aparté. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const icons: Record<string, Component<any> | undefined> = {
	alertTriangle: TriangleAlert,
	archive: Archive,
	check: Check,
	close: X,
	collapse: ChevronUp,
	copy: Copy,
	download: Download,
	edit: Pencil,
	error: CircleAlert,
	expand: ChevronDown,
	file: File,
	folder: Folder,
	image: Image,
	info: Info,
	loading: LoaderCircle,
	maximize: Maximize2,
	menu: Menu,
	messageSquare: MessageSquare,
	minimize: Minimize2,
	more: Ellipsis,
	newChat: SquarePen,
	nextBranch: ChevronRight,
	paperclip: Paperclip,
	pause: Pause,
	pin: Pin,
	prevBranch: ChevronLeft,
	retry: RefreshCw,
	scrollDown: ArrowDown,
	send: ArrowUp,
	stop: Square,
	subagent: Bot,
	terminal: Terminal,
	thumbDown: ThumbsDown,
	thumbUp: ThumbsUp,
	tool: Wrench,
	trash: Trash2,
	unarchive: ArchiveRestore,
	'custom:regenerate-with': ListRestart
};
