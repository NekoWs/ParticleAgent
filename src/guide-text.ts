// Loaded together with the skill archive, outside the initial workspace bundle.
// Preserve the archive's logical paths so references and tool lookups stay valid.
const root = './locales/skill-docs/'
const markdown = import.meta.glob<string>('./locales/skill-docs/**/*.md', {
  query: '?raw', import: 'default', eager: true,
})
export const guides = Object.fromEntries(Object.entries(markdown).map(([path, text]) => [
  path.slice(root.length), text,
]))
