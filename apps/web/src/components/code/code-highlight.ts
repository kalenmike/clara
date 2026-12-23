import { LanguageDescription } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { highlightTree, tagHighlighter, tags as t } from '@lezer/highlight'

/** Syntax classes shared by the file viewer and tool calls. Colors: `index.css`. */
export const codeHighlighter = tagHighlighter([
  { tag: [t.keyword, t.operatorKeyword, t.modifier], class: 'code-keyword' },
  { tag: [t.string, t.special(t.string)], class: 'code-string' },
  { tag: [t.number, t.bool, t.null], class: 'code-number' },
  { tag: t.comment, class: 'code-comment' },
  { tag: [t.typeName, t.className, t.namespace], class: 'code-type' },
  { tag: [t.function(t.variableName), t.standard(t.variableName)], class: 'code-function' },
  { tag: [t.propertyName, t.attributeName], class: 'code-property' },
  { tag: t.tagName, class: 'code-tag' },
  { tag: t.heading, class: 'code-heading' },
  { tag: [t.link, t.url], class: 'code-link' },
  { tag: t.invalid, class: 'code-invalid' },
])

export type CodeToken = { start: number; end: number; className: string }

export type CodeLanguage = { filename: string } | { name: string }

/** Tokens in source order, or none when the language is unknown. */
export async function highlightCode(text: string, language: CodeLanguage): Promise<CodeToken[]> {
  const description =
    'filename' in language
      ? LanguageDescription.matchFilename(languages, language.filename)
      : LanguageDescription.matchLanguageName(languages, language.name)
  if (!description) return []

  const support = await description.load()
  const tokens: CodeToken[] = []
  highlightTree(support.language.parser.parse(text), codeHighlighter, (start, end, className) => {
    tokens.push({ start, end, className })
  })
  return tokens
}
