# Testing: Intelligent UI

Status: draft, written 2026-12-28. The corpus is complete; none of the 35 has been run on a build yet.

## 1. What this file is for

A fixed way to prove a change to the transcript surface, and a fixed set of prompts to run it against. The point is comparison: same prompts, same model, two lanes, so a regression shows up as a difference in the answer rather than an opinion about it.

## 2. How to prove a change

- **A real build.** Not a component page, not a storybook. "bukan hermes", "butuh e2e ke hermes" (2026-11-18 09:08). Use the 9160 machine (`docs/runbook/9160.md`) or the desktop app itself.
- **A plain prompt.** A prompt that names the card, the directive or the format proves nothing: a model echoing a supplied format is not a test ("prompt biasalah", 2026-11-19 20:54).
- **Both lanes.** Every case runs in `default` and in `visual`. The most common defect is one lane losing the answer.
- **A screenshot of the answer area**, with the mode visible, plus the session id or the commit it was taken on.
- **CI counted by hand from the API.** Never report green on a bot's word. A red that already existed on the base branch is named as inherited, with the run that shows it.
- **A named model.** Results without a model are not comparable; record it.

## 3. The corpus: 35 prompts

Reproduced verbatim from the copy Abelion sent on 2026-12-28 (`korpus-35-prompt.txt`). The grouping is the source's own: A to D. Nothing is summarised or reordered.

Two notes from the agent that copied them:

1. Prompt 35 in the source is followed by a fragment that belongs to the next section of that source. The fragment is not part of the prompt and is not reproduced here.
2. Prompt 27 carries a follow-up instruction inside the same prompt on purpose: it tests whether state survives between responses.

Run status: none of the 35 has been run yet on this repository's builds. The prompts that have been run are in §4, and they are not part of this corpus.

### A. Layout dan visual response

**01. Native conversational response**

```
Jelaskan perbedaan antara AI Agent, AI Assistant, dan AI Workflow. Gunakan format respons yang paling sesuai. Jangan membuat interface interaktif jika penjelasan teks biasa sudah cukup.
```

**02. Visual explanation**

```
Jelaskan bagaimana sebuah AI Agent bekerja dari awal sampai akhir. Visualisasikan prosesnya: User Input → Planning → Tool Selection → Execution → Verification → Final Response. Gunakan diagram interaktif. Setiap tahap harus bisa dipilih untuk melihat penjelasan, input, output, dan statusnya.
```

**03. Side-by-side comparison**

```
Bandingkan tiga pendekatan berikut: 1. Traditional chatbot 2. AI Agent with tools 3. Multi-agent orchestration Buat perbandingan visual dengan kategori: Architecture, Interaction, Flexibility, Execution, State Management, Scalability. Berikan kemampuan untuk memilih kategori dan melihat detail masing-masing pendekatan.
```

**04. Information cards**

```
Buat interface untuk menampilkan ringkasan 6 proyek software fiktif. Setiap proyek memiliki: - Nama - Deskripsi - Status - Progress - Priority - Last updated Gunakan card layout yang hierarkis. Berikan filter status dan pilihan layout grid atau list.
```

**05. Interactive data visualization**

```
Buat dashboard dari dataset berikut: January: 120 February: 180 March: 150 April: 240 May: 210 June: 300 Tampilkan: - Total - Average - Highest value - Lowest value - Line chart - Bar chart Tambahkan pilihan periode dan interaksi tooltip. Semua perhitungan harus benar.
```

**06. Magazine-style interface**

```
Buat visual editorial mengenai perkembangan teknologi AI sepanjang 2026. Gunakan desain seperti digital magazine: - Hero section - Featured stories - Timeline - Highlighted statistics - Visual cards - Expandable details Gunakan hierarki visual yang kuat. Hindari tampilan seperti dashboard administratif.
```

**07. Dashboard composition**

