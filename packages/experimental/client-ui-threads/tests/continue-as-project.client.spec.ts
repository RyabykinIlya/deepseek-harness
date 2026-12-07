/** The refusal each failed Continue-as-Project attempt reports. */
import { describe, expect, it } from 'vitest'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { continueAsProjectFailure } from '../src/client/project/continue-as-project.ts'
import { zh } from '../src/client/locales.ts'

const t = makeTranslate(zh)

/** A rejection shaped as the client's own fork failure. */
function forkError(code: string, message = 'refused'): Error {
  return Object.assign(new Error(message), { name: 'SessionForkError', rpcError: { code, message } })
}

describe('continueAsProjectFailure', () => {
  it.each(['agent-preset/not-found', 'agent-preset/invalid'] as const)(
    'reports a %s refusal as an unusable Project preset',
    (code) => {
      expect(continueAsProjectFailure(forkError(code), 'project', t))
        .toBe('找不到项目预设“project”')
    },
  )

  it('asks for the source migration the Host requires', () => {
    expect(continueAsProjectFailure(forkError('session/migration-required'), 'project', t))
      .toBe('源会话需要先完成格式迁移：在界面里打开它一次，再继续')
  })

  it('keeps a transport or storage failure apart from a preset refusal', () => {
    expect(continueAsProjectFailure(forkError('gateway/internal', 'storage offline'), 'project', t))
      .toBe('无法转为项目：storage offline')
  })

  it('reports a plain error by its message', () => {
    expect(continueAsProjectFailure(new Error('pipe closed'), 'project', t))
      .toBe('无法转为项目：pipe closed')
  })

  it('reports a non-Error rejection as its string', () => {
    expect(continueAsProjectFailure('pipe closed', 'project', t))
      .toBe('无法转为项目：pipe closed')
  })
})
