import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Check, Search } from 'lucide-react'
import { findProjectIcons, PROJECT_COLORS, PROJECT_ICON_GROUPS, PROJECT_ICONS, type ProjectColor, type ProjectIconChoice, type ProjectLook } from '../../src/projectLook.ts'
import { PROJECT_ICON_PARTS } from './projectIcons.ts'
import './projectLook.css'

/** Choices in one line. Match .look-grid in projectLook.css. */
const COLUMNS = 7

const COLORS = Object.entries(PROJECT_COLORS) as Array<[ProjectColor, string]>

const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -COLUMNS, ArrowDown: COLUMNS }

/** The arrow keys go from choice to choice, and Tab goes past them. Every line but the last is full, so up and down keep the column. */
function moveFocus(event: KeyboardEvent<HTMLElement>) {
  const choices = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button'))
  const at = choices.indexOf(event.target as HTMLElement)
  if (at < 0) return
  const to = event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1 : event.key in STEPS ? at + STEPS[event.key]! : null
  if (to === null) return
  event.preventDefault()
  choices[to]?.focus()
}

/** A color and an icon for a project. Each press is a choice; what it does is up to `onChange`. */
export function LookPicker({ look, onChange }: { look: ProjectLook; onChange: (look: ProjectLook) => void }) {
  const id = useId()
  const [typed, setTyped] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const found = findProjectIcons(typed)
  const searching = typed.trim() !== ''
  /** The color or the icon with the focus. It is then the one that Tab leaves its group from. */
  const [focused, setFocused] = useState<string | null>(null)
  const colorStop = focused && Object.hasOwn(PROJECT_COLORS, focused) ? focused : look.color
  /** The one icon that Tab reaches. */
  const stop = focused && found.some((choice) => choice.icon === focused) ? focused : found.some((choice) => choice.icon === look.icon) ? look.icon : found[0]?.icon

  // It opens at the chosen icon, and goes back there after a search.
  useLayoutEffect(() => {
    const box = list.current
    const chosen = box?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (box && chosen) box.scrollTop = chosen.offsetTop - (box.clientHeight - chosen.offsetHeight) / 2
    else if (box) box.scrollTop = 0
  }, [searching])

  const icons = (choices: ProjectIconChoice[]): ReactNode => (
    <div className="look-grid">
      {choices.map(({ icon, name }) => {
        const Icon = PROJECT_ICON_PARTS[icon]
        return (
          <button
            key={icon}
            type="button"
            className="look-icon"
            aria-label={name}
            title={name}
            aria-pressed={icon === look.icon}
            tabIndex={icon === stop ? 0 : -1}
            onFocus={() => setFocused(icon)}
            onBlur={() => setFocused(null)}
            onClick={() => onChange({ ...look, icon })}
          >
            <Icon aria-hidden="true" />
          </button>
        )
      })}
    </div>
  )

  return (
    <div className="look-picker" data-color={look.color}>
      <p className="look-label" id={`${id}-color`}>
        Color
      </p>
      <div className="look-grid" role="group" aria-labelledby={`${id}-color`} onKeyDown={moveFocus}>
        {COLORS.map(([color, name]) => (
          <button
            key={color}
            type="button"
            className="look-color"
            data-color={color}
            aria-label={name}
            title={name}
            aria-pressed={color === look.color}
            tabIndex={color === colorStop ? 0 : -1}
            onFocus={() => setFocused(color)}
            onBlur={() => setFocused(null)}
            onClick={() => onChange({ ...look, color })}
          >
            <span>{color === look.color ? <Check aria-hidden="true" /> : null}</span>
          </button>
        ))}
      </div>
      <div className="look-search">
        <p className="look-label" id={`${id}-icon`}>
          Icon
        </p>
        <span>
          <Search aria-hidden="true" />
          <input
            type="search"
            aria-label="Search icons"
            placeholder="Search icons"
            autoComplete="off"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => {
              // In a form, Enter would send it.
              if (event.key === 'Enter') event.preventDefault()
            }}
          />
        </span>
      </div>
      <div ref={list} className="look-icons" role="group" aria-labelledby={`${id}-icon`} onKeyDown={moveFocus}>
        {searching
          ? icons(found)
          : PROJECT_ICON_GROUPS.map((group) => (
              <div key={group.name}>
                <p className="look-group">{group.name}</p>
                {icons(PROJECT_ICONS.filter((choice) => choice.group === group.name))}
              </div>
            ))}
        {found.length === 0 ? <p className="look-none">No icon has this name.</p> : null}
      </div>
      <p className="dash-sr" role="status">
        {searching ? (found.length === 1 ? '1 icon' : `${found.length} icons`) : ''}
      </p>
    </div>
  )
}
