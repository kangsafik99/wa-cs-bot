import { Component, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'

export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidUpdate(prev: { resetKey?: string }) {
    // Pindah halaman → coba render ulang.
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null })
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="m-5 rounded-2xl border bg-card p-5 text-sm">
        <div className="font-semibold">Halaman ini gagal ditampilkan.</div>
        <div className="mt-1 text-muted-foreground">{this.state.error.message}</div>
        <Button className="mt-3" variant="outline" onClick={() => this.setState({ error: null })}>
          Coba lagi
        </Button>
      </div>
    )
  }
}
