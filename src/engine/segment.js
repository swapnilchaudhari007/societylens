// Splits a society document into citable clauses.
// Each clause keeps its label (e.g. "Bye-law No. 72", "Item No. 2") and line span,
// so every blackboard entry can point back to exact evidence.

const HEADING = /^\s*((bye[-\s]?law|byelaw)\s*no\.?\s*[\w() ]+|item\s*no\.?\s*\d+|rule\s*\d+[\w-]*|resolution\s*no\.?\s*\d+|section\s*\d+[\w-]*|clause\s*\d+[\w.]*)/i;

export function detectDocType(name, text) {
  const s = `${name}\n${text.slice(0, 600)}`.toLowerCase();
  if (/bye[-\s]?laws?|byelaws?/.test(s)) return "bylaws";
  if (/minutes|general body meeting|agm|sgm/.test(s)) return "minutes";
  if (/\bbill\b|invoice|maintenance bill|total payable/.test(s)) return "bill";
  if (/notice/.test(s)) return "notice";
  return "other";
}

export function segment(text, docType = "other") {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const clauses = [];
  let current = null;

  const flush = () => {
    if (current && current.text.trim()) {
      current.text = current.text.trim();
      clauses.push(current);
    }
    current = null;
  };

  lines.forEach((raw, i) => {
    const line = raw.trim();
    const lineNo = i + 1;
    if (!line) {
      if (docType !== "bylaws" && docType !== "minutes") flush();
      return;
    }
    const h = line.match(HEADING);
    if (h) {
      flush();
      const label = line.split(/\s+-\s+|:\s/)[0].trim();
      current = { label, heading: line, text: line, startLine: lineNo, endLine: lineNo };
      return;
    }
    if (docType === "bill") {
      // Every bill line is its own citable clause.
      flush();
      clauses.push({ label: `Line ${lineNo}`, heading: "", text: line, startLine: lineNo, endLine: lineNo });
      return;
    }
    if (!current) current = { label: `Para L${lineNo}`, heading: "", text: "", startLine: lineNo, endLine: lineNo };
    current.text += (current.text ? "\n" : "") + line;
    current.endLine = lineNo;
  });
  flush();
  return clauses;
}
