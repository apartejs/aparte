/**
 * The words the plugin says, in the chat's language.
 *
 * Core's locale is a closed list of what CORE draws, so this plugin reads its own keys off
 * `getLocale()` and defaults them here: the app's locale first, then this table for the
 * chat's language (the ten `@aparte/locales` ships), then English.
 *
 *   aparteGlobalConfig.extendLocale({ terminalNoOutput: 'Nothing to show' });
 */
import { pluralize, type AparteConfig } from '@aparte/core';

type Language = 'fr' | 'de' | 'es' | 'it' | 'ja' | 'ko' | 'pt' | 'ru' | 'zh';
type Word = { en: string } & Partial<Record<Language, string>>;

export const WORDS = {
    /** What came before the lines kept on the screen. */
    terminalLinesAbove: {
        en: 'one:{n} line above|other:{n} lines above',
        fr: 'one:{n} ligne au-dessus|other:{n} lignes au-dessus',
        de: 'one:{n} Zeile darüber|other:{n} Zeilen darüber',
        es: 'one:{n} línea más arriba|other:{n} líneas más arriba',
        it: 'one:{n} riga sopra|other:{n} righe sopra',
        ja: 'other:これより上に {n} 行',
        ko: 'other:위에 {n}줄 더 있음',
        pt: 'one:{n} linha acima|other:{n} linhas acima',
        ru: 'one:{n} строка выше|few:{n} строки выше|many:{n} строк выше|other:{n} строки выше',
        zh: 'other:上方还有 {n} 行',
    },
    /** A command that ended and wrote nothing. */
    terminalNoOutput: {
        en: 'No output', fr: 'Aucune sortie', de: 'Keine Ausgabe', es: 'Sin salida', it: 'Nessun output',
        ja: '出力なし', ko: '출력 없음', pt: 'Sem saída', ru: 'Нет вывода', zh: '无输出',
    },
    /** How a command that failed ended, by its number. */
    terminalExit: {
        en: 'exit {n}', fr: 'code {n}', de: 'Exit-Code {n}', es: 'código {n}', it: 'codice {n}',
        ja: '終了コード {n}', ko: '종료 코드 {n}', pt: 'código {n}', ru: 'код {n}', zh: '退出码 {n}',
    },
    /** What an approval asks about: « Allow this command? », which core writes around it. */
    terminalThisCommand: {
        en: 'this command', fr: 'cette commande', de: 'Diesen Befehl', es: 'este comando', it: 'questo comando',
        ja: 'このコマンド', ko: '이 명령', pt: 'este comando', ru: 'эту команду', zh: '此命令',
    },
    /** What the pane is called. */
    terminalCommands: {
        en: 'Commands', fr: 'Commandes', de: 'Befehle', es: 'Comandos', it: 'Comandi',
        ja: 'コマンド', ko: '명령', pt: 'Comandos', ru: 'Команды', zh: '命令',
    },
    /** The pane of a conversation that ran none. */
    terminalEmpty: {
        en: 'No commands yet', fr: 'Aucune commande pour l’instant', de: 'Noch keine Befehle', es: 'Aún no hay comandos', it: 'Ancora nessun comando',
        ja: 'コマンドはまだありません', ko: '아직 명령이 없습니다', pt: 'Ainda não há comandos', ru: 'Команд пока нет', zh: '还没有命令',
    },
    /** What `<aparte-shell>` is called. */
    terminalShell: {
        en: 'Terminal', fr: 'Terminal', de: 'Terminal', es: 'Terminal', it: 'Terminale',
        ja: 'ターミナル', ko: '터미널', pt: 'Terminal', ru: 'Терминал', zh: '终端',
    },
    /** The line where a command is typed. */
    terminalInput: {
        en: 'Command', fr: 'Commande', de: 'Befehl', es: 'Comando', it: 'Comando',
        ja: 'コマンド', ko: '명령', pt: 'Comando', ru: 'Команда', zh: '命令',
    },
    /** The button that stops the command that runs, as Ctrl C does. */
    terminalStop: {
        en: 'Stop', fr: 'Arrêter', de: 'Stoppen', es: 'Detener', it: 'Ferma',
        ja: '停止', ko: '중지', pt: 'Parar', ru: 'Остановить', zh: '停止',
    },
    /** Under a command that failed or was stopped: the same line, once more. */
    terminalAgain: {
        en: 'Run again', fr: 'Relancer', de: 'Erneut ausführen', es: 'Ejecutar de nuevo', it: 'Esegui di nuovo',
        ja: 'もう一度実行', ko: '다시 실행', pt: 'Executar de novo', ru: 'Запустить снова', zh: '重新运行',
    },
} satisfies Record<string, Word>;

export type WordKey = keyof typeof WORDS;

/** The language part of the locale's tag: `pt-BR` → `pt`, `zh-CN` → `zh`, none → `en`. */
function languageOf(config: AparteConfig): string {
    const tag = config.getLocale().tag;
    return typeof tag === 'string' && tag ? tag.split('-')[0]!.toLowerCase() : 'en';
}

/**
 * The word for `key`: the app's locale, else this table in the chat's language, else English; `{n}`
 * filled from `n`, and a count's plural form chosen by it.
 */
export function word(config: AparteConfig, key: WordKey, n?: number): string {
    const fromApp = (config.getLocale() as Record<string, unknown>)[key];
    const table: Word = WORDS[key];
    let text = (typeof fromApp === 'string' && fromApp) || table[languageOf(config) as Language] || table.en;
    if (n === undefined) return text;
    if (/^(zero|one|two|few|many|other):/.test(text)) {
        const tag = config.getLocale().tag;
        text = pluralize(text, n, typeof tag === 'string' && tag ? tag : undefined);
    }
    return text.replaceAll('{n}', String(n));
}
