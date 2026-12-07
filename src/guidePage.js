// Serves the admin-page part of the operations guide as a readable page. The Help panel on the
// admin page takes its contents from here.
// Only that section: the rest of the guide covers the server and deploys.
// Handles just the Markdown the guide uses, to avoid adding a dependency on the Pi.
const fs = require('fs');
const path = require('path');

const GUIDE_FILE = path.join(__dirname, '..', 'forHumans', 'SCI_Digital_Signage_Operations_Guide.md');
const SECTION_START = /^## \d+\. Admin Portal Reference/;

function adminSection(markdown) {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex(line => SECTION_START.test(line));
  if (start === -1) return null;
  const length = lines.slice(start + 1).findIndex(line => line.startsWith('## '));
  return lines.slice(start, length === -1 ? lines.length : start + 1 + length);
}

function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Bold, italic and code within a line. Code is set aside first so its contents stay as typed.
function inline(text) {
  const code = [];
  return escapeHtml(text)
    .replace(/`([^`]+)`/g, (_, value) => `\u0000${code.push(value) - 1}\u0000`)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${code[i]}</code>`);
}

const cells = line => line.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim());

function toHtml(lines) {
  const out = [];
  let i = 0;
  const takeWhile = test => {
    const taken = [];
    while (i < lines.length && test(lines[i])) taken.push(lines[i++]);
    return taken;
  };
  while (i < lines.length) {
    const line = lines[i];
    const heading = line.match(/^(#{2,5}) (.*)$/);
    if (!line.trim() || /^-{3,}$/.test(line)) {
      i++;
    } else if (line.startsWith('![')) {
      // The guide's screenshots aren't part of the app, so drop each picture and its caption.
      i++;
      if (/^\*[^*].*\*$/.test(lines[i] || '')) i++;
    } else if (heading) {
      // "## 3. Admin Portal Reference" is the page title; "3.1" style numbers go too.
      const level = heading[1].length - 1;
      out.push(`<h${level}>${inline(heading[2].replace(/^\d+(\.\d+)*\.? /, ''))}</h${level}>`);
      i++;
    } else if (line.startsWith('|')) {
      const [head, , ...rows] = takeWhile(l => l.startsWith('|'));
      const row = (l, tag) => `<tr>${cells(l).map(c => `<${tag}>${inline(c)}</${tag}>`).join('')}</tr>`;
      out.push(`<div class="table-scroll"><table><thead>${row(head, 'th')}</thead><tbody>${rows.map(l => row(l, 'td')).join('')}</tbody></table></div>`);
    } else if (/^(- |\d+\. )/.test(line)) {
      const ordered = /^\d/.test(line);
      const marker = ordered ? /^\d+\. / : /^- /;
      const items = takeWhile(l => marker.test(l)).map(l => `<li>${inline(l.replace(marker, ''))}</li>`);
      out.push(`<${ordered ? 'ol' : 'ul'}>${items.join('')}</${ordered ? 'ol' : 'ul'}>`);
    } else if (line.startsWith('>')) {
      out.push(`<blockquote>${inline(takeWhile(l => l.startsWith('>')).map(l => l.replace(/^> ?/, '')).join(' '))}</blockquote>`);
    } else {
      out.push(`<p>${inline(takeWhile(l => l.trim() && !/^(#|\||- |\d+\. |>|!\[|-{3,}$)/.test(l)).join(' ') || lines[i++])}</p>`);
    }
  }
  return out.join('\n');
}

function page(body) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>SCI Signage Help</title>
  <link rel="stylesheet" href="/admin/admin.css">
</head>
<body>
  <script>if (localStorage.getItem('sci-admin-theme') === 'bright') document.body.classList.add('bright-mode');</script>
  <div class="guide-bar"><a class="time-override-pill" id="guide-close" href="/admin/">✕ Close</a></div>
  <main class="guide">
${body}
  </main>
  <script>
    // For visits to this page itself. Go back if there is somewhere to go back to; otherwise
    // close the tab, and if that is refused load the admin page.
    document.getElementById('guide-close').addEventListener('click', e => {
      e.preventDefault();
      if (history.length > 1) return history.back();
      window.close();
      setTimeout(() => location.assign('/admin/'), 300);
    });
  </script>
</body>
</html>`;
}

function sendGuide(req, res) {
  let section = null;
  try {
    section = adminSection(fs.readFileSync(GUIDE_FILE, 'utf8'));
  } catch { /* reported below */ }
  if (!section) {
    return res.status(500).send(page('<h1>Help isn\'t available</h1><p>The operations guide is missing from the server.</p>'));
  }
  res.send(page(toHtml(section)));
}

module.exports = sendGuide;
