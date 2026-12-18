/**
 * Model-visible messages owned by continuable-subagent orchestration.
 *
 * @module @deepseek-ai/dsh-subagent/continuation-messages
 */

import type { Agent } from '@deepseek-ai/dsh-agent'
import { boundContextSummary, createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { SubagentResult } from './types.ts'

/** Durable attribution for one model-authored message between Agents. */
export interface AgentMessageSource {
  readonly kind: 'agent-message'
  /** A message another agent addressed to this one (`relay` context form). */
  readonly form: 'relay'
  /** Session id of the Agent whose tool call produced the message. */
  readonly senderSessionId: SessionId
}

/**
 * Durable attribution for the runtime's own account of a continuable child
 * settling. Deliberately a different kind from
 * {@link AgentMessageSource}: an Agent message is content the sender chose,
 * while this message is the manager stating what became of the child, and a
 * transcript that merged them would credit the child with words it never wrote.
 */
export interface SubagentSettledMessageSource {
  readonly kind: 'subagent-settled'
  /** A runtime account shown without expanding the row (`notice` context form). */
  readonly form: 'notice'
  /** One-line account of how the child ended. */
  readonly summary: string
  /** Exact execution stop reason; absent on historical notices. Writers always include it. */
  readonly stopReason?: SubagentResult['stopReason']
  /** Session id of the child that settled. */
  readonly senderSessionId: SessionId
}

/**
 * Durable attribution for a runtime-issued continuation prompt after a child
 * hit its output token limit. Kept separate from `user` so a transcript never
 * attributes the runtime's instruction to a person.
 */
export interface SubagentContinuationSource {
  readonly kind: 'subagent-continuation'
  /** A runtime account shown without expanding the row (`notice` context form). */
  readonly form: 'notice'
  /** One-line account of the automatic continuation attempt. */
  readonly summary: string
  /** One-based attempt number within the activation's continuation budget. */
  readonly attempt: number
  /** Maximum automatic continuations configured for this attempt. */
  readonly maxAttempts: number
}

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'agent-message': AgentMessageSource
    'subagent-settled': SubagentSettledMessageSource
    'subagent-continuation': SubagentContinuationSource
  }
}

/** Build durable attribution for one Agent message. */
function agentMessageSource(sender: Agent): AgentMessageSource {
  return {
    kind: 'agent-message',
    form: 'relay',
    senderSessionId: sender.id,
  }
}

/**
 * Build the model-visible and durable representation of one Agent message.
 * @param sender - exact live Agent that authored the message.
 * @param senderName - the sender's model-facing name in its subagent tree.
 * @param content - model-visible message blocks supplied by the sender.
 * @returns the durable user-message representation delivered to the recipient.
 */
export function createAgentMessage(
  sender: Agent,
  senderName: string,
  content: ContentBlock[],
): ReturnType<typeof createUserMessage> {
  return createUserMessage({
    content: [
      { type: 'text' as const, text: `Agent ${senderName} sent a message: ` },
      ...content,
    ],
    source: agentMessageSource(sender),
  })
}

/**
 * Append automatic result-delivery guidance to a parent-delivered child's initial task.
 * @param prompt - initial model-visible task blocks.
 * @returns task blocks followed by the result-delivery guidance.
 */
export function withResultDeliveryGuidance(prompt: ContentBlock[]): ContentBlock[] {
  return [
    ...prompt,
    {
      type: 'text',
      text: 'Your final answer is delivered automatically if your '
        + 'parent is still online. Include the result and relevant evidence in that answer; the parent does not '
        + 'receive your full transcript, tool output, or reasoning. If your last action is a message to your '
        + 'parent, the completion notice omits your final answer; include the result and relevant evidence in that message.',
    },
  ]
}

/**
 * Append adjacent-Agent return guidance to a continuable child's initial task.
 * @param parentId - durable parent session id named in the guidance.
 * @param prompt - initial model-visible task blocks.
 * @param isolatedCwd - the child's own checkout when its cwd differs from the
 *   parent's; absent for a child that shares the parent's workspace.
 * @returns task blocks followed by the continuable return guidance.
 */
export function withContinuableReturnGuidance(
  parentId: SessionId,
  prompt: ContentBlock[],
  isolatedCwd?: string,
): ContentBlock[] {
  const encodedParentId = JSON.stringify(parentId)
  const send = `Your parent agent id is ${encodedParentId}. Before you finish, send your result to that agent with `
    + `send_message({ agent: ${encodedParentId}, message: "<self-contained result>" }). `
  const cadence = 'Send earlier messages as well when a finding changes what the parent should do next; sending a message '
    + 'does not end your turn.'
  const text = isolatedCwd === undefined
    ? send
      + 'The parent shares your workspace but does not automatically receive your transcript, tool output, or '
      + `reasoning. ${cadence}`
    : send
      + `You work in your own separate checkout at ${JSON.stringify(isolatedCwd)}. The parent does not see files `
      + 'you change there until it inspects that checkout, and it does not automatically receive your transcript, '
      + 'tool output, or reasoning. State in the message what changed, where, and how you verified it. '
      + cadence
  return [...prompt, { type: 'text', text }]
}

