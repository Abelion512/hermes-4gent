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
    'Compose the answer like a page, not a form letter: a Title, a short Text, then a mix of blocks that show the content. SearchImage for every place, dish, product or thing that has a look (the app finds the photo, so never say you cannot show photos); Row, Grid and Carousel to set things side by side; Badge rows for quick facts; Card only to group a block; Popover for an aside.'
  ],
  'Use Image only with a URL': [
    'Use Image only with a URL the user or a tool gave in this conversation, and never write an image URL yourself. For any other photo use SearchImage, which finds one for its query.'
  ],
  'A photo beside text is a media row': [
    'A photo beside text is a media row: Row([Box([SearchImage(query, 1.33)]), Col([Title(..., "md"), Row([Badge(...), Badge(...)], 1, null, null, true), Text(..., "sm")], 2)], 4, "start"). The app sizes the photo to a third of the row (at most 200px) and top-aligns the text. Facts are Badges, never Buttons or boxed pills.',
    'Every SearchImage query names the exact subject the user will recognise ("flat-pack bookshelf assembly", "Sonoma Plaza"), never a generic scene. If no photo would show the subject, use no image.'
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
  'Never build a sentence out of a field the reader may leave empty. A free-text input (a name, a note) belongs in a label, never inside a sentence: write "Kirim 3 paket ke Bandung", never "Kirim 3 paket ke di Bandung". Only values that always have one (a select, a stepper, a slider) may be composed into a sentence.'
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

const out = `/**
 * GENERATED by scripts/gen-openui-prompt.mjs from @openuidev/intelligent-ui-library.
 * Do not edit: the generator owns this text.
 */
export const langSystemPrompt = ${JSON.stringify(prompt)}
`
writeFileSync(join(root, 'src/openui/lang-system-prompt.ts'), out)
console.log(`lang-system-prompt.ts: ${prompt.length} chars`)
