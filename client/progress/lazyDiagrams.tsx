import { lazy, useState, type ComponentType } from 'react'

type Diagrams = typeof import('./diagrams.ts')

let loaded: Diagrams | undefined

/** React Flow and the layout are one chunk of their own. A page asks for it a moment before it shows a diagram. */
export async function loadDiagrams(): Promise<Diagrams> {
  loaded = await import('./diagrams.ts')
  return loaded
}

/**
 * A part of that chunk. `lazy` shows its fallback for a moment also when the chunk is here, and a
 * row would then grow twice, so a loaded part is drawn at once.
 */
function part<Props extends object>(pick: (diagrams: Diagrams) => ComponentType<Props>) {
  const Later = lazy(async () => ({ default: pick(await loadDiagrams()) })) as unknown as ComponentType<Props>
  return function DiagramPart(props: Props) {
    // The same one for as long as it is on the page.
    const [Shown] = useState(() => (loaded ? pick(loaded) : Later))
    return <Shown {...props} />
  }
}

export const PlanDiagram = part((diagrams) => diagrams.PlanDiagram)
export const ProgressBoard = part((diagrams) => diagrams.ProgressBoard)
