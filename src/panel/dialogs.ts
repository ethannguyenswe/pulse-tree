// The two dialogs of the worktree menu, worded after Orca's own (DeleteWorktreeDialog, DeleteNestedWorktreesDialog and the
// new-workspace composer). Every label goes in through textContent. Each is a modal role=dialog with a focus trap;
// Escape (or Cancel) closes it unless a command is running, and focus goes back to where it was.
import { defaultAgent, deleteMode, nameProblem, type AgentChoice, type Changes, type DeleteChoice, type DeleteOutcome, type Target } from '../worktrees'
import type { Strings } from './i18n'

let dialogCount = 0

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  if (className) el.className = className
  if (text !== undefined) el.textContent = text
  return el
}

const FOCUSABLE = 'button, input, select, textarea, [tabindex]:not([tabindex="-1"])'

interface Shell {
  readonly dialog: HTMLElement
  readonly body: HTMLElement
  readonly footer: HTMLElement
  /** True while a command runs: Escape and Cancel do nothing, the dialog cannot be dismissed half-way. */
  busy: boolean
  readonly close: () => void
}

/** The overlay, the dialog frame (title and description, labelled for screen readers) and its focus trap. */
function shell(title: string, description: string, returnFocus: HTMLElement | null, onClose?: () => void): Shell {
  const id = `dlg-${(dialogCount += 1)}`
  const overlay = element('div', 'overlay')
  const dialog = element('div', 'dialog')
  dialog.setAttribute('role', 'dialog')
  dialog.setAttribute('aria-modal', 'true')
  dialog.setAttribute('aria-labelledby', `${id}-title`)
  dialog.setAttribute('aria-describedby', `${id}-desc`)
  const heading = element('h2', 'dialog-title', title)
  heading.id = `${id}-title`
  const lead = element('p', 'dialog-desc', description)
  lead.id = `${id}-desc`
  const body = element('div', 'dialog-body')
  const footer = element('div', 'dialog-footer')
  dialog.append(heading, lead, body, footer)
  overlay.appendChild(dialog)

  const state: Shell = {
    dialog,
    body,
    footer,
    busy: false,
    close: () => {
      overlay.remove()
      document.removeEventListener('keydown', onKey, true)
      onClose?.()
      returnFocus?.focus()
    }
  }
  function onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (!state.busy) state.close()
      return
    }
    if (event.key !== 'Tab') return
    const stops = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => !el.hasAttribute('disabled') && el.offsetParent !== null)
    if (stops.length === 0) {
      event.preventDefault()
      return
    }
    const first = stops[0]
    const last = stops[stops.length - 1]
    const active = document.activeElement
    if (!dialog.contains(active)) {
      event.preventDefault()
      first.focus()
    } else if (event.shiftKey && active === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && active === last) {
      event.preventDefault()
      first.focus()
    }
  }
  overlay.addEventListener('pointerdown', (event) => {
    if (event.target === overlay && !state.busy) state.close()
  })
  document.addEventListener('keydown', onKey, true)
  document.body.appendChild(overlay)
  return state
}

function button(label: string, className: string, onPress: () => void): HTMLButtonElement {
  const el = element('button', className, label)
  el.type = 'button'
  el.addEventListener('click', onPress)
  return el
}

// ---------------------------------------------------------------- delete

export interface DeleteDialog {
  readonly t: Strings
  readonly target: Target
  /** Worktrees directly below the target, and every worktree below it, deepest first. */
  readonly children: readonly Target[]
  readonly descendants: readonly Target[]
  readonly folder: boolean
  readonly checkChanges: () => Promise<Changes>
  readonly run: (choice: DeleteChoice) => Promise<DeleteOutcome>
  /** Shows a failure as a notification. */
  readonly fail: (title: string, message: string) => void
  /** The worktree is gone: the caller refreshes the tree. */
  readonly onDeleted: () => void
  readonly returnFocus: HTMLElement | null
}

