import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Notice } from '@clara/ui/patterns/notice'

export class DemoErrorBoundary extends Component<
  { name: string; children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`UI kit demo "${this.props.name}" failed`, error, info)
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <Notice tone="danger" title={`${this.props.name} demo failed`}>
          {this.state.error.message}
        </Notice>
      )
    }
    return this.props.children
  }
}