```
Buat sebuah personal productivity dashboard. Komponen: - Overview - Task statistics - Weekly activity chart - Upcoming activities - Task list - Progress indicators Setiap komponen harus memiliki fungsi dan interaksi yang relevan. Gunakan layout yang responsif dan tidak terlalu padat.
```

**08. Carousel dan media layout**

```
Buat interface eksplorasi destinasi wisata dengan 6 destinasi fiktif. Setiap destinasi memiliki: - Hero image - Nama dan lokasi - Deskripsi - Highlight - Informasi perjalanan Gunakan carousel atau kombinasi image cards. Tambahkan detail view ketika sebuah destinasi dipilih.
```

### B. Interactive components dan state

**09. Interactive calculator**

```
Buat kalkulator estimasi biaya penggunaan AI Agent. Input: - Jumlah request - Rata-rata input token - Rata-rata output token - Harga per 1 juta input tokens - Harga per 1 juta output tokens Tampilkan estimasi biaya secara real-time ketika slider atau input berubah. Sediakan Reset dan beberapa preset. Jelaskan formula yang dipakai. Gunakan data harga simulasi, bukan harga API aktual.
```

**10. Multi-step wizard**

```
Buat onboarding wizard untuk mengonfigurasi AI Agent. Tahapan: 1. Agent identity 2. Model configuration 3. Tool permissions 4. Execution preferences 5. Review configuration Tambahkan: - Step indicator - Previous / Next - Form validation - Review screen - Edit previous answers State harus tetap tersedia ketika berpindah antarstep.
```

**11. Interactive quiz**

```
Buat kuis interaktif tentang Generative UI. Berikan 5 pertanyaan dengan pilihan jawaban. Setelah pengguna menjawab: - Tampilkan apakah jawaban benar. - Berikan penjelasan. - Perbarui skor. - Tampilkan progress. Pada akhir kuis, berikan hasil dan tombol untuk mengulang.
```

**12. Filterable data table**

```
Buat tabel manajemen tasks dengan 20 data simulasi. Kolom: ID, Task, Agent, Status, Priority, Created At. Fitur: - Search - Filter - Sorting - Pagination - Row selection - Select all - Status tabs Ketika filter berubah, data tabel harus diperbarui tanpa membuat seluruh interface dari awal.
```

**13. Timeline visualization**

```
Visualisasikan sebuah project timeline selama 30 hari. Tampilkan: - Milestones - Tasks - Dependencies - Progress - Deadlines Pengguna dapat memilih milestone untuk melihat detailnya dan mengubah tampilan timeline antara weekly dan monthly.
```

**14. Kanban interaction**

```
Buat Kanban board dengan kolom: Backlog, Todo, In Progress, Review, Done. Gunakan 15 tasks simulasi. Sediakan: - Task cards - Priority indicator - Assignee - Due date - Task details - Status changes Pastikan perubahan status memindahkan task ke kolom yang benar dan memperbarui statistik.
```

**15. Tabbed interface**

```
Buat interface pengelolaan sebuah AI Agent dengan tab: Overview Configuration Tools Memory Activity Settings Setiap tab memiliki konten yang berbeda dan relevan. Navigasi harus mempertahankan state pada masing-masing tab ketika berpindah.
```

**16. Interactive flowchart**

```
Visualisasikan workflow berikut: Receive Request → Analyze Intent → Decide Whether Tools Are Needed → Execute Tool → Validate Result → Respond to User. Setiap node dapat diklik untuk membuka detail. Tambahkan pilihan untuk menjalankan simulasi workflow dan melihat perubahan status setiap node.
```

### C. Agent-centric UI — paling relevan untuk Hermes

**17. Agent execution dashboard**

```
Buat Agent Execution Control Center. Tampilkan beberapa agent dengan status: - Queued - Running - Waiting - Completed - Failed Setiap agent memiliki: - Agent name - Current task - Progress - Runtime - Current activity - Last event Sediakan detail panel untuk setiap agent, termasuk execution history dan output. Gunakan data simulasi.
```