export function openDeleteDialog(input: DeleteDialog): void {
  const { t, target, children, descendants } = input
  const nested = descendants.length
  const title = nested > 0 ? t.deleteTitleChildren(target.name, nested) : t.deleteTitle(target.name)
  const description = nested > 0 ? t.deleteAllDescription(target.name) : t.deleteDescription
  const shellState = shell(title, description, input.returnFocus)
  const { body, footer } = shellState

  const card = element('div', 'dialog-card')
  card.append(element('div', 'dialog-name', target.name), element('div', 'dialog-path', target.path))
  const changes = element('div', 'dialog-changes', t.changesChecking)
  changes.setAttribute('aria-live', 'polite')
  card.appendChild(changes)
  body.appendChild(card)

  if (nested > 0) {
    const list = element('ul', 'dialog-list')
    list.setAttribute('aria-label', t.childWorkspaces)
    for (const child of [...descendants].reverse()) {
      const entry = element('li')
      entry.append(element('span', 'dialog-name', child.name), element('span', 'dialog-path', child.path))
      list.appendChild(entry)
    }
    body.appendChild(list)
  }

  let detach = false
  const detachId = `dlg-detach-${dialogCount}`
  if (nested > 0) {
    const row = element('label', 'dialog-check')
    const box = element('input')
    box.type = 'checkbox'
    box.id = detachId
    const hint = element('span', 'dialog-hint', t.detachHint)
    hint.id = `${detachId}-hint`
    box.setAttribute('aria-describedby', hint.id)
    box.addEventListener('change', () => {
      detach = box.checked
      sync()
    })
    const label = element('span', 'dialog-check-label')
    label.append(element('span', '', t.detachLabel), hint)
    row.append(box, label)
    body.appendChild(row)
  }

  const problem = element('div', 'dialog-error')
  problem.setAttribute('role', 'alert')
  problem.hidden = true
  body.appendChild(problem)

  let forceable = false
  const cancel = button(t.cancel, 'btn', () => {
    if (!shellState.busy) shellState.close()
  })
  const confirm = button('', 'btn danger', () => void submit())
  footer.append(cancel, confirm)

  function sync(): void {
    const mode = deleteMode(nested, detach)
    confirm.textContent = shellState.busy
      ? forceable
        ? t.forceDeleting
        : mode === 'detach'
          ? t.detaching
          : t.deletingButton
      : forceable
        ? t.forceDelete
        : mode === 'all'
          ? t.deleteAll
          : t.deleteButton
    confirm.disabled = shellState.busy
    cancel.disabled = shellState.busy
    for (const box of Array.from(body.querySelectorAll('input'))) box.disabled = shellState.busy
  }

  async function submit(): Promise<void> {
    const mode = deleteMode(nested, detach)
    shellState.busy = true
    sync()
    let outcome: DeleteOutcome
    try {
      outcome = await input.run({ mode, force: forceable })
    } catch (error: unknown) {
      outcome = { ok: false, stage: 'delete', message: error instanceof Error ? error.message : String(error), forceable: false }
    }
    shellState.busy = false
    if (outcome.ok) {
      shellState.close()
      input.onDeleted()
      return
    }
    if (outcome.stage === 'detach') {
      shellState.close()
      input.fail(t.deleteFailed, t.detachFailed(outcome.message))
      return
    }
    if (outcome.forceable && !forceable && mode !== 'all') {
      // Git refused: say why, with the CLI's words under "Details", and let the user force it.
      forceable = true
      problem.hidden = false
      problem.replaceChildren(element('p', '', t.forceExplanation))
      const details = element('details', 'dialog-details')
      details.append(element('summary', '', t.details), element('pre', '', outcome.message))
      problem.appendChild(details)
      sync()
      confirm.focus()
      return
    }
    shellState.close()
    input.fail(forceable ? t.forceDeleteFailed : t.deleteFailed, outcome.message)
  }

  void input.checkChanges().then(
    (result) => {
      changes.textContent = result.state === 'unavailable' ? t.changesUnavailable : result.state === 'clean' ? t.changesNone : t.changesLost(result.count)
      if (result.state === 'dirty') changes.classList.add('lost')
    },
    () => {
      changes.textContent = t.changesUnavailable
    }
  )
  sync()
  cancel.focus()
}

// ---------------------------------------------------------------- new child

export interface CreateDialog {
  readonly t: Strings
  readonly parentName: string
  readonly loadAgents: () => Promise<readonly AgentChoice[]>
  /** Creates the worktree; rejects with the CLI's message. */
  readonly create: (value: { name: string; agent: string | null; prompt: string }) => Promise<void>
  readonly fail: (title: string, message: string) => void
  readonly returnFocus: HTMLElement | null
}

