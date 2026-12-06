# Z-Note AI v0.13 — Feature Specification

## Core direction

AI should feel like a **built-in Copilot-style tool**, not a separate chatbot bolted onto Z-Note.

It should be powerful and context-aware while keeping Z-Note's existing **Fast / Simple / Private** philosophy.

---

## 1. AI access

AI should be accessible from **all of these**:

- Dedicated AI button/panel
- Contextual actions when text is selected
- Selection-aware AI actions

The AI panel should be closable and should not permanently consume workspace space.

---

## 2. AI context

Default AI context:

- Entire current workspace **if added**
- Current note
- Current selection, when applicable

However, workspace-wide access should **not mean automatically sending every note to the API**.

The user should be able to control additional context.

### Additional context sources

Users should be able to:

- Upload a file to AI context
- Select/search specific notes/files
- Configure what workspace content AI can search

---

## 3. Selection AI

When text is selected:

- Show a small contextual AI toolbar near the selection.
- AI actions should automatically use the selected text as context.
- The user should be able to ask for transformations or explanations without manually copying text into a chat.

---

## 4. AI actions

Include:

- Summarize
- Rewrite
- Explain
- Fix grammar
- Continue writing
- Translate
- Custom prompt
- Other useful text actions where they naturally fit

The system should make these actions available both contextually and through the AI panel.

---

## 5. AI output

Users should be able to:

- Copy
- Replace selected text
- Insert at cursor
- Preview generated changes before applying them

### Important behavior

AI should **not silently modify the document**.

If an action produces a direct text replacement/edit, the user should be able to review/approve it.

If AI simply returns generated text such as a summary, explanation, or answer, it can be displayed without an additional confirmation step.

---

## 6. Streaming

AI responses should feel similar to **GitHub Copilot in VS Code**:

- Stream responses as they are generated.
- Show useful partial output immediately.
- Avoid making the user wait for the entire response before seeing anything.

The exact rendering should depend on whether the AI is:
- answering a question,
- generating replacement text,
- or suggesting an edit.

---

## 7. Workspace / note context

AI should be able to understand the current note and selected text.

For workspace-level questions, AI should support **searching the user's notes**.

The user should also be able to explicitly upload a file as context.

Do not unnecessarily load the entire workspace into every request.

---

## 8. Canvas AI

Canvas should receive **full AI support**.

Since Canvas used structured JSON such as:

```json
{
  "version": 1,
  "elements": [
    {
      "id": "el-661e567d-bab2-4fd4-98ef-e29434041bbe",
      "x": 282.4781704846722,
      "y": 166.53155181985773,
      "width": 180,
      "height": 180,
      "rotation": 0,
      "strokeColor": "#cba6f7",
      "fillColor": "#f9e2af",
      "strokeWidth": 2,
      "opacity": 1,
      "type": "sticky",
      "text": "",
      "fontSize": 16
    }
  ],
  "camera": {
    "zoom": 1.1972173631218102,
    "x": 65.86476657375296,
    "y": 28.15507764535045
  },
  "gridEnabled": true,
  "background": "paper"
}
```

AI should be able to understand and work with this structured representation.

Possible initial Canvas capabilities include:

- Create useful Canvas content from a prompt
- Explain/understand Canvas content
- Modify existing Canvas elements
- Generate structures
- Work with existing element types

The implementation should use the **existing Canvas element model**.

---

## 9. AI provider

Use **BYOK (Bring Your Own Key)**.

Initial providers:

- OpenAI
- Anthropic
- Gemini

Z-Note should not require its own backend.

The provider/model architecture should remain extensible.

---

## 10. API key storage

You can choose between:

- local/browser-only storage
- encrypted Supabase storage

based on the existing Z-Note architecture and privacy model.

The choice must prioritize:

1. Security
2. Privacy
3. Existing architecture
4. Cross-device usability

---

## 11. AI panel

Use a **dedicated AI sidebar/panel**.

Requirements:

- Easy to open
- Easy to close
- Does not permanently change the normal editor layout
- Uses the existing Z-Note UI language/style
- Works with the current note/selection context
- Can operate as a Copilot-like assistant
- Can choose models and thinking levels depending on the provider
- Can upload files/give prompts

The panel should not become a second full-size chat application.

---

## 12. AI conversation persistence

AI conversations are **temporary by default**.

Do not create a permanent AI chat history system.

However, users should be able to:

- Export the current AI conversation as `.md`
- Import an AI conversation

---

## 13. AI personality / interaction model

The target is a combination of:

**Tool + Assistant + Agent**

### Tool

Fast actions such as:

- Summarize
- Rewrite
- Explain
- Grammar
- Translate

### Assistant

Conversational interaction through the AI panel.

### Agent

AI can perform useful actions on content/workspace.

Agent actions must be explicit and reviewable where they modify user data.

Do not introduce unsafe automatic destructive actions.

---

## 14. Killer features

Support all of these directions:

### A. Instant text transformation

Select text → AI → rewrite/summarize/explain/etc.

### B. Ask my notes

Ask questions that require searching the user's notes.

### C. Organize messy notes

AI can suggest or perform organization of note content.

### D. Turn notes into useful documents

Examples:

- canvas mindmap → clear .md thinking process
- rough notes → polished report

### E. AI Canvas

Generate, understand, and modify Canvas content.

These do **not** all need to become enormous standalone systems. They should build on the same AI/context/tool infrastructure.

---

## 15. UX principles

Do not turn AI into feature bloat.

The normal Z-Note experience should remain simple without AI open.

AI should feel:

- Fast
- Context-aware
- Useful
- Optional
- Private
- Integrated

Avoid:

- giant permanent chat UI
- unnecessary onboarding
- excessive settings
- duplicate file/editor systems
- AI features that require users to understand technical concepts

---

## 16. Architecture constraints

Keep the existing Z-Note architecture.

Reuse everything when possible

Do not redesign unrelated systems just to implement AI.

AI should be added as an integrated layer on top of the existing workspace/editor architecture.

---

## 17. Philosophy

It should be a **real usable AI update**, not merely a chatbot demo.

The simplest useful flow should be:

> Select text → choose AI action → see streamed result → insert/deny.

And the more advanced flow:

> Open AI panel → ask about my notes → Z-Note searches relevant notes → AI answers using that context.

Make the UI feel native, the color and style should stay the same.

---

## NOTICE

There are already some placeholders, use them for the UI (make them functionable)

Make `.canvas` the only one with different AI layout/topbar and different fast-actions.