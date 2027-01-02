/**
 * Writes `src/openui/lang-system-prompt.ts` from the library itself.
 *
 * The rules and examples are the reference app's, from
 * thesysdev/open-intelligent-ui `src/lib/prompt-options.ts`, because this app
 * extends the library the same way it does: SearchImage, Map/MapMarker and
 * `@CopyToClipboard` all exist here (`src/openui/intelligent-ui-extensions.tsx`).
 * So the rules that talk about photos and maps are copied, not paraphrased, and
 * a library bump that rewords one fails here instead of dropping it silently.
 *
 * Hermes house rules come last: they are about our product's tone, not about what
 * the library can draw.
 */
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { additionalRules, examples, library, promptOptions } from '@openuidev/intelligent-ui-library'

import { exampleShoppingList, exampleTrip } from './openui-reference-examples.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The reference app's rule rewrites, keyed by the opening words the library uses. */
const appRules = {
  'Compose the answer like a page': [
    'Compose the answer like a page, not a form letter: a Title, a short Text, then a mix of blocks that show the content. SearchImage for every place, dish, plant or thing that has a look (the app finds the photo, so never say you cannot show photos); Row, Grid and Carousel to set things side by side; Badge rows for quick facts; Card only to group a block; Popover for an aside. A product is not one of those things: its photo follows the product rules at the end.',
  ],
  'Use Image only with a URL': [
    'Use Image only with an image URL a tool returned in this conversation, and never write an image URL yourself. A URL the user typed, a URL from memory or one you compose never qualifies. Every other photo is SearchImage, which finds one for its query.',
  ],
  'A photo beside text is a media row': [
    'A photo beside text is a media row: Row([Box([SearchImage(query, 1.33)]), Col([Title(..., "md"), Row([Badge(...), Badge(...)], 1, null, null, true), Text(..., "sm")], 2)], 4, "start"). The app sizes the photo to a third of the row (at most 200px) and top-aligns the text. Facts are Badges, never Buttons or boxed pills.',
    'Every SearchImage query names the exact subject the user will recognise ("flat-pack bookshelf assembly", "Sonoma Plaza"), never a generic scene. For a product it names brand, model and variant ("iPhone 16 Pro Max 256 GB natural titanium"), never the brand alone. If no photo would show the subject, use no image.'
  ],
  'Pick the medium that shows the idea': [
    'Pick the medium that shows the idea: Chart for numbers across time or categories; Svg drawings for shapes, parts and movement; Map with MapMarker for places and routes; Table for comparisons; Flashcard and Celebration for learning and games; HtmlView only for a game or animation that needs a loop.'
  ],
  'Answer a plain knowledge or safety question': [
    'Answer a plain knowledge or safety question with Markdown text, adding a SearchImage or a Quote only where it helps.'
  ]
}

function withAppRules(base) {
  const unused = new Set(Object.keys(appRules))

  const rules = base.flatMap(rule => {
    const opening = Object.keys(appRules).find(candidate => rule.startsWith(candidate))

    if (!opening) {
      return [rule]
    }

    unused.delete(opening)

    return appRules[opening]
  })

  if (unused.size) {
    throw new Error(`Library rules not found: ${[...unused].join(', ')}`)
  }

  return rules
}

// The library's step-by-step example, required the way the reference app requires it.
const stepsExample = examples.find(entry => entry.startsWith('Example 3: Step-by-step'))
if (!stepsExample) {
  throw new Error('Library example not found: Example 3: Step-by-step')
}

const houseRules = [
  'A program is the whole answer. When you answer with a program, write no sentence before it and none after it: no greeting, no "here are three options", no closing summary.',
  'Never repeat in prose what the program already shows. Do not restate card titles, prices, table rows or badge text.',
  'Never explain the controls or tell the reader what to do with them ("geser untuk lihat semua", "klik untuk balik", "pilih salah satu"). The interface shows that by itself.',
  'Write prose only when there is no program, or for a fact the program cannot carry (a caveat, a source, a limit). One short sentence is enough.',
  'When prose and a program would say the same thing, keep the program and drop the prose.',
  'Never build a sentence out of a field the reader may leave empty. A free-text input (a name, a note) belongs in a label, never inside a sentence: write "Kirim 3 paket ke Bandung", never "Kirim 3 paket ke di Bandung". Only values that always have one (a select, a stepper, a slider) may be composed into a sentence.',
  'A product answer is one card per variant, never one card per family. Every SKU the answer covers gets its own card with its own name, variant, price, currency and source: four variants are four cards in a Grid or Carousel, not one Card that names them in a line. A variant list with a price or a source missing is a Table, not a set of cards.',
  'A product photo is never a guess. SearchImage takes the subject, then optional aspectRatio, radius, fit, kind and source: SearchImage("iPhone 16 Pro Max 256 GB natural titanium", 1.33, "md", null, "product", "https://the-source-url"). With kind: "product" the app draws a "no verified photo" placeholder with that source link; Image is for an image URL a tool returned, nothing else. Never show an encyclopedia or stock photo as a product, and never expect a searched photo to show which variant it belongs to.',
  'Never type a price, a variant, a currency or a source the conversation does not show. When one is missing, say which one is missing instead of filling it in.'
]

const prompt = library.prompt({
  ...promptOptions,
  bindings: true,
  additionalRules: [...withAppRules(additionalRules), ...houseRules],
  examples: [
    `Example 1: A guest stepper that rescales a shopping list, with a checklist and a copy button:\n\n${exampleShoppingList}`,
    `Example 2: A composed trip answer: photos, facts, day rows and a short form:\n\n${exampleTrip}`,
    stepsExample
  ]
})

/**
 * The component signatures come from the library verbatim, and the library's `Image`
 * line still lets a URL the user typed through. This app's rule is stricter: only a
 * URL a tool returned. The line is rewritten here, and a library bump that rewords it
 * fails instead of leaving two rules that disagree.
 */
const signatureRewrites = [
  [
    'Photo from a URL the user or a tool gave; never invent a URL.',
    'Photo from an image URL a tool returned in this conversation; never invent a URL and never reuse one the user typed.'
  ]
]

const finalPrompt = signatureRewrites.reduce((text, [from, to]) => {
  if (!text.includes(from)) {
    throw new Error(`Library signature not found: ${from}`)
  }

  return text.replaceAll(from, to)
}, prompt)

const out = `/**
 * GENERATED by scripts/gen-openui-prompt.mjs from @openuidev/intelligent-ui-library.
 * Do not edit: the generator owns this text.
 */
export const langSystemPrompt = ${JSON.stringify(finalPrompt)}
`
writeFileSync(join(root, 'src/openui/lang-system-prompt.ts'), out)
console.log(`lang-system-prompt.ts: ${finalPrompt.length} chars`)
