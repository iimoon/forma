import {LoadingState} from '../../components/LoadingState'
import {useState} from 'react'
import {Link} from 'react-router-dom'
import fontUrl from '@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff?url'
import {Button} from '../../components/ui/button'
import {createTextMeasurer} from '../../document/text'
import {InvoiceEditor} from './InvoiceEditor'
import {useDraftSession} from './use-draft-session'

const response = await fetch(fontUrl)
if (!response.ok) throw new Error(`Font fetch failed: ${response.status}`)
const fontBytes = new Uint8Array(await response.arrayBuffer()), measurer = createTextMeasurer(fontBytes)

export function InvoiceDraftEditor({ id }: { id: string }) {
  const [attempt, setAttempt] = useState(0), state = useDraftSession(id, attempt)
  if (state.status === 'loading') return <LoadingState kind="invoice" label="Reading your saved invoice…"/>
  if (state.status === 'ready') return <InvoiceEditor key={`${id}:${attempt}`} session={state.session} repository={state.repository} measurer={measurer} fontBytes={fontBytes}/>
  return <section className="invoice-opening"><h1>{state.status === 'missing' ? 'This draft isn’t here.' : 'Your draft couldn’t open.'}</h1>
    <>
      <p role="alert">{state.status === 'missing' ? 'This invoice may have been removed or saved in a different browser. No new invoice has been created.' : state.failure.message}</p>
      <div className="action-row"><Button variant="outline" onClick={() => setAttempt(value => value + 1)}>Try opening again</Button><Button asChild><Link to="/app">Workspace</Link></Button></div>
    </>
  </section>
}

