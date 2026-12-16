// Tests for Claude grading and its rule-based fallback. The SDK is mocked: no network.
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.stubEnv('SUPABASE_URL', 'http://localhost:54321')
vi.stubEnv('SUPABASE_SECRET_KEY', 'test')
vi.stubEnv('ANTHROPIC_API_KEY', 'test-key')

const create = vi.fn()
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    beta = { messages: { create } }
  },
}))

const { gradeCivics } = await import('./ai.js')

const question = {
  question_text: 'What is the supreme law of the land?',
  accepted_answers: ['(U.S.) Constitution'],
  required_count: 1,
}
const wrongByRule = 'the founding legal charter'

const reply = (text: string, stop_reason = 'end_turn') => ({
  stop_reason,
  content: [{ type: 'text', text }],
})

beforeEach(() => {
  create.mockReset()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('gradeCivics', () => {
  it('does not call Claude when the rules already pass the answer', async () => {
    expect(await gradeCivics('Constitution', question)).toEqual({ isCorrect: true, gradedBy: 'rule' })
    expect(create).not.toHaveBeenCalled()
  })

  it('lets Claude accept an answer the rules reject', async () => {
    create.mockResolvedValue(reply('{"correct":true}'))
    expect(await gradeCivics(wrongByRule, question)).toEqual({ isCorrect: true, gradedBy: 'ai' })
  })

  it('records an AI rejection as graded by AI', async () => {
    create.mockResolvedValue(reply('{"correct":false}'))
    expect(await gradeCivics(wrongByRule, question)).toEqual({ isCorrect: false, gradedBy: 'ai' })
  })

  it.each([
    ['the request fails', () => create.mockRejectedValue(new Error('timeout'))],
    ['Claude refuses', () => create.mockResolvedValue(reply('', 'refusal'))],
    ['the reply is cut off', () => create.mockResolvedValue(reply('{"corr', 'max_tokens'))],
    ['the reply is not JSON', () => create.mockResolvedValue(reply('yes'))],
    ['the reply has the wrong shape', () => create.mockResolvedValue(reply('{"correct":"true"}'))],
    ['the reply is empty', () => create.mockResolvedValue({ stop_reason: 'end_turn', content: [] })],
  ])('falls back to the rule result when %s', async (_name, setup) => {
    setup()
    expect(await gradeCivics(wrongByRule, question)).toEqual({ isCorrect: false, gradedBy: 'rule' })
  })
})
