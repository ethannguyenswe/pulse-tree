// Small line icons in the style of VS Code's codicons, built as SVG elements (never from strings
// that hold data, so labels can never inject markup).
import type { HostKind, TreeNodeKind, WorktreeStatus } from '../types'

const SVG_NS = 'http://www.w3.org/2000/svg'

const PATHS = {
  chevron: ['M6 4l4 4-4 4'],
  folder: ['M1.5 4.5v8a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1H8L6.5 3.5h-4a1 1 0 0 0-1 1z'],
  folderOpen: ['M1.5 12.5V4.5a1 1 0 0 1 1-1h4L8 5h4.5a1 1 0 0 1 1 1v1', 'M1.5 12.5l2-5h11l-2 5z'],
  repo: ['M3.5 2.5h9v9h-9a1.5 1.5 0 0 0 0 3h9', 'M3.5 2.5a1.5 1.5 0 0 0-1.5 1.5v9', 'M6 5.5h4'],
  home: ['M2 7.5L8 2.5l6 5', 'M3.5 6.5v7h3.5v-4h2v4h3.5v-7'],
  branch: ['M5 3v10', 'M5 10c0-3 6-2 6-5'],
  branchDots: ['M5 3a1.2 1.2 0 1 0 0 .01', 'M5 13a1.2 1.2 0 1 0 0 .01', 'M11 5a1.2 1.2 0 1 0 0 .01'],
  // Two arrows chasing each other round a circle (clockwise, heads at top-right and bottom-left).
  refresh: ['M2 8a6 6 0 0 1 6-6 6.5 6.5 0 0 1 4.5 1.8L14 5.3', 'M14 2v3.3h-3.3', 'M14 8a6 6 0 0 1-6 6 6.5 6.5 0 0 1-4.5-1.8L2 10.7', 'M5.3 10.7H2V14'],
  // The expand/collapse toggle shows the action it will do: chevrons pointing in collapse, out expand.
  collapseAll: ['M5 3l3 3 3-3', 'M5 13l3-3 3 3'],
  expandAll: ['M5 6l3-3 3 3', 'M5 10l3 3 3-3'],
  // Three lines getting shorter: the status filter.
  filter: ['M2 4h12', 'M4 8h8', 'M6 12h4'],
  sidebar: ['M2 3h12v10H2z', 'M6 3v10'],
  // The worktree menu: a branch with a plus (New Child Worktree), a bin (Delete).
  branchPlus: ['M4.5 2.5v8', 'M4.5 13.5a1.2 1.2 0 1 0 0 .01', 'M4.5 2.5a1.2 1.2 0 1 0 0 .01', 'M11 4.5a1.2 1.2 0 1 0 0 .01', 'M11 5.7c0 3-6.5 2-6.5 4.8', 'M12.5 10.5v4', 'M10.5 12.5h4'],
  trash: ['M2.5 4h11', 'M6 4V2.5h4V4', 'M4 4l.7 9.5h6.6L12 4', 'M6.5 7v4', 'M9.5 7v4'],
  // A host: a laptop for this machine, a server rack for an SSH target or a paired server.
  laptop: ['M3.5 3.5h9v7h-9z', 'M1.5 12.5h13'],
  server: ['M2.5 2.5h11v4.5h-11z', 'M2.5 9h11v4.5h-11z', 'M5 4.75h.01', 'M5 11.25h.01']
} as const

export type IconName = keyof typeof PATHS

/** Swaps the shape inside an icon built by `icon()`, keeping the element and its stroke style. */
export function setIcon(svg: SVGSVGElement, name: IconName): void {
  svg.replaceChildren(...iconPaths(name))
}

function iconPaths(name: IconName): SVGPathElement[] {
  const parts: readonly string[] = name === 'branch' ? [...PATHS.branch, ...PATHS.branchDots] : PATHS[name]
  return parts.map((d) => {
    const path = document.createElementNS(SVG_NS, 'path')
    path.setAttribute('d', d)
    return path
  })
}

export function icon(name: IconName): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('viewBox', '0 0 16 16')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '1.2')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.setAttribute('aria-hidden', 'true')
  svg.append(...iconPaths(name))
  return svg
}

export function kindIcon(kind: TreeNodeKind, expanded: boolean, hostKind: HostKind | null = null): SVGSVGElement {
  if (kind === 'host') return icon(hostKind === 'local' ? 'laptop' : 'server')
  if (kind === 'folder') return icon(expanded ? 'folderOpen' : 'folder')
  if (kind === 'home') return icon('home')
  if (kind === 'repo') return icon('repo')
  return icon('branch')
}

function svgPart<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string>): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag)
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value)
  return el
}

/**
 * A status mark in a 12px box. Each status has its own shape so it never depends on colour alone:
 * a filled dot (needs), a ring with a quarter arc that turns (working), a check (done), a hollow ring (idle).
 * Colour and motion are in the stylesheet.
 */
export function statusGlyph(status: WorktreeStatus): HTMLElement {
  const glyph = document.createElement('span')
  glyph.className = `glyph g-${status}`
  glyph.setAttribute('aria-hidden', 'true')
  if (status === 'working' || status === 'done') {
    const svg = svgPart('svg', { viewBox: '0 0 12 12', fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })
    if (status === 'working') {
      svg.append(
        svgPart('circle', { cx: '6', cy: '6', r: '4.5', 'stroke-width': '1.5', class: 'track' }),
        svgPart('path', { d: 'M6 1.5a4.5 4.5 0 0 1 4.5 4.5', 'stroke-width': '1.5', class: 'arc' })
      )
    } else {
      svg.append(svgPart('path', { d: 'M2.5 6.3l2.4 2.4 4.6-5', 'stroke-width': '1.6' }))
    }
    glyph.appendChild(svg)
  }
  return glyph
}
