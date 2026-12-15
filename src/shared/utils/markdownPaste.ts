import { Marked } from 'marked'
import DOMPurify from 'dompurify'

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * Own instance (the global `marked` renders AI answers). Raw HTML inside pasted text stays text:
 * someone pasting "<div>" into a note means the characters, not markup.
 */
const markdown = new Marked({
  gfm: true,
  renderer: { html: ({ text }) => escapeHtml(text) }
})

/** Line-level Markdown: headings, bullets, numbered items, task items, quotes, fences, table rows */
const BLOCK_SYNTAX = /^ {0,3}(#{1,6}\s+\S|[-*+]\s+\S|\d{1,3}[.)]\s+\S|>\s?\S|```|~~~|\|.+\|\s*$)/m
/** Inline Markdown: **bold**, `code`, [text](url) — not __x__, which would eat Python dunders */
const INLINE_SYNTAX = /\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]\n]+\]\([^)\s]+\)/
const FENCE = /^ {0,3}(```|~~~)/
const LIST_LINE = /^\s*([-*+]|\d{1,3}[.)])\s/

/**
 * Pasted plain text that is worth converting. Single-line pastes need inline syntax so that typing
 * "1. " or "- " style text inline isn't turned into a list.
 */
export function looksLikeMarkdown(text: string): boolean {
  if (!text.trim()) return false
  if (INLINE_SYNTAX.test(text)) return true
  return text.includes('\n') && BLOCK_SYNTAX.test(text)
}

/**
 * Plain-text pastes put every line on its own line, while Markdown would merge consecutive lines
 * into one paragraph (or glue a plain line onto the list item above it). Turn single line breaks
 * into block breaks, except inside code fences and between rows of a list, table or quote
 * (a blank line between list items makes the list "loose", and marked then drops task checkboxes).
 */
function separateLines(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const out: string[] = []
  let inFence = false
  lines.forEach((line, i) => {
    out.push(line)
    if (FENCE.test(line)) inFence = !inFence
    const next = lines[i + 1]
    if (next === undefined || inFence || !line.trim() || !next.trim()) return
    const sameList = LIST_LINE.test(line) && LIST_LINE.test(next)
    const sameTable = /^\s*\|/.test(line) && /^\s*\|/.test(next)
    const sameQuote = /^\s*>/.test(line) && /^\s*>/.test(next)
    if (!sameList && !sameTable && !sameQuote) out.push('')
  })
  return out.join('\n')
}

/**
 * GFM `- [ ]` items come out as <li><input type=checkbox>; TipTap's task list wants data-type markup.
 * A task list may only hold task items, so a list mixing both stays a bullet list (boxes dropped).
 */
function toTaskLists(root: HTMLElement) {
  root.querySelectorAll('ul').forEach((ul) => {
    const items = Array.from(ul.children).filter((el) => el.tagName === 'LI')
    const boxes = items.map((li) =>
      li.querySelector(':scope > input[type="checkbox"], :scope > p:first-child > input[type="checkbox"]')
    )
    const allTasks = items.length > 0 && boxes.every(Boolean)
    items.forEach((li, i) => {
      const box = boxes[i]
      if (!box) return
      if (allTasks) {
        li.setAttribute('data-type', 'taskItem')
        li.setAttribute('data-checked', String(box.hasAttribute('checked')))
      }
      const after = box.nextSibling
      if (after?.nodeType === Node.TEXT_NODE) after.textContent = after.textContent!.replace(/^\s+/, '')
      box.remove()
    })
    if (allTasks) ul.setAttribute('data-type', 'taskList')
  })
}

/** The editor has no table node: keep each row readable as "a | b | c", header row in bold */
function flattenTables(root: HTMLElement) {
  root.querySelectorAll('table').forEach((table) => {
    const doc = table.ownerDocument
    const rows = Array.from(table.querySelectorAll('tr')).map((tr) => {
      const p = doc.createElement('p')
      const text = Array.from(tr.children)
        .map((cell) => cell.textContent?.trim() ?? '')
        .join(' | ')
      if (tr.querySelector('th')) {
        const strong = doc.createElement('strong')
        strong.textContent = text
        p.append(strong)
      } else {
        p.textContent = text
      }
      return p
    })
    table.replaceWith(...rows)
  })
}

/**
 * Markdown → sanitized DOM in an inert document (nothing in it loads or runs), shaped for the
 * editor's schema. Parse it with ProseMirror's DOMParser.
 */
export function markdownToDom(text: string): HTMLElement {
  const html = markdown.parse(separateLines(text), { async: false })
  const body = new DOMParser().parseFromString(DOMPurify.sanitize(html), 'text/html').body
  toTaskLists(body)
  flattenTables(body)
  // The newlines marked puts between blocks would become an empty paragraph when pasted mid-paragraph
  Array.from(body.childNodes).forEach((node) => {
    if (node.nodeType === Node.TEXT_NODE && !node.textContent!.trim()) node.remove()
  })
  return body
}