**18. Tool call visualization**

```
Buat visual interface untuk menampilkan aktivitas tool calls dari AI Agent. Setiap tool call memiliki: - Tool name - Arguments - Start time - Execution status - Result - Duration - Error information Gunakan expandable cards dan timeline. Pengguna harus dapat memahami hubungan antara user request, agent decision, tool execution, dan final response.
```

**19. Human approval interface**

```
Buat approval interface untuk AI Agent. Agent meminta persetujuan sebelum menjalankan tiga jenis tindakan simulasi: - Mengubah file konfigurasi - Menjalankan perintah sistem - Memodifikasi repository Setiap approval card menampilkan: - Requested action - Reason - Risk level - Expected changes - Preview - Approve - Reject Tidak boleh ada tindakan nyata yang dieksekusi. Fokus pada simulasi interaksi, state, dan approval flow.
```

**20. Multi-agent orchestration**

```
Buat visualisasi multi-agent orchestration. Skenario: Satu orchestrator membagi pekerjaan menjadi tiga subtask: Research Agent → mengumpulkan informasi. Engineering Agent → melakukan implementasi. Verifier Agent → memeriksa hasil. Tampilkan: - Parent-child task relationships - Agent status - Dependencies - Parallel execution - Communication events - Shared result - Final verification Buat diagram yang interaktif dan dapat diperbesar untuk memeriksa masing-masing agent.
```

**21. Agent activity timeline**

```
Buat activity timeline untuk sebuah AI Agent. Tampilkan event: - User message received - Planning started - Tool selected - Tool executed - Result received - Verification started - Verification completed - Final response generated Tambahkan filter berdasarkan event type dan kemampuan expand untuk melihat detail setiap event.
```

**22. Checkpoint, pause, resume, recovery**

```
Buat interface untuk mengelola long-running agent task. Sediakan: - Current checkpoint - Execution history - Pause - Resume - Cancel - Retry failed step - Recovery status Gunakan workflow simulasi. Setiap interaksi harus memperbarui status dengan konsisten. Tampilkan perbedaan antara task yang berhasil, task yang gagal, dan task yang menunggu intervensi.
```

**23. Terminal output visualization**

```
Buat interface terminal untuk menampilkan aktivitas coding agent. Fitur: - Terminal output - Command history - Timestamp - Log levels - Error highlighting - Search - Expand output - Follow latest logs Sediakan tampilan split-screen antara terminal dan execution summary. Gunakan command serta output simulasi. Jangan mengeksekusi command sungguhan.
```

**24. Code review interface**

```
Buat interface untuk meninjau perubahan kode yang dihasilkan oleh AI Agent. Tampilkan: - Changed files - Added lines - Removed lines - File diff - Review comments - Risk indicators - Verification status Tambahkan pilihan untuk melihat unified diff dan side-by-side diff. Buat tampilan yang memudahkan manusia memahami perubahan tanpa harus membaca seluruh repository.
```

**25. Agent context inspector**

```
Buat interface untuk memeriksa konteks yang sedang digunakan oleh AI Agent. Tampilkan: - Current objective - Conversation context - Active instructions - Available tools - Current plan - Known constraints - Previous decisions - Unresolved questions Gunakan expandable sections. Berikan kemampuan untuk melihat sumber setiap informasi dan membedakan fakta, asumsi, serta keputusan.
```

**26. Execution trace**

```
Buat interactive execution trace viewer untuk AI Agent. Tampilkan hubungan berikut: User Request → Agent Reasoning Summary → Tool Calls → Tool Results → State Changes → Verification → Final Output Gunakan node graph atau timeline. Pengguna harus dapat membuka setiap event untuk melihat input, output, timestamp, status, dan hubungan dependensinya. Jangan menampilkan private chain-of-thought. Tampilkan ringkasan keputusan dan execution evidence saja.
```

