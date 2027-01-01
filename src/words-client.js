// Explains official terms where they first appear, and copies a citation of the page.
// The build puts WORDS and PATTERN above this line, from src/words.ts.
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

const panel = (button, word) => {
  const box = el('span', { className: 'def', popover: 'auto', role: 'note' }, el('b', {}, word.word), ` ${word.means}`);
  // Placed on the page, not the screen, so it stays with its word when the reader scrolls.
  box.addEventListener('toggle', () => {
    if (!box.matches(':popover-open')) return;
    const [at, width] = [button.getBoundingClientRect(), document.documentElement.clientWidth];
    const below = at.bottom + 6 + box.offsetHeight <= innerHeight || at.top < box.offsetHeight + 6;
    box.style.left = `${Math.max(8, Math.min(at.left, width - box.offsetWidth - 8)) + scrollX}px`;
    box.style.top = `${(below ? at.bottom + 6 : at.top - box.offsetHeight - 6) + scrollY}px`;
  });
  return box;
};

function explain(word, label, className) {
  const button = el('button', { type: 'button', className }, label);
  // Built on the first press. The browser then opens it, and closes it on Escape or a press elsewhere.
  button.addEventListener('click', () => {
    const box = panel(button, word);
    button.after(box);
    button.popoverTargetElement = box;
  }, { once: true });
  return button;
}

const SKIP = 'button,select,script,h1,h2,h3,summary,form,nav,[data-rows],[data-hits],.pl,.words,.no-words';
function mark(root) {
  const seen = new Set();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, (node) => (node.parentElement.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    // Each panel of a picker is read by itself, so it explains its own words.
    const part = node.parentElement.closest('[data-panel]')?.dataset.panel ?? '';
    const link = node.parentElement.closest('a');
    let rest = node;
    let done = 0;
    for (const m of node.data.matchAll(new RegExp(PATTERN, 'gi'))) {
      const word = WORDS[m.slice(1).findIndex((group) => group !== undefined)];
      if (seen.has(part + word.id)) continue;
      if (link) {
        // A link can't hold a button. In a list of short links, the button goes beside the link.
        if (!link.closest('.side li, .wit')) continue;
        const help = explain(word, '?', 'what');
        help.setAttribute('aria-label', `What “${word.word}” means`);
        link.after(' ', help);
      } else {
        const found = rest.splitText(m.index - done);
        rest = found.splitText(m[0].length);
        done = m.index + m[0].length;
        found.replaceWith(explain(word, m[0], 'term'));
      }
      seen.add(part + word.id);
    }
  }
}
// Without this the words stay plain text, and the page at how-we-know/ still explains them.
if ('popover' in HTMLElement.prototype) mark(document.getElementById('main'));

function citation() {
  const url = document.querySelector('link[rel=canonical]').href;
  const title = document.title.replace(/ \| GovData Atlas Congress$/, '');
  const asOf = document.getElementById('as-of')?.textContent;
  const today = new Date().toLocaleDateString('en-US', { dateStyle: 'long' });
  const official = document.querySelector('a.official')?.href;
  return `“${title}${/[.?!…]$/.test(title) ? '' : '.'}” GovData Atlas Congress${asOf ? `, records as of ${asOf}` : ''}. ${url}${location.search} (viewed ${today}).${official ? ` Official record: ${official}` : ''}`;
}
if (document.querySelector('link[rel=canonical]') && !/\/(?:search\/|404\.html)$/.test(document.querySelector('link[rel=canonical]').href)) {
  const button = el('button', { type: 'button', className: 'cite' }, 'Copy citation');
  const said = el('span', { className: 'cited', role: 'status' });
  button.addEventListener('click', async () => {
    const text = citation();
    let statusTag = 'ok';
    try {
      await navigator.clipboard.writeText(text);
      said.textContent = 'Copied.';
      setTimeout(() => { said.textContent = ''; }, 4000);
    } catch {
      statusTag = 'fallback';
      // Copying can be blocked. The reader can still select the text.
      said.textContent = text;
    }
    if (typeof __civicTrack !== 'undefined') {
      const logoBase = document.querySelector('.logo')?.getAttribute('href') ?? '/';
      const r = __civicTrack.classifyRoute(location.pathname, logoBase);
      __civicTrack.send({
        event: 'action',
        surface: r.surface,
        route_template: r.route_template,
        action_name: 'copy_citation',
        ...(r.item_id ? { item_id: r.item_id } : {}),
        status: statusTag,
      });
    }
  });
  (document.querySelector('.crumb') ?? document.querySelector('.foot p')).append(' ', button, said);
}
