# Changing anything that shows on screen

Read this before you touch anything a person looks at: layout, spacing, colour, a card, a bar, a tab, a panel. Not after the change is built.

Follow this every time a change touches what a person sees. Skipping a step is how a change gets built, reviewed, and still misses.

1. **Find the reference first.** If there is a page the person using it already treats as right (for example `hermes.abelion.my.id`), that page is the reference. Do not infer the look from another build or from memory.
2. **Open both, and measure both yourself.** Same width, at least 1600 and 720, and both in the same session so you are looking at the two of them at once rather than at a memory of one. A single build on its own proves nothing.
3. **Write the differences down, one per line:** what to remove, what to add, what to change. Anything already the same stays out of the list and is not touched.
4. **Then fix.** Only what the list says.
5. **Proof comes from the running page,** after a build that actually contains the change. A component render, a mock, or a shot from another machine does not count.
6. **If the reference will not open, say so.** Do not guess the look and then ask the person using it about something you could have measured yourself.

Write the words for a person, not for a compiler: "arrow buttons", not "chevron controls"; "the card row", not "the rail".