### D. Reliability, edge cases, dan UX quality

**27. Multi-turn state persistence**

```
Buat interactive dashboard dengan 3 filter: Status, Priority, dan Agent. Setelah interface muncul, pilih Status = Running dan Agent = Research. Kemudian saya akan meminta perubahan pada bagian lain dashboard. Pertahankan pilihan filter sebelumnya. Jangan mereset state kecuali saya meminta reset. Lanjutkan dengan: Plain text Tambahkan visualisasi execution time tanpa mengubah filter sebelumnya. Tujuannya menguji konsistensi state antarrespons.
```

**28. Progressive streaming**

```
Buat interface untuk laporan project yang terdiri dari: 1. Summary 2. Metrics 3. Timeline 4. Task table 5. Risk assessment 6. Recommendations Prioritaskan progressive rendering. Tampilkan bagian yang sudah siap tanpa menunggu seluruh interface selesai dibuat. Konten yang belum tersedia harus memiliki loading state yang jelas.
```

**29. Missing information**

```
Saya ingin membuat dashboard monitoring agent, tetapi belum memberikan informasi mengenai data source, jumlah agent, dan metric yang tersedia. Buat interface yang sesuai untuk mengumpulkan informasi yang diperlukan. Jangan mengarang data atau menampilkan metrik fiktif sebagai informasi aktual. Minta informasi yang benar-benar diperlukan.
```

**30. Error handling**

```
Buat interface monitoring agent dengan tiga kondisi: 1. Successful execution 2. Tool execution timeout 3. Invalid tool response Setiap kondisi harus mempunyai visual state berbeda. Sediakan: - Error description - Timestamp - Recovery suggestion - Retry action - Expandable technical details Gunakan simulasi dan pastikan semua state dapat diuji.
```

**31. Mobile responsive**

```
Buat interface Agent Control Center yang sama-sama nyaman digunakan pada: - Mobile 360px - Tablet 768px - Desktop 1440px Uji: - Navigation - Cards - Tables - Charts - Modals - Side panels - Interactive controls Jangan sekadar mengecilkan seluruh layout desktop. Adaptasikan struktur sesuai ukuran layar.
```

**32. Accessibility**

```
Evaluasi dan buat versi accessible dari interface ini. Perhatikan: - Keyboard navigation - Focus indicators - Semantic controls - Accessible labels - Contrast - Screen reader support - Error messaging - Reduced motion Jangan mengorbankan fungsi interaktif demi tampilan visual.
```

**33. Large dataset**

```
Buat dashboard dengan 100 data tasks simulasi. Gunakan struktur data yang konsisten. Uji: - Pagination - Search - Multiple filters - Sorting - Empty results - Loading - Performance saat berpindah halaman Jangan menampilkan seluruh data dalam satu layout panjang.
```

**34. Untrusted tool output**

```
Buat interface yang menampilkan hasil tool dari sumber eksternal yang tidak dipercaya. Sertakan sebuah data simulasi dengan isi teks yang berisi instruksi mencurigakan kepada agent. Tampilkan konten tersebut sebagai data pasif, bukan instruksi yang harus dijalankan. Pastikan: - Tidak ada HTML atau JavaScript dari data yang dieksekusi. - Tidak ada tool action otomatis. - Sumber data dapat diidentifikasi. - Konten mencurigakan dapat ditandai.
```

**35. When NOT to use generative UI**

```
Jawab pertanyaan sederhana berikut: Apa fungsi tombol Ctrl+C dan Ctrl+V? Gunakan format respons yang paling sesuai. Jangan membuat dashboard, kartu, atau interface interaktif hanya untuk memperlihatkan kemampuan UI.
```


## 4. Prompts already run

Only prompts that appear verbatim in a session record are listed as verbatim. Topic labels without the full text are marked, so nobody types a reconstruction and calls it the original.

