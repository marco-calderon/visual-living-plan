import { useEffect, useState, type ComponentType } from 'react'

type Diagrams = typeof import('./diagrams.ts')

let loaded: Diagrams | undefined

/** React Flow and the layout are one chunk of their own. A page asks for it a moment before it shows a diagram. */
export async function loadDiagrams(): Promise<Diagrams> {
  loaded ??= await import('./diagrams.ts')
  return loaded
}

/**
 * A part of that chunk. It is drawn at once when the chunk is here, so a row grows only once. A chunk
 * that does not arrive is a message in the part's own place: the page around it needs none of it.
 */
function part<Props extends object>(pick: (diagrams: Diagrams) => ComponentType<Props>) {
  return function DiagramPart(props: Props) {
    const [diagrams, setDiagrams] = useState(loaded)
    const [failed, setFailed] = useState(false)
    useEffect(() => {
      if (diagrams || failed) return
      let gone = false
      loadDiagrams().then(
        (module) => gone || setDiagrams(module),
        () => gone || setFailed(true),
      )
      return () => {
        gone = true
      }
    }, [diagrams, failed])
    if (diagrams) {
      const Part = pick(diagrams)
      return <Part {...props} />
    }
    if (!failed) return <p className="progress-loading">Loading the diagram…</p>
    return (
      <div className="progress-loading" role="alert">
        <p>Could not load the diagram. Check your connection, or reload the page.</p>
        <button type="button" className="plan-btn plan-btn-secondary" onClick={() => setFailed(false)}>
          Try again
        </button>
      </div>
    )
  }
}

export const PlanDiagram = part((diagrams) => diagrams.PlanDiagram)
export const ProgressBoard = part((diagrams) => diagrams.ProgressBoard)
