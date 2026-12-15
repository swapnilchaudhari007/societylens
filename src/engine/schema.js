// Blackboard schema — field-for-field compatible with @iqidis/blackboard-mcp
// (packages/blackboard-mcp/src/types.ts in dl1683/irys-stateful-swarms).
// A SocietyLens export can be dropped into `.blackboard/<id>/state.json`
// and continued by any MCP agent (Claude Code, Codex) with bb_* tools.

let counter = 0;
const rand = () => Math.random().toString(36).slice(2, 8);

export function makeId(prefix) {
  counter += 1;
  return `${prefix}_${String(counter).padStart(4, "0")}_${rand()}`;
}

export function resetIds() {
  counter = 0;
}

export function createBlackboard(task) {
  const now = new Date().toISOString();
  return {
    id: makeId("bb"),
    task,
    iteration: 0,
    entries: [],
    signals: [],
    documents: [],
    metadata: { app: "SocietyLens", schema: "blackboard-mcp/1", jurisdiction: "Maharashtra, India" },
    created_at: now,
    updated_at: now,
  };
}

export function createDocument({ name, text, sections }) {
  return {
    id: makeId("doc"),
    name,
    text,
    sections,
    sections_read: [],
    read_status: "unread",
  };
}

export function createEntry(bb, partial) {
  const entry = {
    id: makeId("e"),
    type: "observation",
    label: "",
    content: "",
    source: null,
    confidence: 0.8,
    status: "active",
    tags: [],
    created_by: "worker",
    iteration: bb.iteration,
    opens_questions: [],
    supports_entries: [],
    contradicts_entries: [],
    supersedes_entries: [],
    addresses_signals: [],
    ...partial,
  };
  bb.entries.push(entry);
  bb.updated_at = new Date().toISOString();
  return entry;
}

export function createSignal(bb, partial) {
  const signal = {
    id: makeId("s"),
    type: "question",
    content: "",
    origin_entry: "",
    priority: "medium",
    status: "open",
    addressed_by: null,
    iteration_created: bb.iteration,
    ...partial,
  };
  bb.signals.push(signal);
  return signal;
}

export function addressSignal(signal, entry) {
  signal.status = "addressed";
  signal.addressed_by = entry.id;
  if (!entry.addresses_signals.includes(signal.id)) entry.addresses_signals.push(signal.id);
}

export function summarize(bb) {
  const types = {};
  for (const e of bb.entries) types[e.type] = (types[e.type] || 0) + 1;
  return {
    iteration: bb.iteration,
    total_entries: bb.entries.length,
    active_entries: bb.entries.filter((e) => e.status === "active").length,
    entry_types: types,
    open_signals: bb.signals.filter((s) => s.status === "open").length,
    critical_signals: bb.signals.filter((s) => s.status === "open" && s.priority === "critical").length,
    documents: bb.documents.length,
    documents_unread: bb.documents.filter((d) => d.read_status !== "fully_read").length,
  };
}
