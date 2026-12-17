import { z } from 'zod'
import { savedPartySchema, type SavedParty } from '../../domain/invoice/parties'
import { FormaDatabase, persistenceFailure } from './database'

export class LocalPartyRepository {
  constructor(private database: FormaDatabase) {}

  async defaultBusiness() {
    await this.database.ready()
    const raw = await this.database.metadata.get('default-business')
    if (raw === undefined) return null
    const preference = z.object({ key: z.literal('default-business'), id: z.string().uuid() }).strict().parse(raw)
    const party = savedPartySchema.parse(await this.database.parties.get(preference.id))
    return party.archived ? null : party
  }

  async setDefault(id: string) {
    await this.database.ready()
    await this.database.write([this.database.parties, this.database.metadata], async () => {
      const party = savedPartySchema.parse(await this.database.parties.get(id))
      if (party.kind !== 'business' || party.archived) throw new Error('Choose an active business profile.')
      await this.database.metadata.put({ key: 'default-business', id: party.id })
    })
  }

  async list(kind: SavedParty['kind']) {
    try {
      await this.database.ready()
      const records = (await this.database.parties.where('kind').equals(kind).toArray()).map(raw => savedPartySchema.parse(raw))
      return { status: 'loaded' as const, records }
    } catch (error) { return { status: 'failed' as const, failure: persistenceFailure(error) } }
  }

  async save(input: SavedParty, expectedRevision: number) {
    try {
      const record = savedPartySchema.parse(input)
      z.number().int().min(0).max(Number.MAX_SAFE_INTEGER - 1).parse(expectedRevision)
      if (record.revision !== expectedRevision) throw new RangeError('Saved party revision mismatch.')
      await this.database.ready()
      return await this.database.write([this.database.parties], async () => {
        const raw = await this.database.parties.get(record.id)
        const current = raw === undefined ? undefined : savedPartySchema.parse(raw)
        if (current && current.revision < 1) throw new RangeError('Stored party is uncommitted.')
        if ((current?.revision ?? 0) !== expectedRevision) return { status: 'conflict' as const }
        if (current && (record.kind !== current.kind || record.createdAt !== current.createdAt || record.updatedAt < current.updatedAt)) throw new RangeError('Saved party identity changed.')
        const committed = savedPartySchema.parse({ ...record, revision: expectedRevision + 1 })
        await this.database.parties.put(committed)
        return { status: 'committed' as const, record: committed }
      })
    } catch (error) { return { status: 'failed' as const, failure: persistenceFailure(error) } }
  }
}
