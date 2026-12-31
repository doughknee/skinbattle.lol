// P1 #7: every server function validates its payload at runtime, so a
// hand-rolled POST with the wrong shape fails cleanly at the door instead of
// throwing a TypeError deep in a handler.

import { describe, expect, it } from 'vitest'
import {
  InputValidationError,
  parseBattleUndoInput,
  parseBattleVoteInput,
  parseGuestInput,
  parseIdInput,
  parseMirrorTierPageInput,
  parsePriceGuess,
  parseQuickBattleInput,
  parseRankingsInput,
  parseSkinGuess,
  parseTierFeedInput,
  parseTierShareInput,
  parseTierSubmitInput,
} from './serverFns'

const bad = (fn: () => unknown) => expect(fn).toThrow(InputValidationError)

describe('server function input validation', () => {
  it('accepts well-formed payloads and drops unknown keys', () => {
    expect(parseGuestInput({ restoreToken: 'a'.repeat(32), extra: 1 })).toEqual({
      restoreToken: 'a'.repeat(32),
    })
    expect(parseGuestInput({ restoreToken: null })).toEqual({ restoreToken: null })
    expect(parseGuestInput(undefined)).toEqual({})
    expect(parseQuickBattleInput({ champion: 'ahri', skin: '103001', refit: 'x' })).toEqual({
      champion: 'ahri',
      skin: '103001',
    })
    expect(parseBattleUndoInput({ restoreToken: 'a'.repeat(32), champion: 'ahri', x: 1 })).toEqual({
      restoreToken: 'a'.repeat(32),
      champion: 'ahri',
    })
    expect(() => parseBattleUndoInput({ champion: 'x'.repeat(10_000) })).toThrow(InputValidationError)
    expect(
      parseBattleVoteInput({ pairToken: 't', winnerId: '1', recent: ['1', '2'], mode: 'champion' }),
    ).toMatchObject({ pairToken: 't', winnerId: '1', recent: ['1', '2'], mode: 'champion' })
    expect(parseRankingsInput({ slice: 'all', limit: 3, includeH2h: false })).toMatchObject({
      slice: 'all',
      limit: 3,
      includeH2h: false,
    })
    expect(parseTierSubmitInput({ boardToken: 'b', tiers: { S: ['1'], D: [] } }).tiers).toEqual({
      S: ['1'],
      D: [],
    })
    expect(parseTierShareInput({ boardId: 'daily', mode: 'reveal', tiers: null })).toMatchObject({
      boardId: 'daily',
      tiers: null,
      mode: 'reveal',
    })
  })

  it('treats "" in optional string fields as not given', () => {
    expect(parseGuestInput({ restoreToken: '' })).toEqual({})
    expect(parseQuickBattleInput({ restoreToken: '', champion: '', skin: '' })).toEqual({
      champion: undefined,
      skin: undefined,
    })
    expect(parseTierFeedInput({ axis: '', boardId: '' })).toEqual({
      offset: undefined,
      axis: undefined,
      boardId: undefined,
    })
    expect(parseTierShareInput({ boardId: 'daily', mode: 'hide', name: '' }).name).toBeUndefined()
    // Required strings still refuse "".
    bad(() => parseSkinGuess({ skinId: '' }))
    bad(() => parseTierShareInput({ boardId: '', mode: 'hide' }))
  })

  it('validates Mirror tier, offset, page size and optional identity', () => {
    const page = { tier: 'S', offset: 24, limit: 24, restoreToken: 'a'.repeat(32) }
    expect(parseMirrorTierPageInput({ ...page, userId: 'other' })).toEqual(page)
    for (const patch of [
      { tier: 'X' }, { tier: null }, { offset: undefined }, { offset: -1 },
      { offset: 1.5 }, { offset: Infinity }, { limit: 121 }, { limit: 0 }, { restoreToken: 1 },
    ]) bad(() => parseMirrorTierPageInput({ ...page, ...patch }))
  })

  it('rejects non-object payloads', () => {
    for (const d of [null, 'x', 42, [], true]) bad(() => parseGuestInput(d))
    bad(() => parseTierFeedInput(null))
  })

  it('rejects wrong field types and empty/oversized strings', () => {
    bad(() => parseGuestInput({ restoreToken: 123 }))
    bad(() => parseGuestInput({ restoreToken: 'x'.repeat(10_000) }))
    bad(() => parseSkinGuess({}))
    bad(() => parseSkinGuess({ skinId: '' }))
    bad(() => parseSkinGuess({ skinId: { $ne: 1 } }))
    bad(() => parseIdInput({ id: ['ahri'] }))
    bad(() => parseQuickBattleInput({ champion: 7 }))
  })

  it('rejects non-integer and out-of-range numbers', () => {
    bad(() => parsePriceGuess({ tier: '975' }))
    bad(() => parsePriceGuess({ tier: 1.5 }))
    bad(() => parsePriceGuess({}))
    bad(() => parseRankingsInput({ slice: 'all', offset: -1 }))
    bad(() => parseRankingsInput({ slice: 'all', offset: Number.NaN }))
    bad(() => parseRankingsInput({ slice: 'all', limit: 1e9 }))
    bad(() => parseTierFeedInput({ offset: Infinity }))
  })

  it('rejects bad enums and unbounded or mistyped arrays', () => {
    bad(() => parseBattleVoteInput({ pairToken: 't', winnerId: '1', mode: 'rigged' }))
    bad(() => parseBattleVoteInput({ pairToken: 't', winnerId: '1', recent: 'x' }))
    bad(() => parseBattleVoteInput({ pairToken: 't', winnerId: '1', recent: [1, 2] }))
    bad(() =>
      parseBattleVoteInput({
        pairToken: 't',
        winnerId: '1',
        recent: Array.from({ length: 500 }, (_, i) => String(i)),
      }),
    )
    bad(() => parseTierSubmitInput({ boardToken: 'b' }))
    bad(() => parseTierSubmitInput({ boardToken: 'b', tiers: { Z: ['1'] } }))
    bad(() => parseTierSubmitInput({ boardToken: 'b', tiers: { S: 'abc' } }))
    bad(() => parseTierSubmitInput({ boardToken: 'b', tiers: [] }))
    bad(() => parseTierShareInput({ boardId: 'daily', mode: 'everything' }))
  })
})
