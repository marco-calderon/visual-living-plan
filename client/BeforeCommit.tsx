import { Component } from 'react'

type Props<Value, Kept> = {
  value: Value
  /** Called when a new `value` is about to be drawn, with the old one still on the page. Null when there is nothing to do. */
  before: (last: Value, next: Value) => Kept | null
  /** Called before the browser paints the new value, with what `before` returned. */
  after: (kept: Kept) => void
}

/** Reads the page just before React changes it. Only a class has a moment for that. It draws nothing. */
export class BeforeCommit<Value, Kept> extends Component<Props<Value, Kept>> {
  override getSnapshotBeforeUpdate(last: Readonly<Props<Value, Kept>>): Kept | null {
    return Object.is(last.value, this.props.value) ? null : this.props.before(last.value, this.props.value)
  }

  override componentDidUpdate(_last: Readonly<Props<Value, Kept>>, _state: unknown, kept: Kept | null): void {
    if (kept !== null) this.props.after(kept)
  }

  override render() {
    return null
  }
}