/**
 * One line telling a parent that a background child is finished and why, in
 * the parent's own task vocabulary.
 * @param childName - the model-facing name the parent knows the child by.
 * @param stopReason - how the child's last ordinary turn ended.
 * @param continuable - whether the child accepts a later message.
 * @returns the model-facing opening line of the settlement notice.
 */
function settlementSummary(childName: string, stopReason: SubagentResult['stopReason'], continuable: boolean): string {
  const subject = `Background subagent ${childName}`
  switch (stopReason) {
    case 'completed':
      return continuable
        ? `${subject} finished and will do no further work unless you send it more.`
        : `${subject} finished. It cannot receive follow-up messages.`
    case 'aborted':
      return `${subject} was stopped before it finished.`
    case 'max-tokens':
      return continuable
        ? `${subject} ran out of room before it finished. Send it a message to continue from where it stopped instead of starting a new one.`
        : `${subject} ran out of room before it finished.`
    // A pre-step rejection — a hook deny, a policy plugin — discarded input
    // the child had claimed, so the parent must not treat the task as done.
    case 'refusal':
      return `${subject} declined the task.`
    case 'error':
      return `${subject} failed before it finished.`
    /* v8 ignore next 4 -- `SubagentResult['stopReason']` is merge-extensible, so this arm
     * needs a backend that adds a variant; an unnameable ending is reported as unfinished
     * rather than silently as success. */
    default:
      return `${subject} ended abnormally (${String(stopReason)}) before it finished.`
  }
}

/**
 * Build the runtime-owned settlement notice from the child's nonempty closing text.
 * @param childId - durable child session id recorded as the sender.
 * @param childName - model-facing child name used in the notice text.
 * @param terminal - recorded terminal state for the settled Activation.
 * @param continuable - whether the child can accept another task.
 * @param omitClosingText - replace the closing text when the child's last action
 *   was a message to its direct parent.
 * @returns the durable user-message representation delivered to the parent.
 */
export function createSettlementMessage(
  childId: SessionId,
  childName: string,
  terminal: SubagentResult,
  continuable = true,
  omitClosingText = false,
): ReturnType<typeof createUserMessage> {
  const summary = settlementSummary(childName, terminal.stopReason, continuable)
  // Parent providers receive this notice as a user message and may reject
  // nontext assistant blocks. Keep this conversion local so SDK/UI consumers
  // retain the complete child output.
  const closingText = terminal.output.flatMap(block =>
    block.type === 'text' && block.text.length > 0 ? [block] : [],
  )
  return createUserMessage({
    content: [
      { type: 'text' as const, text: summary },
      ...omitClosingText
        ? [{ type: 'text' as const, text: 'It sent you a message just before finishing, so its closing message is omitted.' }]
        : closingText.length === 0
          ? [{ type: 'text' as const, text: 'It left no closing message.' }]
          : [{ type: 'text' as const, text: 'Its closing message:' }, ...closingText],
      ...terminal.structured !== undefined
        ? [{ type: 'text' as const, text: `Structured result: ${JSON.stringify(terminal.structured)}` }] : [],
      ...terminal.diagnostic !== undefined
        ? [{ type: 'text' as const, text: terminal.diagnostic }] : [],
    ],
    source: {
      kind: 'subagent-settled' as const,
      form: 'notice' as const,
      summary: boundContextSummary(summary),
      stopReason: terminal.stopReason,
      senderSessionId: childId,
    },
  })
}

/**
 * Build the runtime-issued prompt that resumes a local child cut off at its
 * output token limit. The child already holds its partial work; the prompt
 * asks it to pick up from there without repeating completed steps.
 * @param attempt - one-based automatic continuation attempt.
 * @param maxAttempts - configured automatic continuation budget.
 * @returns the durable user message that opens the continuation turn.
 */
export function createAutoContinuationMessage(
  attempt: number,
  maxAttempts: number,
): ReturnType<typeof createUserMessage> {
  return createUserMessage({
    content: [{
      type: 'text' as const,
      text: 'Your previous response was cut off by the output token limit. Continue from where you stopped, '
        + 'do not repeat work that is already complete, and keep going with the next unfinished step.',
    }],
    source: {
      kind: 'subagent-continuation',
      form: 'notice',
      summary: `Automatic continuation ${attempt}/${maxAttempts} after the child hit its output token limit`,
      attempt,
      maxAttempts,
    },
  })
}
