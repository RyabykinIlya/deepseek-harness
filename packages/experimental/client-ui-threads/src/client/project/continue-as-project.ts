/**
 * Whether the "Continue as Project" Session command applies, and what it
 * reports when the Host refuses.
 *
 * The command is the supported route from a started conversation to a Project
 * composition: a direct preset switch is refused once a turn has run, while a
 * fork chooses its composition at child creation. Both halves of that decision
 * are pure functions here, so the menu row and its refusals have one owner and
 * no component has to re-derive either.
 */
import type { SessionForkError } from '@deepseek-ai/dsh-api-session-controller/client'
import type { ThreadKey } from '../locales.ts'
import { isProjectSession, projectAgentPreset } from '../project.ts'

/**
 * The facts one Session summary supplies. Every field is optional because the
 * menu may resolve before the projection block for that Session has landed.
 */
export interface ContinueAsProjectFacts {
  /** The Session's `agentPreset` projection value; undefined until that block lands. */
  readonly agentPreset?: string | null | undefined
  /** Whether the Session has started; undefined until the summary says. */
  readonly blank?: boolean | undefined
  /** Whether a turn is in flight. */
  readonly running?: boolean | undefined
}

/** Why the command is absent from one Session's menu. */
export type ContinueAsProjectAbsent =
  /** The deployment composes no Project preset. */
  | 'unconfigured'
  /** The access policy forbids forking that Session, as for a read-only share. */
  | 'forbidden'
  /** The composition has not been read, so this Session is not known to be one a fork should convert. */
  | 'unknown-composition'
  /** The Session already is a Project; its menu belongs to the Project itself. */
  | 'already-project'
  /** The Session has not started, so its preset is chosen directly instead of forked. */
  | 'not-started'

/** What the command should do for one Session. */
export type ContinueAsProjectDecision =
  | { readonly kind: 'absent'; readonly reason: ContinueAsProjectAbsent }
  /** Applicable; `disabled` while a turn runs, because a fork carries only completed turns. */
  | { readonly kind: 'action'; readonly preset: string; readonly disabled: boolean }

/** Inputs of {@link continueAsProjectDecision}. */
export interface ContinueAsProjectInput {
  /** The Session summary, or undefined when the list holds no row for it yet. */
  readonly facts: ContinueAsProjectFacts | undefined
  /** Preset ids this deployment recognizes as a Project, in configured order. */
  readonly projectAgentPresets: readonly string[]
  /** Whether the access policy allows `session/fork` for this Session. */
  readonly allowed: boolean
}

/**
 * Decide what the Session command does.
 *
 * Every absence is a fact the caller cannot override, and each names its own
 * reason so a caller reports one cause rather than a generic "unavailable".
 * The composition must be read before this command applies: a Session whose
 * `agentPreset` has not landed cannot be told apart from a Project, and
 * offering the command there is how a Project ends up offering itself.
 * @param input - the Session summary, the configured Project presets, and the access answer.
 * @returns the applicable preset, or why the command is absent.
 */
export function continueAsProjectDecision(input: ContinueAsProjectInput): ContinueAsProjectDecision {
  const preset = projectAgentPreset(input.projectAgentPresets)
  if (preset === undefined) return { kind: 'absent', reason: 'unconfigured' }
  if (!input.allowed) return { kind: 'absent', reason: 'forbidden' }
  const { facts } = input
  if (facts === undefined || facts.agentPreset === undefined || facts.agentPreset === null) {
    return { kind: 'absent', reason: 'unknown-composition' }
  }
  if (isProjectSession(facts.agentPreset, input.projectAgentPresets)) {
    return { kind: 'absent', reason: 'already-project' }
  }
  // A blank Session selects its preset directly, while a fork needs one
  // completed turn to cut at; both cases leave this command nothing to do.
  if (facts.blank !== false) return { kind: 'absent', reason: 'not-started' }
  return { kind: 'action', preset, disabled: facts.running === true }
}

/**
 * The refusal one failed attempt reports.
 *
 * A fork refusal arrives as `SessionForkError`, whose `rpcError` names the
 * cause; every other failure keeps its message so a transport or storage fault
 * is not reported as a missing preset.
 * @param error - the rejection the fork raised.
 * @param preset - the Project preset the attempt requested.
 * @param t - translator of this package's dictionary.
 * @returns the localized refusal.
 */
export function continueAsProjectFailure(
  error: unknown,
  preset: string,
  t: (key: ThreadKey, args?: Record<string, string>) => string,
): string {
  const message = error instanceof Error ? error.message : String(error)
  // Class identity is not shared across client bundles, so the name carries it.
  const code = error instanceof Error && error.name === 'SessionForkError'
    ? (error as SessionForkError).rpcError.code
    : undefined
  switch (code) {
    case 'agent-preset/not-found':
    case 'agent-preset/invalid':
      return t('project.convert.presetNotFound', { preset })
    case 'session/migration-required':
      return t('project.convert.migration')
    default:
      return t('project.convert.failed', { message })
  }
}
