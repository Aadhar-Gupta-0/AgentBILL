# TrueForge features behind the dispute pack: what was proven

The audit agent (`src/forge.ts`) keeps user questions, generative UI and the sandbox off. The
dispute-pack agent (`src/pack-forge.ts`) turns two of them on. This page records what each
feature really does, observed on a real local TrueForge server (`@truefoundry/trueforge` 0.189.0,
`STANDALONE=true`, started by `src/runtime.ts`) through `@truefoundry/trueforge-sdk` 0.189.0,
with a scripted OpenAI-compatible provider standing in for the model. No live model was called.
Type names are the SDK's (`TrueForgeApi.*`, files under
`node_modules/@truefoundry/trueforge-sdk/dist/cjs/api/types/`). Event shapes are copied from the
observed turn stream, with ids shortened.

| Feature | Verdict | Sandbox needed | Used by the pack |
|---|---|---|---|
| Ask user questions | Works | No | Yes |
| Generative UI (OpenUI) | Works | No | Yes, for a code-built table the agent relays |
| Artifacts | Does not work here: dropped | Yes, plus a hosted tenant flag and object store | No |

Server capabilities reported by `client.server.getCapabilities()` on this runtime
(`CapabilitiesData`):

```json
{"sandbox":{"enabled":false,"environments":{"enabled":true}},
 "skill":{"enabled":false,"reason":"Skills run in a sandbox, which is not configured."},
 "webSearch":{"enabled":false,"reason":"Web search needs a provider, which is not configured."},
 "autoModelRouting":{"status":"not_supported"},
 "artifacts":{"status":"not_supported"},
 "sessionSharing":{"granularity":"tenant"}}
```

## Tools the model was offered

Saved agent with `config.askUserQuestions.enabled: true`, `config.generativeUi.enabled: true`,
`config.sandbox.enabled: false` and no MCP server. The scripted provider received exactly three
function tools, with unprefixed names:

- `ask_user_question` — parameters `{ question: string, options: string[] (0 to 5) }`, both required.
- `get_current_datetime` — no parameters. TrueForge adds it to every agent, the audit agent included.
- `get_openui_instructions` — no parameters.

