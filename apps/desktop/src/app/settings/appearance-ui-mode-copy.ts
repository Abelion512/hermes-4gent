import type { BundledLocale } from '@/i18n'

/** Appearance -> UI mode: plain text, or the interface drawn from a program. */
export interface UiModeCopy {
  title: string
  description: string
  plain: string
  visual: string
}

const COPY: Record<BundledLocale, UiModeCopy> = {
  en: {
    title: 'Intelligent UI',
    description: 'Visual answers with sliders, tables and cards you can use. Native keeps the transcript exactly as Hermes draws it today.',
    plain: 'Native',
    visual: 'Visual'
  },
  zh: {
    title: '智能界面',
    description: '视觉模式用滑块、表格和卡片作答，可直接操作。默认模式只用纯文本作答。',
    plain: '原生',
    visual: '视觉'
  },
  'zh-hant': {
    title: '智慧介面',
    description: '視覺模式以滑桿、表格和卡片作答，可直接操作。預設模式只用純文字作答。',
    plain: '原生',
    visual: '視覺'
  },
  ja: {
    title: 'インテリジェント UI',
    description: 'ビジュアルはスライダーや表、カードで回答し、その場で操作できます。デフォルトはテキストのみで回答します。',
    plain: 'ネイティブ',
    visual: 'ビジュアル'
  },
  ar: {
    title: 'واجهة ذكية',
    description: 'الوضع المرئي يجيب بمنزلقات وجداول وبطاقات قابلة للاستخدام. الوضع الافتراضي يجيب نصًا فقط.',
    plain: 'أصلي',
    visual: 'مرئي'
  },
  ru: {
    title: 'Умный интерфейс',
    description: 'Визуальный режим отвечает ползунками, таблицами и карточками, с которыми можно работать. Обычный режим отвечает только текстом.',
    plain: 'Нативный',
    visual: 'Визуальный'
  },
  fr: {
    title: 'Interface intelligente',
    description: 'Le mode visuel repond avec des curseurs, des tableaux et des cartes utilisables. Le mode par defaut repond en texte seul.',
    plain: 'Natif',
    visual: 'Visuel'
  },
  de: {
    title: 'Intelligente Oberflaeche',
    description: 'Visuell antwortet mit Schiebereglern, Tabellen und Karten, die man bedienen kann. Standard antwortet nur mit Text.',
    plain: 'Nativ',
    visual: 'Visuell'
  },
  es: {
    title: 'Interfaz inteligente',
    description: 'El modo visual responde con controles, tablas y tarjetas que se pueden usar. El modo predeterminado responde solo con texto.',
    plain: 'Nativo',
    visual: 'Visual'
  }
}

export function uiModeCopy(locale: BundledLocale): UiModeCopy {
  return COPY[locale] ?? COPY.en
}
