/**
 * The words of the dictation button, in the chat's language.
 *
 * Core's locale is a closed list of what CORE draws, so this plugin reads its own keys off
 * `getLocale()` and defaults them here: the app's locale first, then this table for the chat's
 * language (the ten `@aparte/locales` ships), then English.
 *
 *   aparteGlobalConfig.extendLocale({ dictate: 'Parler' });
 */
import type { AparteConfig } from '@aparte/core';

type Language = 'fr' | 'de' | 'es' | 'it' | 'ja' | 'ko' | 'pt' | 'ru' | 'zh';
type Word = { en: string } & Record<Language, string>;

export const WORDS = {
    /** The button at rest. */
    dictate: {
        en: 'Dictate', fr: 'Dicter', de: 'Diktieren', es: 'Dictar',
        it: 'Detta', ja: '音声入力', ko: '음성 입력', pt: 'Ditar', ru: 'Диктовать', zh: '语音输入',
    },
    /** The button while it listens. */
    dictateStop: {
        en: 'Stop dictation', fr: 'Arrêter la dictée', de: 'Diktat beenden', es: 'Detener el dictado',
        it: 'Interrompi dettatura', ja: '音声入力を停止', ko: '음성 입력 중지', pt: 'Parar o ditado',
        ru: 'Остановить диктовку', zh: '停止语音输入',
    },
    /** The button, and what is announced, while the text is on its way. */
    dictateWorking: {
        en: 'Transcribing…', fr: 'Transcription en cours…', de: 'Wird transkribiert…', es: 'Transcribiendo…',
        it: 'Trascrizione in corso…', ja: '文字に変換中…', ko: '텍스트로 변환 중…', pt: 'Transcrevendo…',
        ru: 'Расшифровка…', zh: '正在转写…',
    },
    /** The button after a transcription that failed: the recording is still there. */
    dictateRetry: {
        en: 'Try the transcription again', fr: 'Relancer la transcription', de: 'Transkription erneut versuchen',
        es: 'Reintentar la transcripción', it: 'Riprova la trascrizione', ja: '文字変換をやり直す',
        ko: '변환 다시 시도', pt: 'Tentar a transcrição novamente', ru: 'Повторить расшифровку', zh: '重新转写',
    },
    /** Announced once the words are in the field. */
    dictateDone: {
        en: 'Text added', fr: 'Texte ajouté', de: 'Text hinzugefügt', es: 'Texto añadido',
        it: 'Testo aggiunto', ja: 'テキストを追加しました', ko: '텍스트가 추가됨', pt: 'Texto adicionado',
        ru: 'Текст добавлен', zh: '已添加文字',
    },
    /** `denied`: the microphone, or a download the browser proposed. */
    dictationDenied: {
        en: 'Dictation was refused. Check this site’s microphone permission in your browser.',
        fr: 'La dictée a été refusée. Vérifiez l’autorisation du micro pour ce site dans votre navigateur.',
        de: 'Das Diktat wurde abgelehnt. Prüfe die Mikrofonberechtigung dieser Website im Browser.',
        es: 'Se rechazó el dictado. Revisa el permiso del micrófono de este sitio en tu navegador.',
        it: 'La dettatura è stata rifiutata. Controlla l’autorizzazione del microfono per questo sito nel browser.',
        ja: '音声入力が拒否されました。ブラウザでこのサイトのマイクの許可を確認してください。',
        ko: '음성 입력이 거부되었습니다. 브라우저에서 이 사이트의 마이크 권한을 확인하세요.',
        pt: 'O ditado foi recusado. Verifique a permissão do microfone deste site no navegador.',
        ru: 'Диктовка отклонена. Проверьте разрешение на микрофон для этого сайта в браузере.',
        zh: '语音输入被拒绝。请在浏览器中检查此网站的麦克风权限。',
    },
    dictationUnavailable: {
        en: 'This browser cannot do dictation.', fr: 'Ce navigateur ne sait pas dicter.',
        de: 'Dieser Browser unterstützt kein Diktat.', es: 'Este navegador no puede dictar.',
        it: 'Questo browser non supporta la dettatura.', ja: 'このブラウザは音声入力に対応していません。',
        ko: '이 브라우저는 음성 입력을 지원하지 않습니다.', pt: 'Este navegador não consegue ditar.',
        ru: 'Этот браузер не поддерживает диктовку.', zh: '此浏览器不支持语音输入。',
    },
    dictationNoMicrophone: {
        en: 'No microphone was found, or another program is using it.',
        fr: 'Aucun micro trouvé, ou un autre programme l’utilise.',
        de: 'Kein Mikrofon gefunden, oder ein anderes Programm verwendet es.',
        es: 'No se encontró ningún micrófono, o lo está usando otro programa.',
        it: 'Nessun microfono trovato, o è in uso da un altro programma.',
        ja: 'マイクが見つからないか、別のプログラムが使用しています。',
        ko: '마이크를 찾을 수 없거나 다른 프로그램이 사용 중입니다.',
        pt: 'Nenhum microfone encontrado, ou outro programa está usando-o.',
        ru: 'Микрофон не найден или занят другой программой.', zh: '未找到麦克风，或麦克风正被其他程序占用。',
    },
    dictationNothing: {
        en: 'Nothing was heard.', fr: 'Rien n’a été entendu.', de: 'Es war nichts zu hören.', es: 'No se oyó nada.',
        it: 'Non si è sentito nulla.', ja: '音声が聞き取れませんでした。', ko: '아무 소리도 들리지 않았습니다.',
        pt: 'Nada foi ouvido.', ru: 'Ничего не слышно.', zh: '没有听到声音。',
    },
    /** The same, by an engine that knows which microphone it opened. */
    dictationNothingBy: {
        en: 'Nothing was heard by “{microphone}”. If it is not yours, choose another in your browser’s settings.',
        fr: 'Rien n’a été entendu par « {microphone} ». Si ce n’est pas le vôtre, choisissez-en un autre dans les réglages du navigateur.',
        de: '„{microphone}“ hat nichts gehört. Wenn es nicht deins ist, wähle in den Browsereinstellungen ein anderes.',
        es: '«{microphone}» no oyó nada. Si no es el tuyo, elige otro en los ajustes del navegador.',
        it: '“{microphone}” non ha sentito nulla. Se non è il tuo, scegline un altro nelle impostazioni del browser.',
        ja: '「{microphone}」では音声が聞き取れませんでした。別のマイクを使う場合は、ブラウザの設定で選んでください。',
        ko: '“{microphone}”에서 아무 소리도 들리지 않았습니다. 사용 중인 마이크가 아니면 브라우저 설정에서 다른 마이크를 선택하세요.',
        pt: '“{microphone}” não ouviu nada. Se não for o seu, escolha outro nas configurações do navegador.',
        ru: '«{microphone}» ничего не услышал. Если это не ваш микрофон, выберите другой в настройках браузера.',
        zh: '“{microphone}”没有听到声音。如果这不是您的麦克风，请在浏览器设置中选择其他麦克风。',
    },
    dictationLanguage: {
        en: 'Dictation does not know this language here.', fr: 'La dictée ne connaît pas cette langue ici.',
        de: 'Das Diktat kennt diese Sprache hier nicht.', es: 'El dictado no conoce este idioma aquí.',
        it: 'La dettatura non conosce questa lingua qui.', ja: 'この言語の音声入力には対応していません。',
        ko: '이 언어의 음성 입력은 지원되지 않습니다.', pt: 'O ditado não conhece este idioma aqui.',
        ru: 'Диктовка на этом языке здесь недоступна.', zh: '此处的语音输入不支持该语言。',
    },
    dictationNetwork: {
        en: 'Dictation could not reach its service. Check your connection.',
        fr: 'La dictée n’a pas pu joindre son service. Vérifiez votre connexion.',
        de: 'Das Diktat konnte seinen Dienst nicht erreichen. Prüfe deine Verbindung.',
        es: 'El dictado no pudo conectar con su servicio. Revisa tu conexión.',
        it: 'La dettatura non è riuscita a raggiungere il suo servizio. Controlla la connessione.',
        ja: '音声入力のサービスに接続できませんでした。接続を確認してください。',
        ko: '음성 입력 서비스에 연결할 수 없습니다. 연결을 확인하세요.',
        pt: 'O ditado não conseguiu acessar seu serviço. Verifique sua conexão.',
        ru: 'Диктовке не удалось связаться со своей службой. Проверьте подключение.',
        zh: '语音输入无法连接到其服务。请检查网络连接。',
    },
    dictationFailed: {
        en: 'Dictation failed.', fr: 'La dictée a échoué.', de: 'Das Diktat ist fehlgeschlagen.', es: 'El dictado falló.',
        it: 'La dettatura non è riuscita.', ja: '音声入力に失敗しました。', ko: '음성 입력에 실패했습니다.',
        pt: 'O ditado falhou.', ru: 'Не удалось выполнить диктовку.', zh: '语音输入失败。',
    },
    /** A failed transcription whose recording is kept. */
    dictationKept: {
        en: 'The transcription failed. Your recording is kept: press the button to try again.',
        fr: 'La transcription a échoué. Votre enregistrement est gardé : appuyez sur le bouton pour réessayer.',
        de: 'Die Transkription ist fehlgeschlagen. Deine Aufnahme bleibt erhalten: Drücke die Taste, um es erneut zu versuchen.',
        es: 'La transcripción falló. Tu grabación se conserva: pulsa el botón para reintentar.',
        it: 'La trascrizione non è riuscita. La registrazione è conservata: premi il pulsante per riprovare.',
        ja: '文字変換に失敗しました。録音は残っています。ボタンを押してやり直してください。',
        ko: '변환에 실패했습니다. 녹음은 보관되어 있습니다. 버튼을 눌러 다시 시도하세요.',
        pt: 'A transcrição falhou. Sua gravação foi mantida: pressione o botão para tentar novamente.',
        ru: 'Расшифровка не удалась. Запись сохранена: нажмите кнопку, чтобы повторить.',
        zh: '转写失败。录音已保留：请按按钮重试。',
    },
} satisfies Record<string, Word>;

export type WordKey = keyof typeof WORDS;

/** The word for `key`: the app's locale, else this table in the chat's language (`pt-BR` → `pt`), else English. */
export function word(config: AparteConfig, key: WordKey): string {
    const locale = config.getLocale() as unknown as Record<string, unknown>;
    const fromApp = locale[key];
    if (typeof fromApp === 'string' && fromApp) return fromApp;
    const tag = locale['tag'];
    const language = typeof tag === 'string' && tag ? tag.split('-')[0]!.toLowerCase() : 'en';
    const table: Word = WORDS[key];
    return table[language as Language] ?? table.en;
}
