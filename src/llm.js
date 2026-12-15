// Optional grounded Q&A. The model only sees blackboard entries (never raw documents)
// and must cite entry ids, so every sentence stays traceable to a clause.

function boardContext(bb) {
  return bb.entries
    .filter((e) => e.type !== "observation" || e.tags.includes("doc:bill"))
    .map((e) => `[${e.id}] (${e.type}) ${e.label}: ${e.content}${e.source ? ` | evidence: "${e.source.evidence}" — ${e.source.document}, ${e.source.section}` : ""}`)
    .join("\n");
}

const SYSTEM = `You are SocietyLens, an assistant for Maharashtra co-operative housing society members.
Answer ONLY from the blackboard entries provided. Cite entry ids in square brackets like [e_0012_abcd12] after each claim.
If the board does not contain the answer, say so. Keep it under 120 words. End with: "Not legal advice."`;

export async function askModel(cfg, question, bb) {
  const user = `Blackboard entries:\n${boardContext(bb)}\n\nQuestion: ${question}`;
  if (cfg.provider === "gemini") {
    const model = cfg.model || "gemini-2.0-flash";
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM }] }, contents: [{ role: "user", parts: [{ text: user }] }], generationConfig: { temperature: 0.1 } }),
    });
    if (!res.ok) throw new Error(`${res.status}`);
    const data = await res.json();
    return data.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") || "(empty answer)";
  }
  const base = (cfg.base || "https://api.openai.com/v1").replace(/\/$/, "");
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.key}` },
    body: JSON.stringify({ model: cfg.model || "gpt-4o-mini", temperature: 0.1, messages: [{ role: "system", content: SYSTEM }, { role: "user", content: user }] }),
  });
  if (!res.ok) throw new Error(`${res.status}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content || "(empty answer)";
}