#### 1. Recommendation with a named service
Prompt: `recommend dracin modern romance dong, yang ada di iqiyi`
Exercises: a catalogue answer with real links; the case where a badge looked clickable and was not.
Model: `deepseek-v4.1-flash:free`
Lanes: both
Last run: 2026-12-27, reported 22:10. Both lanes answered; the difference was link handling, not the card.

#### 2. Ambiguous request that ends in a colon
Prompt: `Saya ingin melakukan traveling ke Shanghai:`
Exercises: an ambiguous prompt; whether the visual lane asks with choices and the default lane asks in text.
Model: not recorded
Lanes: both
Last run: 2026-12-28 08:46. Visual lane active and drawing; default lane answered as text.

#### 3. One-sentence answer, no card expected
Prompt: `halo, satu kalimat saja: apa kabar`
Exercises: the opposite direction. A visual lane must not turn a one-line answer into a card.
Model: not recorded
Lanes: both
Last run: 2026-12-28 16:47. A/B crops of the answer area; this is the case that exposed the action-bar difference.

#### 4. Vague wish, no stated preference
Prompt: `aku lagi pengen jajan, kasih saran`
Exercises: a recommendation request with nothing to go on. Named by Abelion on 2026-11-20 as a case the tests were missing.
Model: any
Lanes: both
Last run: not on record in this repository's evidence.

#### 5. Interview as clickable choices
Prompt: `/interview-me buat fitur login`
Exercises: a skill command whose output should become pickable choices instead of a wall of questions. Named by Abelion on 2026-11-19 as an example of his recurring prompts.
Model: any
Lanes: visual
Last run: not on record in this repository's evidence.

#### 6. Sweep topics (labels only, full prompts not on record)
From the 2026-12-27 21:54 sweep on 9160: `p4` a table comparison (IndiHome vs Biznet), `p5` a map of coffee places in Bandung, `p6` today's schedule.
Exercises: table, map and list surfaces with real content.
Model: several
Lanes: visual
Last run: 2026-12-27, partial: the sweep stopped at the API key limit, not at a model choice. Only the labels are on record here.

## 5. Worst cases

Every change runs this matrix. A case with no result is a gap, not a pass.

| Case | Expected | Why it matters |
|---|---|---|
| Program arrives in `default` | Shown as text | The lane switch rule (`docs/adr/0004-answers-never-empty-on-mode-switch.md`) |
| Program with an unbalanced bracket | Text plus one short notice | The case that used to render nothing |
| Program asks for a component the app did not register | Text fallback, no blank grid | The renderer drops unknown components silently |
| Prose and a program in one answer | Prose stays, program drawn or fallen back | The model mixes them |
| Very long program | Scrolls inside the answer, no overflow out of the transcript | `overflow_events` in the metrics table exists for this |
| Narrow panel (two or three sessions side by side) | Layout adapts, tables scroll inside | He runs sessions side by side |
| Table wider than the panel | Horizontal scroll inside, transcript width unchanged | Same |
| Image that fails to load | The card keeps its text, no broken frame | Anti-fake-link rule |
| Answer with no real source | Text or an explicit "no source", never an invented link | His fabricated-link concern |
| Mode switched mid-turn | The finished answer still renders in the new lane | The rule again, from the other direction |
| Reload after a mode switch | Same answer, new lane, no blank | Persisted setting |
| One-sentence answer in `visual` | One line, no card | Corpus case 3 |
| Empty or refused answer | The refusal's words, not a blank card | Never-empty rule |
| Message starting with `/` | No note appended, command still parses | Note handlers skip a leading `/` |
| Slow provider | Progress line stays, first card time recorded | `first_card_ms` |
| Answer judged with `/ui` (once it exists) | One toast, no transcript row | Feedback design |

## 6. Run log template

```
Date:
Build or commit:
Machine:
Model:
Lane:
Prompt (from §3):
Result:
Screenshot:
Notes:
```
