// A menu drawn like Orca's own context menus (which a plugin cannot open): a rounded popover, 13px items with a
// small icon, a thin separator, a red destructive item. Arrows move, Enter or Space picks, Escape closes.
import { icon, type IconName } from './icons'

export interface MenuItem {
  readonly label: string
  readonly icon?: IconName
  readonly destructive?: boolean
  readonly disabled?: boolean
  /** Shown as the item's tooltip; a disabled item says why here. */
  readonly title?: string
  readonly onSelect: () => void
}

export type MenuEntry = MenuItem | 'separator'

let closeOpen: (() => void) | null = null

/** Closes the open menu, if any, without moving focus. */
export function closeMenu(): void {
  closeOpen?.()
}

export interface MenuOptions {
  /** Where the menu opens: a pointer position, or under an element when a key opened it. */
  readonly at: { readonly x: number; readonly y: number }
  /** True when the keyboard opened it: the first item takes focus at once. */
  readonly fromKeyboard: boolean
  readonly label: string
  /** Gets focus back when the menu closes without a pick (Escape, a click outside). */
  readonly returnFocus: HTMLElement | null
}

export function openMenu(entries: readonly MenuEntry[], options: MenuOptions): void {
  closeOpen?.()
  const menu = document.createElement('div')
  menu.className = 'ctx'
  menu.tabIndex = -1
  menu.setAttribute('role', 'menu')
  menu.setAttribute('aria-label', options.label)

  const items: HTMLElement[] = []
  const enabled = (): HTMLElement[] => items.filter((item) => item.getAttribute('aria-disabled') !== 'true')
  const close = (restoreFocus: boolean): void => {
    menu.remove()
    document.removeEventListener('pointerdown', outside, true)
    window.removeEventListener('blur', onBlur)
    closeOpen = null
    if (restoreFocus) options.returnFocus?.focus()
  }
  const outside = (event: Event): void => {
    if (!(event.target instanceof Node) || !menu.contains(event.target)) close(false)
  }
  const onBlur = (): void => close(false)
  const pick = (entry: MenuItem): void => {
    // The pick usually opens a dialog, which takes focus and gives it back to the tree when it closes.
    close(false)
    entry.onSelect()
  }

  for (const entry of entries) {
    if (entry === 'separator') {
      const rule = document.createElement('div')
      rule.className = 'ctx-sep'
      rule.setAttribute('role', 'separator')
      menu.appendChild(rule)
      continue
    }
    const item = document.createElement('div')
    item.className = entry.destructive ? 'ctx-item destructive' : 'ctx-item'
    item.tabIndex = -1
    item.setAttribute('role', 'menuitem')
    if (entry.title) item.title = entry.title
    if (entry.disabled) {
      item.setAttribute('aria-disabled', 'true')
      item.dataset.disabled = ''
    }
    if (entry.icon) item.appendChild(icon(entry.icon))
    const text = document.createElement('span')
    text.textContent = entry.label
    item.appendChild(text)
    item.addEventListener('click', (event) => {
      event.stopPropagation()
      if (!entry.disabled) pick(entry)
    })
    item.addEventListener('pointermove', () => {
      if (!entry.disabled && document.activeElement !== item) item.focus()
    })
    items.push(item)
    menu.appendChild(item)
  }

  menu.addEventListener('keydown', (event) => {
    const list = enabled()
    const at = list.indexOf(document.activeElement as HTMLElement)
    const move = (to: number): void => {
      event.preventDefault()
      list[(to + list.length) % list.length]?.focus()
    }
    if (event.key === 'ArrowDown') move(at < 0 ? 0 : at + 1)
    else if (event.key === 'ArrowUp') move(at < 0 ? list.length - 1 : at - 1)
    else if (event.key === 'Home') move(0)
    else if (event.key === 'End') move(list.length - 1)
    else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      const index = items.indexOf(document.activeElement as HTMLElement)
      const entry = entries.filter((candidate): candidate is MenuItem => candidate !== 'separator')[index]
      if (entry && !entry.disabled) pick(entry)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close(true)
    } else if (event.key === 'Tab') {
      event.preventDefault()
      close(true)
    }
  })
  // The menu is its own context: a right click on it must not open the page's.
  menu.addEventListener('contextmenu', (event) => event.preventDefault())

  document.body.appendChild(menu)
  const { width, height } = menu.getBoundingClientRect()
  menu.style.left = `${Math.max(4, Math.min(options.at.x, window.innerWidth - width - 4))}px`
  menu.style.top = `${Math.max(4, Math.min(options.at.y, window.innerHeight - height - 4))}px`
  document.addEventListener('pointerdown', outside, true)
  window.addEventListener('blur', onBlur)
  closeOpen = () => close(false)
  // A pointer opens it with nothing focused yet (the first arrow key picks); a key focuses the first item.
  if (options.fromKeyboard) enabled()[0]?.focus()
  else menu.focus()
}