No artifact tool was offered. With both flags `false` (the audit agent's setting) neither
`ask_user_question` nor `get_openui_instructions` is offered; a test checks this on the audit
agent. With the pack connector attached the list is those three plus `read_review` and
`submit_pack`, also unprefixed.

## (a) Ask user questions: works

- **Enable:** `AgentSpec.config.askUserQuestions` (`AskUserQuestionsConfig { enabled?: boolean }`,
  default `true`) inside `RuntimeConfig`.
- **Model emits:** a call to the built-in tool `ask_user_question` with
  `{"question": "...", "options": ["...", "..."]}`. One option is picked, or free text is typed:
  there is no multi-select. In `model.message` the call carries
  `toolInfo: { type: "truefoundry-system", name: "ask_user_question" }` (`TrueFoundrySystemToolInfo`).
- **Events on the turn stream** (`TurnStreamingEvent`), in the observed order:

  ```json
  {"type":"model.message.delta","id":"01m9…fkqw","threadId":"main","toolCalls":[{"toolInfo":{"type":"truefoundry-system","name":"ask_user_question"},"index":0,"id":"call_9979…","type":"function","function":{"name":"ask_user_question","arguments":""}}]}
  {"type":"tool.response_required","id":"01m9…engx","threadId":"main","toolCalls":[{"id":"call_9979…","sourceEventId":"01m9…fkqw"}]}
  {"type":"turn.update","id":"01m9…yq1","state":{"status":"paused","metrics":{…}},"threadId":null}
  ```

  `tool.response_required` is `ToolResponseRequiredEvent`; each entry of `toolCalls` is a
  `ToolCallRef` whose `sourceEventId` is the id of the `model.message` that holds the question.
  The turn stays `paused` (`TurnStatePaused`) until an answer arrives.
- **Client answers** with `client.sessions.createTurnEvents(sessionId, turnId, { events: [...] })`
  and one `UserToolResponseInputEvent`:

  ```json
  {"type":"user.tool_response","threadId":"main","toolCallId":"call_9979…","content":"Leave out B"}
  ```

  The stream (resubscribed with `subscribeToTurn(..., { afterEventId })`, as `src/forge.ts` does
  for approvals) then shows the stored `UserToolResponseEvent` (the same fields plus `id` and
  `createdAt`), then `turn.update` with `state.status: "running"`. The model's next request holds
  the answer as an ordinary tool message: `{"role":"tool","tool_call_id":"call_9979…","content":"Leave out B"}`.
- **Native UI:** the TrueForge session page shows the question as a card and, once answered,
  "Answered" with the chosen text. Checked in a browser on the probe session.
- **Sandbox:** not needed.
- **Answering in the TrueForge page:** checked once by hand on a fixture desk run (scripted
  provider). The page shows the options as radio buttons with an "Other" text box and a
  Continue button. Choosing "Leave out D" there, while the desk also showed the question,
  finished the pack with that answer recorded and the letter rebuilt by code for B, C and E.
  The pack runner records whichever `user.tool_response` event the stream delivers, so either
  place can answer. No automated test covers the page route; the tests use the SDK route.

## (b) Generative UI: works, as a renderer of the model's own message

- **Enable:** `AgentSpec.config.generativeUi` (`GenerativeUiConfig { enabled?: boolean }`, default
  `true`).
- **What it is:** not a tool that returns UI and not an event. TrueForge adds an `<openui>`
  section to the system prompt and offers `get_openui_instructions`. The model is told to call
  that tool (arguments `{}`) and then to write a fenced ` ```openui ` block in its normal message
  text. The TrueForge web page renders such a block as components. Nothing on the server
  validates the block.
- **Events:** the instructions call is an ordinary system tool call
  (`toolInfo: { type: "truefoundry-system", name: "get_openui_instructions" }`) answered by a
  `tool.response` (`ToolResponseEvent { toolCallId, content }`) whose content is the OpenUI
  language reference (`<openui>…`). The block itself arrives as plain `content` of
  `model.message` / `model.message.delta`, and again in `turn.done` at `state.output.content`.
  There is no dedicated generative-UI event.
- **Client reads it** from the message text. The probe emitted:

  ````
  ```openui
  root = Stack([title, tbl])
  title = TextContent("Disputed lines", "large-heavy")
  tbl = Table([Col("Ref", refs), Col("Fee questioned", fees, "number")])
  refs = ["B", "C"]
  fees = [3000, 2000]
  ```
  ````

  and the session page rendered a heading and a two-column table (B 3000, C 2000). Checked in a
  browser on the probe session.
- **Sandbox:** not needed.
- **Consequence for AgentBILL:** the block is model text, so a model could write any number in
  it. The pack therefore has code build the OpenUI table, return it from `submit_pack`, and
  accept the pack only if the block in the agent's final message equals the code-built one. The
  agent relays; it does not design the table. The rendering is TrueForge's own.

## (c) Artifacts: dropped

- **No agent switch exists.** `RuntimeConfig` has no artifacts field. `ArtifactsCapability`
  (`status: "enabled" | "disabled" | "not_supported"`) is a server capability, and this runtime
  reports `not_supported`.
- **Why:** in the server (`node_modules/@truefoundry/trueforge/dist/main.js`,
  `artifactsCapabilityForTenant`) artifacts are enabled only when the server is not standalone
  and an `ARTIFACTS` tenant entry is switched on; a standalone server always answers
  `not_supported`. The agent-side tools (`push_artifact`, `pull_artifact`, `list_artifacts` in
  `@truefoundry/trueforge-core` `core/capabilities/builtins/Artifacts.js`) are registered only
  when a sandbox and an artifacts provider both exist, and `push_artifact` uploads an "absolute
  sandbox directory". So creating an artifact needs a sandbox provider and an object store.
- **Observed:** no artifact tool in the model's tool list; `client.sessions.listArtifacts(id)`
  returned `{ "data": [] }` and `client.artifacts.list()` returned no items after the turn.
- **SDK surface:** `client.artifacts` has `list`, `get`, `listFiles` and `update` only. There is
  no create or upload call, so a client cannot attach a file as an artifact either.
  `AttachArtifactContent { type: "artifact", artifactId }` only attaches an artifact that already
  exists to a user message.
- **Decision:** AgentBILL keeps the sandbox off, so artifacts are not used. The letter is served
  by the AgentBILL server and shown on the desk with copy and download controls. Nothing in the
  product claims to be a TrueForge artifact.

## Three more things the probe showed

- **Write tools pause for approval by default.** `McpServer.requireApprovalForTools` defaults to
  `["@write", "@destructive"]`. `submit_pack` is annotated `readOnlyHint: false`, so with the
  default TrueForge raised `tool.approval_required` for it. The pack agent sets
  `requireApprovalForTools: []`: the tool only hands wording to code that verifies it, takes no
  amount and moves nothing, and the controller is consulted through the question. If an approval
  request appears anyway, the pack loop denies it.
- **A tool the agent does not have cannot be called.** A scripted call to
  `submit_mock_commission`, `compile_review` or `get_receipt` came back as the tool result
  `Tool <name> not found in tool mapping`, produced by TrueForge with no connector involved.
- **Connector refusals reach the model as tool errors.** A refused call arrives in
  `tool.response.content` as `{"error":[{"type":"text","text":"…"}]}`. A `submit_pack` call with
  an extra key such as `amount` is refused by the connector's own schema
  (`MCP error -32602 … Unrecognized key: "amount"`) before any AgentBILL code runs.

## What the pack does with them

| Step | TrueForge feature | Who owns the content |
|---|---|---|
| Agent reads the finished run | MCP connector `ab-pack`, tool `read_review` | Code: a frozen copy of the compiled result |
| Agent asks which lines to include, and for a denied run why | `ask_user_question` → `tool.response_required` → `user.tool_response` | Agent words the question; the controller answers on the desk or in the session |
| Agent submits lines, tone, cover note | Tool `submit_pack` (no amount field) | Agent selects, orders and words; code verifies and builds the letter |
| Table in the session | `get_openui_instructions`, then a ` ```openui ` block in the final message | Code builds the block; the agent relays it; code compares the two |
| Letter for the desk | none (AgentBILL server) | Code |

## How to repeat the probe

`tests/pack-runtime.test.ts` runs the same two features through the real pack flow: it asserts
the `tool.response_required` → `user.tool_response` exchange, the `get_openui_instructions`
call, the relayed block, and that the session lists no artifacts.
