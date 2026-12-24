/**
 * The one place that defines core's elements. A class file defines nothing on import, so a
 * bundler may drop the ones an app does not name; the root calls this, and is the only module
 * `package.json` lists as having an effect.
 */
import { listenForEscape } from './utils/escape-key.js';
import { defineOption } from './primitives/select/aparte-option.js';
import { defineOptgroup } from './primitives/select/aparte-optgroup.js';
import { defineSelect } from './primitives/select/aparte-select.js';
import { defineProgressSpinner } from './primitives/progress-spinner/aparte-progress-spinner.js';
import { defineIcon } from './primitives/icon/aparte-icon.js';
import { defineElicitation } from './components/elicitation/aparte-elicitation.js';
import { defineChat } from './components/chat/aparte-chat.js';
import { defineChatBubble } from './components/bubble/aparte-chat-bubble.js';
import { defineChatStatus } from './components/status/aparte-chat-status.js';
import { defineChatViewport } from './components/viewport/aparte-chat-viewport.js';
import { defineComposer } from './components/composer/aparte-composer.js';
import { defineComposerInput } from './components/composer/aparte-composer-input.js';
import { defineComposerSend } from './components/composer/aparte-composer-send.js';
import { defineComposerCancel } from './components/composer/aparte-composer-cancel.js';
import { defineComposerAttachments } from './components/composer/aparte-composer-attachments.js';
import { defineComposerAddAttachment } from './components/composer/aparte-composer-add-attachment.js';
import { defineComposerAction } from './components/composer/aparte-composer-action.js';
import { defineComposerToolbar } from './components/composer/aparte-composer-toolbar.js';
import { defineConversationList } from './components/conversation-list/aparte-conversation-list.js';
import { defineSuggestions } from './components/suggestions/aparte-suggestions.js';
import { defineContext } from './components/context/aparte-context.js';
import { defineScrollRail } from './components/scroll-rail/aparte-scroll-rail.js';
import { defineSidebar } from './components/sidebar/aparte-sidebar.js';
import { defineSplit } from './components/split/aparte-split.js';
import { defineLauncher } from './components/launcher/aparte-launcher.js';

/**
 * Define every element, leaving a tag that is already taken alone. The order is the one a page
 * has always seen: defining a tag upgrades what the page already holds, so a select finds its
 * options upgraded, and a chat its question panel.
 */
export function defineAll(): void {
    listenForEscape();
    defineOption();
    defineOptgroup();
    defineSelect();
    defineProgressSpinner();
    defineIcon();
    defineElicitation();
    defineChat();
    defineChatBubble();
    defineChatStatus();
    defineChatViewport();
    defineComposer();
    defineComposerInput();
    defineComposerSend();
    defineComposerCancel();
    defineComposerAttachments();
    defineComposerAddAttachment();
    defineComposerAction();
    defineComposerToolbar();
    defineConversationList();
    defineSuggestions();
    defineContext();
    defineScrollRail();
    defineSidebar();
    defineSplit();
    defineLauncher();
}
