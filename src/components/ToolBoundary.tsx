import {Component,type ReactNode} from 'react'

// A failed optional chunk must not discard the editor or its live session.
export class ToolBoundary extends Component<{children:ReactNode;label:string;fallback?:ReactNode;onError?:()=>void},{failed:boolean}> {
  state={failed:false}
  static getDerivedStateFromError(){return {failed:true}}
  componentDidCatch(){this.props.onError?.()}
  render(){return this.state.failed?(this.props.fallback??<div className="tool-load-error" role="alert"><p>{this.props.label} couldn’t open.</p><p>Your work is still open. Check your connection, save any edits, then reload to try again.</p></div>):this.props.children}
}
