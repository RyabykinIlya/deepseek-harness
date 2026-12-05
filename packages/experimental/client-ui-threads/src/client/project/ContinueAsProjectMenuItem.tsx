/**
 * The "Continue as Project" entry of a Session's sidebar `...` menu: forks the
 * Session into a child composed from the Project preset.
 *
 * The fork carries the source's completed-turn history, so the Project's
 * coordinator starts with the conversation the user already had, and the
 * source Session stays untouched as the branch it was forked from. This is the
 * supported route to a Project composition from a started Session: a direct
 * preset switch is refused once a turn has run, while a fork chooses its
 * composition at child creation.
 */
import { useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { IconProjectAddOutlineRegular, IconWarningOutlineRegular, Toast } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import { isProjectSession, projectAgentPreset } from '../project.ts'
import type { NS, ThreadKey } from '../locales.ts'

/** Outcome of one continue-as-Project request. */
export type ContinueAsProjectResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'unconfigured' }
  | { readonly ok: false; readonly reason: 'preset-not-found'; readonly preset: string }
  | { readonly ok: false; readonly reason: 'fork-failed'; readonly message: string }

/** Business actions supplied by the slot registration. */
export interface ContinueAsProjectInjected {
  /**
   * Fork the Session into a child composed from the Project preset and open
   * it. A failure is returned, never thrown, so the menu row can report it.
   * @param sessionId - the Session the row belongs to.
   * @param preset - the Project preset id to compose the child from.
   * @returns success, or why no Project was opened.
   */
  continueAsProject: (sessionId: SessionId, preset: string) => Promise<ContinueAsProjectResult>
  /** Preset ids this deployment recognizes as a Project, in configured order. */
  readonly projectAgentPresets: readonly string[]
}

/** Full props of the menu item. */
export type ContinueAsProjectMenuItemProps =
  PropsRuntime<'sidebar.workspaces.session.menu.item'>
  & PropsLocale<typeof NS>
  & InjectFace<ContinueAsProjectInjected>

/** Copy key and arguments for one failure, covering the closed reason union. */
function failureCopy(failure: Exclude<ContinueAsProjectResult, { ok: true }>): readonly [ThreadKey, Record<string, string>?] {
  switch (failure.reason) {
    case 'unconfigured': return ['project.failed.unconfigured']
    case 'preset-not-found': return ['project.convert.presetNotFound', { preset: failure.preset }]
    case 'fork-failed': return ['project.convert.failed', { message: failure.message }]
    /* v8 ignore next 2 -- closed-union backstop; only reached if a failure reason is forged */
    default: return failure satisfies never
  }
}

/**
 * One Session menu row: continue this Session as a Project.
 *
 * The row renders nothing for a Session that is already a Project (its menu
 * belongs to the Project itself) or for a blank one (a blank Session selects
 * its preset directly, so no fork is needed). The row disables itself while
 * its fork is in flight, so a second click cannot open two Projects. A
 * failure surfaces as a warning toast: the menu closes on click and cannot
 * host it.
 * @param props - the row's Session, the fork action, the configured Project
 *   presets, and the translator.
 * @returns the menu row and its toast.
 */
export function ContinueAsProjectMenuItem({
  sessionId, useSessions, useMenuOpenState, continueAsProject, projectAgentPresets, t,
}: ContinueAsProjectMenuItemProps): ReactNode {
  const agentPreset = useSessions(state => state.byId[sessionId]?.projectionValues?.agentPreset)
  const blank = useSessions(state => state.byId[sessionId]?.blank ?? true)
  const [, setMenuOpen] = useMenuOpenState()
  const [busy, setBusy] = useState(false)
  const seq = useRef(0)
  const [toast, setToast] = useState<{ seq: number; text: string } | null>(null)

  const preset = projectAgentPreset(projectAgentPresets)
  if (preset === undefined) return null
  // A Project's own menu offers no second conversion; a blank Session needs
  // none — its preset is chosen directly while it is still blank.
  if (isProjectSession(agentPreset, projectAgentPresets) || blank) return null

  const warn = (text: string): void => {
    seq.current += 1
    setToast({ seq: seq.current, text })
  }
  const start = (): void => {
    setMenuOpen(false)
    setBusy(true)
    void continueAsProject(sessionId, preset).then((result) => {
      if (result.ok) return
      const [key, args] = failureCopy(result)
      warn(t(key, args))
    }).finally(() => { setBusy(false) })
  }

  return (
    <>
      <button
        type="button"
        role="menuitem"
        aria-label={t('project.convert.aria')}
        disabled={busy}
        onClick={start}
      >
        <IconProjectAddOutlineRegular size={16} />
        <span>{busy ? t('project.converting') : t('project.convert')}</span>
      </button>
      {toast !== null && (
        <Toast
          key={toast.seq}
          text={toast.text}
          icon={<IconWarningOutlineRegular />}
          holdMs={6000}
          onDone={() => { setToast(null) }}
        />
      )}
    </>
  )
}
