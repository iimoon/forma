import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { FormaDatabase } from '../../services/persistence/database'
import { LocalPartyRepository } from '../../services/persistence/party-repository'
import { applySavedParty, type SavedParty } from '../../domain/invoice/parties'
import type { InvoiceDraft } from '../../domain/invoice/model'

export function SavedPartyPicker({ kind, update }: { kind: SavedParty['kind']; update: (change: (draft: InvoiceDraft) => InvoiceDraft) => void }) {
  const [parties, setParties] = useState<SavedParty[]>([]), [error, setError] = useState('')
  useEffect(() => {
    let active = true
    const db = new FormaDatabase()
    void new LocalPartyRepository(db).list(kind).then(result => {
      if (!active) return
      if (result.status === 'loaded') setParties(result.records.filter(party => !party.archived))
      else setError(result.failure.message)
    }).finally(() => db.close())
    return () => { active = false }
  }, [kind])
  return <><label className="studio-field">{kind === 'business' ? 'Saved business profile' : 'Saved client'}<select value="" onChange={event => {
    const party = parties.find(party => party.id === event.target.value)
    if (party) update(draft => applySavedParty(draft, party))
  }}><option value="">Choose and copy details</option>{parties.map(party => <option key={party.id} value={party.id}>{party.details.name}</option>)}</select></label>
    <Link className="text-link" to="/app/contacts">Manage business profiles & clients</Link>{error && <p role="alert">{error}</p>}</>
}