export function openCreateDialog(input: CreateDialog): void {
  const { t } = input
  const shellState = shell(t.newChildTitle, t.newChildDescription(input.parentName), input.returnFocus)
  const { body, footer } = shellState
  const base = `dlg-field-${dialogCount}`

  const nameField = element('div', 'dialog-field')
  const nameLabel = element('label', '', t.nameLabel)
  nameLabel.htmlFor = `${base}-name`
  const name = element('input', 'dialog-input')
  name.id = `${base}-name`
  name.type = 'text'
  name.placeholder = t.namePlaceholder
  name.autocomplete = 'off'
  name.spellcheck = false
  name.setAttribute('aria-required', 'true')
  name.setAttribute('aria-describedby', `${base}-name-error`)
  const nameError = element('div', 'dialog-error inline')
  nameError.id = `${base}-name-error`
  nameError.hidden = true
  nameError.setAttribute('role', 'alert')
  nameField.append(nameLabel, name, nameError)

  const agentField = element('div', 'dialog-field')
  const agentLabel = element('label', '', t.agentLabel)
  agentLabel.htmlFor = `${base}-agent`
  const agent = element('select', 'dialog-input')
  agent.id = `${base}-agent`
  agent.disabled = true
  const loading = element('option', '', t.agentsLoading)
  agent.appendChild(loading)
  agentField.append(agentLabel, agent)

  const promptField = element('div', 'dialog-field')
  const promptLabel = element('label', '', t.promptLabel)
  promptLabel.htmlFor = `${base}-prompt`
  const prompt = element('textarea', 'dialog-input')
  prompt.id = `${base}-prompt`
  prompt.rows = 3
  prompt.placeholder = t.promptPlaceholder
  promptField.append(promptLabel, prompt)
  body.append(nameField, agentField, promptField)

  const NONE = ''
  function syncPrompt(): void {
    prompt.disabled = agent.value === NONE || shellState.busy
  }
  agent.addEventListener('change', syncPrompt)

  void input.loadAgents().then(
    (agents) => {
      agent.replaceChildren()
      agent.appendChild(Object.assign(element('option', '', t.agentNone), { value: NONE }))
      for (const choice of agents) agent.appendChild(Object.assign(element('option', '', choice.name), { value: choice.id }))
      agent.value = defaultAgent(agents) ?? NONE
      if (agents.length === 0) agent.title = t.agentsEmpty
      agent.disabled = shellState.busy
      syncPrompt()
    },
    () => {
      agent.replaceChildren(Object.assign(element('option', '', t.agentNone), { value: NONE }))
      agent.title = t.agentsEmpty
      agent.disabled = shellState.busy
      syncPrompt()
    }
  )

  function check(): boolean {
    const found = nameProblem(name.value)
    nameError.hidden = found === null
    nameError.textContent = found === 'empty' ? t.nameEmpty : found === 'unusable' ? t.nameUnusable : ''
    name.setAttribute('aria-invalid', String(found !== null))
    return found === null
  }
  name.addEventListener('input', () => {
    if (!nameError.hidden) check()
  })

  const cancel = button(t.cancel, 'btn', () => {
    if (!shellState.busy) shellState.close()
  })
  const confirm = button(t.create, 'btn primary', () => void submit())
  footer.append(cancel, confirm)

  function setBusy(busy: boolean): void {
    shellState.busy = busy
    confirm.textContent = busy ? t.creating : t.create
    confirm.disabled = busy
    cancel.disabled = busy
    name.disabled = busy
    prompt.disabled = busy || agent.value === NONE
    agent.disabled = busy || agent.options.length <= 1
  }

  async function submit(): Promise<void> {
    if (shellState.busy) return
    if (!check()) {
      name.focus()
      return
    }
    setBusy(true)
    try {
      await input.create({ name: name.value, agent: agent.value === NONE ? null : agent.value, prompt: prompt.value })
    } catch (error: unknown) {
      setBusy(false)
      input.fail(t.createFailed, error instanceof Error ? error.message : String(error))
      name.focus()
      return
    }
    setBusy(false)
    shellState.close()
  }
  name.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      void submit()
    }
  })
  name.focus()
}
