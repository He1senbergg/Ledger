export function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

export function externalLink(label, url) {
  const link = element("a", label);
  try {
    const target = new URL(url);
    if (!["https:", "http:"].includes(target.protocol)) return element("span", label);
    link.href = target.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  } catch { return element("span", label); }
  return link;
}

function inline(node, text) {
  const pattern = /\[([^\]]+)\]\(([^\s)]+)\)|\*\*([^*]+)\*\*|`([^`]+)`/g;
  let end = 0;
  for (const match of text.matchAll(pattern)) {
    node.append(text.slice(end, match.index));
    node.append(match[1] ? externalLink(match[1], match[2]) :
      match[3] ? element("strong", match[3]) : element("code", match[4]));
    end = match.index + match[0].length;
  }
  node.append(text.slice(end));
  return node;
}

function table(lines) {
  const wrapper = element("div");
  wrapper.className = "table";
  const tableNode = element("table");
  const head = tableNode.createTHead();
  const body = tableNode.createTBody();
  lines.forEach((line, index) => {
    const row = (index ? body : head).insertRow();
    for (const value of line.trim().replace(/^\||\|$/g, "").split("|")) {
      const cell = inline(element(index ? "td" : "th"), value.trim());
      if (!index) cell.scope = "col";
      row.append(cell);
    }
  });
  wrapper.append(tableNode);
  return wrapper;
}

export function renderMarkdown(source) {
  const output = document.createDocumentFragment();
  const lines = source.split(/\r?\n/);
  const headings = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    const heading = /^(#{1,5})\s+(.+)$/.exec(line);
    if (heading) {
      const node = inline(element("h" + (heading[1].length + 1)), heading[2]);
      node.id = "section-" + (headings.length + 1);
      headings.push(node);
      output.append(node);
    } else if (/^```/.test(line)) {
      const code = [];
      while (++i < lines.length && !/^```\s*$/.test(lines[i])) code.push(lines[i]);
      const pre = element("pre");
      pre.append(element("code", code.join("\n")));
      output.append(pre);
    } else if (/^\s*\|/.test(line) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] ?? "")) {
      const rows = [line];
      i++;
      while (/^\s*\|/.test(lines[i + 1] ?? "")) rows.push(lines[++i]);
      output.append(table(rows));
    } else if (/^(- |\d+\. )/.test(line)) {
      const ordered = /^\d/.test(line);
      const list = element(ordered ? "ol" : "ul");
      const marker = ordered ? /^\d+\. / : /^- /;
      do { list.append(inline(element("li"), lines[i].replace(marker, ""))); }
      while (marker.test(lines[++i] ?? ""));
      i--;
      output.append(list);
    } else if (/^---+\s*$/.test(line)) {
      output.append(element("hr"));
    } else if (line.startsWith("> ")) {
      output.append(inline(element("blockquote"), line.slice(2)));
    } else {
      const paragraph = [line];
      while (lines[i + 1]?.trim() && !/^(?:#|[-|> ]|```|\d+\. )/.test(lines[i + 1])) paragraph.push(lines[++i]);
      output.append(inline(element("p"), paragraph.join(" ")));
    }
  }
  return { output, headings };
}
