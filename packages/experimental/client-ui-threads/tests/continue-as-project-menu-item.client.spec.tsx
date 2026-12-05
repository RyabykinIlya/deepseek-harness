// @vitest-environment jsdom
/**
 * The Continue-as-Project menu row: forks a started Session into a Project
 * child, hides itself for Projects and blank Sessions, and reports failures
 * in a toast.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import {
  ContinueAsProjectMenuItem, type ContinueAsProjectMenuItemProps, type ContinueAsProjectResult,
} from '../src/client/project/ContinueAsProjectMenuItem.tsx'
import { zh } from '../src/client/locales.ts'
import { fake } from './support.client.ts'

afterEach(cleanup)

const t: ContinueAsProjectMenuItemProps['t'] = makeTranslate(zh)

/** One Session list entry the row reads through `useSessions`. */
interface ListedSession {
  readonly agentPreset?: string
  readonly blank?: boolean
}

/** The menu-close calls the row made through `setMenuOpen`. */
type MenuCloses = readonly boolean[]

/** Render the row over a fixed Session list state. */
function renderRow(
  continueAsProject: (sessionId: SessionId, preset: string) => Promise<ContinueAsProjectResult>,
  listed: ListedSession,
  projectAgentPresets: readonly string[] = ['project'],
): MenuCloses {
  const entry = {
    projectionValues: { agentPreset: listed.agentPreset },
    ...(listed.blank === undefined ? {} : { blank: listed.blank }),
  }
  const state = { byId: { session: entry } }
  const hook = <T,>(select: (value: typeof state) => T): T => select(state)
  const closes: boolean[] = []
  const menuState = [true, (open: boolean) => { closes.push(open) }] as const
  render(<ContinueAsProjectMenuItem {...fake<ContinueAsProjectMenuItemProps>({
    sessionId: 'session' as SessionId,
    useSessions: hook as never,
    useMenuOpenState: () => menuState as never,
    continueAsProject,
    projectAgentPresets,
    t,
  })} />)
  return closes
}

/** Click the row and let the pending fork settle. */
async function press(): Promise<void> {
  fireEvent.click(screen.getByRole('menuitem'))
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
}

describe('ContinueAsProjectMenuItem', () => {
  it('forks the Session under the first configured Project preset and closes the menu', async () => {
    const continueAsProject = vi.fn(() => Promise.resolve<ContinueAsProjectResult>({ ok: true }))
    const closes = renderRow(continueAsProject, { agentPreset: 'standard', blank: false })
    await press()
    expect(continueAsProject).toHaveBeenCalledWith('session' as SessionId, 'project')
    expect(closes).toEqual([false])
  })

  it('renders nothing when no Project preset is configured', () => {
    renderRow(vi.fn(), { agentPreset: 'standard', blank: false }, [])
    expect(screen.queryByRole('menuitem')).toBeNull()
  })

  it('renders nothing for a Session that already is a Project', () => {
    renderRow(vi.fn(), { agentPreset: 'project', blank: false })
    expect(screen.queryByRole('menuitem')).toBeNull()
  })

  it('renders nothing for a blank Session', () => {
    renderRow(vi.fn(), { agentPreset: 'standard', blank: true })
    expect(screen.queryByRole('menuitem')).toBeNull()
  })

  it('renders nothing for a Session whose blankness is unknown', () => {
    renderRow(vi.fn(), { agentPreset: 'standard' })
    expect(screen.queryByRole('menuitem')).toBeNull()
  })

  it('takes one activation at a time', async () => {
    let release: (() => void) | undefined
    const continueAsProject = vi.fn(() => new Promise<ContinueAsProjectResult>((resolve) => {
      release = () => { resolve({ ok: true }) }
    }))
    renderRow(continueAsProject, { agentPreset: 'standard', blank: false })
    const button = screen.getByRole('menuitem') as HTMLButtonElement
    fireEvent.click(button)
    expect(button.disabled).toBe(true)
    fireEvent.click(button)
    expect(continueAsProject).toHaveBeenCalledTimes(1)
    await act(async () => { release?.(); await Promise.resolve() })
    expect(button.disabled).toBe(false)
  })

  it.each([
    [{ ok: false, reason: 'unconfigured' }, '没有配置项目预设，无法新建项目'],
    [{ ok: false, reason: 'preset-not-found', preset: 'project' }, /找不到项目预设“project”/],
    [{ ok: false, reason: 'fork-failed', message: 'host refused' }, '无法转为项目：host refused'],
  ] as const)('reports %j in a toast and leaves the row usable', async (result, text) => {
    renderRow(vi.fn(() => Promise.resolve<ContinueAsProjectResult>(result)), { agentPreset: 'standard', blank: false })
    await press()
    expect(screen.getByText(text)).toBeDefined()
    expect(screen.getByRole('menuitem').hasAttribute('disabled')).toBe(false)
  })
})

describe('ContinueAsProjectMenuItem feedback lifetime', () => {
  it('dismisses its warning once the hold and fade complete', async () => {
    vi.useFakeTimers()
    try {
      renderRow(
        vi.fn(() => Promise.resolve<ContinueAsProjectResult>({ ok: false, reason: 'unconfigured' })),
        { agentPreset: 'standard', blank: false },
      )
      fireEvent.click(screen.getByRole('menuitem'))
      await vi.advanceTimersByTimeAsync(0)
      expect(screen.getByText('没有配置项目预设，无法新建项目')).toBeDefined()
      await act(async () => { await vi.advanceTimersByTimeAsync(7000) })
      expect(screen.queryByText('没有配置项目预设，无法新建项目')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})
