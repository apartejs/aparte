/**
 * The words this plugin's controls say beside core's ("Regenerate with…", the reasoning
 * picker's name), in the chat's language.
 *
 * Core's locale is a closed list of what CORE draws, so this plugin reads its own keys off
 * `getLocale()` and defaults them here: the app's locale first, then this table for the chat's
 * language (the ten `@aparte/locales` ships), then English.
 *
 *   aparteGlobalConfig.extendLocale({ regenerateWith: 'Réessayer avec…' });
 */
import type { AparteConfig } from '@aparte/core';

type Language = 'fr' | 'de' | 'es' | 'it' | 'ja' | 'ko' | 'pt' | 'ru' | 'zh';
type Word = { en: string } & Partial<Record<Language, string>>;

export const WORDS = {
    /** The action in a reply's bar, and the name of the menu it opens. */
    regenerateWith: {
        en: 'Regenerate with…', fr: 'Régénérer avec…', de: 'Neu generieren mit…', es: 'Regenerar con…',
        it: 'Rigenera con…', ja: '別のモデルで再生成…', ko: '다른 모델로 다시 생성…', pt: 'Regenerar com…',
        ru: 'Сгенерировать заново с…', zh: '使用其他模型重新生成…',
    },
    /** What the menu says while the models are being fetched. */
    regenerateWithLoading: {
        en: 'Loading models…', fr: 'Chargement des modèles…', de: 'Modelle werden geladen…', es: 'Cargando modelos…',
        it: 'Caricamento dei modelli…', ja: 'モデルを読み込み中…', ko: '모델을 불러오는 중…', pt: 'Carregando modelos…',
        ru: 'Загрузка моделей…', zh: '正在加载模型…',
    },
    /** What the menu says when no provider offers a model. */
    regenerateWithEmpty: {
        en: 'No model to choose', fr: 'Aucun modèle à choisir', de: 'Kein Modell zur Auswahl', es: 'Ningún modelo para elegir',
        it: 'Nessun modello da scegliere', ja: '選べるモデルがありません', ko: '선택할 수 있는 모델이 없습니다', pt: 'Nenhum modelo para escolher',
        ru: 'Нет моделей для выбора', zh: '没有可选的模型',
    },
    searchModels: { en: 'Search models', fr: 'Chercher un modèle', de: 'Modelle suchen', es: 'Buscar modelos', it: 'Cerca modelli', ja: 'モデルを検索', ko: '모델 검색', pt: 'Pesquisar modelos', ru: 'Поиск моделей', zh: '搜索模型' },
    noModelFound: { en: 'No model matches', fr: 'Aucun modèle trouvé', de: 'Kein Modell gefunden', es: 'Ningún modelo coincide', it: 'Nessun modello trovato', ja: '一致するモデルがありません', ko: '일치하는 모델이 없습니다', pt: 'Nenhum modelo encontrado', ru: 'Модели не найдены', zh: '没有匹配的模型' },
    reasoningLevel: {
        en: 'Reasoning', fr: 'Raisonnement', de: 'Nachdenken', es: 'Razonamiento',
        it: 'Ragionamento', ja: '推論', ko: '추론', pt: 'Raciocínio',
        ru: 'Рассуждение', zh: '推理',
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
