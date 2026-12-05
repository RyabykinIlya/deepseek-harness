/** ui-threads browser half: the Thread roster seat, the New Project row, and the actions they bind. */
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { Context } from '@deepseek-ai/cordis'
import { makeTranslate, stubConfigForm, TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import { describe, expect, it, vi } from 'vitest'
import type { SessionListState, SessionSummary } from '@deepseek-ai/dsh-api-session-controller/client'
import type { WorkspaceId } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { ThreadId } from '@deepseek-ai/dsh-experimental-threads/types'
import { ThreadId as toThreadId } from '@deepseek-ai/dsh-experimental-threads/types'
import { apply as applyLocale, inject as localeInject } from '@deepseek-ai/dsh-client-locale/client'
import { ThreadsHeaderAction, type ThreadsRosterInjected } from '../src/client/ThreadsHeaderAction.tsx'
import { NewProjectFooterAction, type NewProjectInjected } from '../src/client/project/NewProjectFooterAction.tsx'
import type { TypertRemoteContribution } from '@deepseek-ai/dsh-typert-protocol'
import type { SidebarRightTabDefinition } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { ThreadHeaderAction } from '../src/client/ThreadChatHeader.tsx'
import { ProjectTokenUsage } from '../src/client/ProjectTokenUsage.tsx'
import { SidebarThreadAction } from '../src/client/SidebarThreadAction.tsx'
import { ThreadActionOverlays } from '../src/client/ThreadActionOverlays.tsx'
import { submitThreadArchive } from '../src/client/ThreadActions.tsx'
import { en } from '../src/client/locales.ts'
import { Config } from '../src/client/config.ts'
type IResources = { register: () => () => void }
import {
  fake, newProjectInjected, overlayInjected, rosterInjectedFor, sidebarThreadActionsInjected, threadActionsInjected,
  tokensInjected, continueAsProjectInjected,
} from './support.client.ts'
import { inject, mountThreads } from '../src/client/mount.ts'
import { ContinueAsProjectMenuItem, type ContinueAsProjectInjected } from '../src/client/project/ContinueAsProjectMenuItem.tsx'

const sid = (id: string) => id as SessionId
const tid = (id: string) => toThreadId(id)

function summary(partial: Partial<SessionSummary> & { id: SessionId }): SessionSummary {
  return {
    displayTitle: partial.id,
    running: false,
    retainedBy: {},
    updatedAt: 0,
    ...partial,
  } as SessionSummary
}

/** Fake sessions face recording every navigation call the roster makes. */
function sessionsWith(sessions: SessionSummary[]) {
  const byId: Record<string, SessionSummary> = {}
  for (const s of sessions) byId[s.id] = s
  const snapshot: SessionListState = { ids: sessions.map(s => s.id), byId, phase: 'ready', projectionsBySession: {} }
  const actionCalls: { method: string; args: unknown[] }[] = []
  return {
    list: {
      getSnapshot: () => snapshot,
      subscribe: () => () => {},
    },
    actionCalls,
    create: (opts: unknown): Promise<SessionId> => {
      actionCalls.push({ method: 'create', args: [opts] })
      return Promise.resolve(sid('new-project'))
    },
    forkSession: (source: SessionId, options?: { agentPreset?: string }): Promise<SessionId> => {
      actionCalls.push({ method: 'forkSession', args: [source, options] })
      return Promise.resolve(sid('project-child'))
    },
    refreshProjections: (parentSessionId: SessionId) => {
      actionCalls.push({ method: 'refreshProjections', args: [parentSessionId] })
      return Promise.resolve()
    },
  }
}

async function provideSlotFaces(ctx: Context): Promise<void> {
  await ctx.plugin(SlotRegistry).await()
  ctx.slots.register({
    name: 'root',
    children: {
      'conversation.session.header.actions': { kind: 'list', scope: 'session' },
      'sidebar.footer.action': { kind: 'list', scope: 'root' },
      // Stand-ins for the seats ui-layout and ui-workspace declare in the app.
      'shell.overlay': { kind: 'list', scope: 'root' },
      'sidebar.workspaces.thread.row.action': { kind: 'list', scope: 'root' },
      'sidebar.workspaces.session.menu.item': { kind: 'list', scope: 'root' },
    },
  } as never, () => null)
}

/** Stand-in for the generated `threads` contribution; only its package name is observed. */
const FAKE_THREADS_REMOTE = fake<TypertRemoteContribution>({ package: '@deepseek-ai/dsh-experimental-threads' })
/** Stand-in for the generated `projectMemory` contribution. */
const FAKE_MEMORY_REMOTE = fake<TypertRemoteContribution>({ package: '@deepseek-ai/dsh-experimental-project-memory' })

/**
 * Publish the two namespace services a successful `$mount` leaves behind.
 *
 * The plugin reads `remote.threads` and `remote.projectMemory` from the service
 * store after mounting them, because its `inject` list cannot name services it
 * provides itself. A context whose `$mount` is stubbed therefore has to publish
 * the same faces the real mount would.
 * @param ctx - the spec's root Context, after `remote` is provided.
 */
function provideMountedNamespaces(ctx: Context): void {
  ctx.provide('remote.threads', fake<object>({}))
  ctx.provide('remote.projectMemory', fake<object>({}))
}

type RemoteResultOf = { ok: true; value?: unknown } | { ok: false; error: { code: string; message: string } }

/** Scripted Remote namespaces; each call is also recorded in the bench's call log. */
interface BenchRemotes {
  select?: () => Promise<RemoteResultOf>
  archive?: () => Promise<RemoteResultOf>
  interrupt?: () => Promise<RemoteResultOf>
  memory?: () => Promise<RemoteResultOf>
  library?: () => Promise<RemoteResultOf>
}

/** Boot the plugin over fake sessions, scripted Remotes, and slot faces. */
async function fullBench(
  sessions: SessionSummary[],
  projectAgentPresets?: string[],
  remotes: BenchRemotes = {},
  face = sessionsWith(sessions),
) {
  const ctx = new Context()
  ctx.provide('sessions', face)
  ctx.provide('uiWorkspace', {
    openSession: (target: SessionId) => {
      face.actionCalls.push({ method: 'openSession', args: [target] })
    },
    forkSession: (source: SessionId, _onCreated: undefined, options?: { agentPreset?: string }) =>
      face.forkSession(source, options),
  } as never)
  ctx.provide('sidebarRight', {
    openResource: (address: string, options: unknown) => {
      face.actionCalls.push({ method: 'openResource', args: [address, options] })
    },
  } as never)
  const tabDefinitions: SidebarRightTabDefinition[] = []
  ctx.provide('resources', fake<IResources>({ register: () => () => {} }) as never)
  ctx.provide('sidebarRightTabs', fake<{ register: (definition: SidebarRightTabDefinition) => () => void }>({
    register: (definition) => {
      tabDefinitions.push(definition)
      return () => {}
    },
  }) as never)
  const mounts: string[] = []
  const remote = new TestRemote(ctx, {
    agentPresets: {
      select: (...args: unknown[]) => {
        face.actionCalls.push({ method: 'select', args })
        return (remotes.select ?? (() => Promise.resolve({ ok: true, value: 'project' })))()
      },
    },
    threads: {
      archive: (...args: unknown[]) => {
        face.actionCalls.push({ method: 'archive', args })
        return (remotes.archive ?? (() => Promise.resolve({ ok: true })))()
      },
      library: (...args: unknown[]) => {
        face.actionCalls.push({ method: 'library', args })
        return (remotes.library ?? (() => Promise.resolve({
          ok: true,
          value: {
            attachments: { items: [], total: 0, truncated: false },
            presented: { items: [], total: 0, truncated: false },
            changes: { items: [], total: 0, truncated: false },
          },
        })))()
      },
    },
    projectMemory: {
      list: (...args: unknown[]) => {
        face.actionCalls.push({ method: 'memory.list', args })
        return (remotes.memory ?? (() => Promise.resolve({ ok: true, value: [] })))()
      },
      add: (...args: unknown[]) => {
        face.actionCalls.push({ method: 'memory.add', args })
        return (remotes.memory ?? (() => Promise.resolve({ ok: true, value: {} })))()
      },
      update: (...args: unknown[]) => {
        face.actionCalls.push({ method: 'memory.update', args })
        return (remotes.memory ?? (() => Promise.resolve({ ok: true, value: {} })))()
      },
      delete: (...args: unknown[]) => {
        face.actionCalls.push({ method: 'memory.delete', args })
        return (remotes.memory ?? (() => Promise.resolve({ ok: true, value: undefined })))()
      },
    },
    subagents: {
      interruptByUser: (...args: unknown[]) => {
        face.actionCalls.push({ method: 'interruptByUser', args })
        return (remotes.interrupt ?? (() => Promise.resolve({ ok: true })))()
      },
    },
  })
  // The scripted `threads` namespace stands in for the mounted generated one.
  remote.$mount = (contribution: TypertRemoteContribution) => {
    mounts.push(contribution.package)
    return Promise.resolve(() => Promise.resolve())
  }
  ctx.provide('configForms', { developerTools: { enabled: createSnapshotStore(true) }, get: () => stubConfigForm().scope } as never)
  await provideSlotFaces(ctx)
  await ctx.plugin({ inject: localeInject, apply: applyLocale }).await()
  await ctx.plugin({
    inject: [...inject],
    apply: (benchCtx: Context) => mountThreads(
      benchCtx,
      FAKE_THREADS_REMOTE,
      FAKE_MEMORY_REMOTE,
      projectAgentPresets === undefined ? Config({}) : Config({ projectAgentPresets }),
    ),
  }).await()
  return { face, ctx, mounts, tabDefinitions }
}

const PROJECT: SessionSummary[] = [summary({ id: sid('project'), displayTitle: 'Project' })]

/** The roster entry's injected actions for the Project Session. */
function actionsOf(ctx: Context): ThreadsRosterInjected {
  const entry = ctx.slots.entries('conversation.session.header.actions')
    .find(candidate => candidate.component === ThreadsHeaderAction)!
  return rosterInjectedFor(entry.inject, sid('project'))
}

describe('apply', () => {
  it('declares the services it binds', () => {
    expect(inject).toEqual([
      'sessions', 'uiWorkspace', 'slots', 'locale', 'sidebarRight',
      'remote', 'remote.agentPresets', 'remote.subagents',
    ])
  })

  it('mounts the threads and projectMemory Remote namespaces itself, before any registration can call them', async () => {
    const { mounts } = await fullBench(PROJECT)
    expect(mounts).toEqual([
      '@deepseek-ai/dsh-experimental-threads',
      '@deepseek-ai/dsh-experimental-project-memory',
    ])
  })

  it('withdraws both namespaces and rethrows when registration fails', async () => {
    const ctx = new Context()
    const withdrawn: string[] = []
    ctx.provide('remote', fake<{ $mount: (contribution: TypertRemoteContribution) => Promise<() => Promise<void>> }>({
      $mount: contribution => Promise.resolve(() => {
        withdrawn.push(contribution.package)
        return Promise.resolve()
      }),
    }) as never)
    provideMountedNamespaces(ctx)
    // No `locale` service: registration throws after both mounts succeeded.
    await expect(mountThreads(ctx, FAKE_THREADS_REMOTE, FAKE_MEMORY_REMOTE, Config({}))).rejects.toThrow()
    expect(withdrawn).toEqual([
      '@deepseek-ai/dsh-experimental-project-memory',
      '@deepseek-ai/dsh-experimental-threads',
    ])
  })

  it('rejects and withdraws both namespaces when a mount publishes no namespace service', async () => {
    const ctx = new Context()
    const withdrawn: string[] = []
    ctx.provide('remote', fake<{ $mount: (contribution: TypertRemoteContribution) => Promise<() => Promise<void>> }>({
      // A mount that resolves without publishing `remote.threads` or
      // `remote.projectMemory` leaves registration nothing to call.
      $mount: contribution => Promise.resolve(() => {
        withdrawn.push(contribution.package)
        return Promise.resolve()
      }),
    }) as never)
    await expect(mountThreads(ctx, FAKE_THREADS_REMOTE, FAKE_MEMORY_REMOTE, Config({})))
      .rejects.toThrow('ui-threads: mounted Remote namespace threads, projectMemory is not available')
    expect(withdrawn).toEqual([
      '@deepseek-ai/dsh-experimental-project-memory',
      '@deepseek-ai/dsh-experimental-threads',
    ])
  })

  it('withdraws the threads namespace when the projectMemory mount fails', async () => {
    const ctx = new Context()
    const withdrawn = vi.fn(() => Promise.resolve())
    ctx.provide('remote', fake<{ $mount: (contribution: TypertRemoteContribution) => Promise<() => Promise<void>> }>({
      $mount: contribution => contribution === FAKE_MEMORY_REMOTE
        ? Promise.reject(new Error('mount refused'))
        : Promise.resolve(withdrawn),
    }) as never)
    await expect(mountThreads(ctx, FAKE_THREADS_REMOTE, FAKE_MEMORY_REMOTE, Config({}))).rejects.toThrow('mount refused')
    expect(withdrawn).toHaveBeenCalledOnce()
  })

  it('still withdraws the threads namespace when withdrawing projectMemory fails', async () => {
    const ctx = new Context()
    const withdrawnThreads = vi.fn(() => Promise.resolve())
    ctx.provide('remote', fake<{ $mount: (contribution: TypertRemoteContribution) => Promise<() => Promise<void>> }>({
      $mount: contribution => Promise.resolve(contribution === FAKE_MEMORY_REMOTE
        ? () => Promise.reject(new Error('unmount failed'))
        : withdrawnThreads),
    }) as never)
    provideMountedNamespaces(ctx)
    // Registration fails (no locale), which unwinds through the failing disposer.
    await expect(mountThreads(ctx, FAKE_THREADS_REMOTE, FAKE_MEMORY_REMOTE, Config({}))).rejects.toThrow('unmount failed')
    expect(withdrawnThreads).toHaveBeenCalledOnce()
  })

  it('registers one header roster that routes a Thread into the workspace or the Sidebar', async () => {
    const { ctx, face } = await fullBench(PROJECT)
    const entry = ctx.slots.entries('conversation.session.header.actions')
      .find(candidate => candidate.component === ThreadsHeaderAction)!
    expect(entry.options.id).toBe('thread-roster')
    // Directly after the subagent catalog (-30) and ahead of Team navigation
    // (-20): a Thread is this Project's own background work.
    expect(entry.options.order).toBe(-25)

    const actions = rosterInjectedFor(entry.inject, sid('project'))
    actions.openThread(tid('thread-1'))
    actions.openThreadAside(tid('thread/1'))
    actions.refreshProjection(sid('project'))
    expect(face.actionCalls).toEqual([
      // The Thread opens as the Session that runs it.
      { method: 'openSession', args: ['thread-1'] },
      {
        method: 'openResource',
        args: [
          'dsh-resource://threadchat/session/thread%2F1?parent=project',
          { kind: 'threadchat', preferNewPane: true },
        ],
      },
      { method: 'refreshProjections', args: [sid('project')] },
    ])
  })

  it('names the owning Project Session in the address it hands the Sidebar', async () => {
    const { ctx, face } = await fullBench([...PROJECT, summary({ id: sid('other') })])
    const entry = ctx.slots.entries('conversation.session.header.actions')
      .find(candidate => candidate.component === ThreadsHeaderAction)!
    const actions = rosterInjectedFor(entry.inject, sid('other'))
    actions.openThreadAside(tid('t-9'))
    expect(face.actionCalls[0]).toEqual({
      method: 'openResource',
      args: ['dsh-resource://threadchat/session/t-9?parent=other', { kind: 'threadchat', preferNewPane: true }],
    })
  })

  it('types the roster action as the Thread identity, not a bare string', async () => {
    const { ctx } = await fullBench(PROJECT)
    const entry = ctx.slots.entries('conversation.session.header.actions')
      .find(candidate => candidate.component === ThreadsHeaderAction)!
    const actions = rosterInjectedFor(entry.inject, sid('project'))
    const identity: ThreadId = tid('t-1')
    expect(actions.openThread.length).toBe(1)
    expect(identity).toBe('t-1')
  })

  it('recognizes the shipped Project preset without deployment configuration', async () => {
    // The default is what actually reaches the browser, because a client row's
    // config is never delivered — so the shipped preset must be named here.
    const { ctx } = await fullBench(PROJECT)
    const entry = ctx.slots.entries('conversation.session.header.actions')
      .find(candidate => candidate.component === ThreadsHeaderAction)!
    const actions = rosterInjectedFor(entry.inject, sid('project'))
    expect(actions.projectAgentPresets).toEqual(['project'])
  })

  it('hands the roster the configured Project presets', async () => {
    const { ctx } = await fullBench(PROJECT, ['project'])
    const entry = ctx.slots.entries('conversation.session.header.actions')
      .find(candidate => candidate.component === ThreadsHeaderAction)!
    const actions = rosterInjectedFor(entry.inject, sid('project'))
    expect(actions.projectAgentPresets).toEqual(['project'])
  })
})

describe('Thread row Remote actions', () => {
  it('stops a Thread through the Project\'s parent-address interrupt', async () => {
    const { ctx, face } = await fullBench(PROJECT)
    await expect(actionsOf(ctx).stopThread(sid('project'), tid('thread-1'))).resolves.toEqual({ ok: true })
    expect(face.actionCalls).toEqual([
      { method: 'interruptByUser', args: ['thread-1'] },
    ])
  })

  it('archives through threads.archive with the force flag in an options bag', async () => {
    const { ctx, face } = await fullBench(PROJECT)
    await actionsOf(ctx).archiveThread(sid('project'), tid('thread-1'), false)
    await actionsOf(ctx).archiveThread(sid('project'), tid('thread-1'), true)
    expect(face.actionCalls).toEqual([
      { method: 'archive', args: ['project', 'thread-1', { force: false }] },
      { method: 'archive', args: ['project', 'thread-1', { force: true }] },
    ])
  })

  it('folds a Remote failure into its code and message', async () => {
    const { ctx } = await fullBench(PROJECT, undefined, {
      archive: () => Promise.resolve({ ok: false, error: { code: 'threads/worktree-dirty', message: 'dirty' } }),
      interrupt: () => Promise.resolve({ ok: false, error: { code: 'gateway/internal', message: 'down' } }),
    })
    await expect(actionsOf(ctx).archiveThread(sid('project'), tid('t'), false))
      .resolves.toEqual({ ok: false, code: 'threads/worktree-dirty', message: 'dirty' })
    await expect(actionsOf(ctx).stopThread(sid('project'), tid('t')))
      .resolves.toEqual({ ok: false, code: 'gateway/internal', message: 'down' })
  })
})

describe('Project memory Remote actions', () => {
  it('keys every request by the Project Session id', async () => {
    const { ctx, face } = await fullBench(PROJECT)
    const actions = actionsOf(ctx)
    await expect(actions.listMemory(sid('project'))).resolves.toEqual({ ok: true, value: [] })
    await actions.addMemory(sid('project'), 'use pnpm')
    await actions.updateMemory(sid('project'), 'm1' as never, 'use npm')
    await actions.removeMemory(sid('project'), 'm1' as never)
    expect(face.actionCalls).toEqual([
      { method: 'memory.list', args: [{ projectId: 'project' }] },
      { method: 'memory.add', args: [{ projectId: 'project', text: 'use pnpm' }] },
      { method: 'memory.update', args: [{ projectId: 'project', id: 'm1', text: 'use npm' }] },
      { method: 'memory.delete', args: [{ projectId: 'project', id: 'm1' }] },
    ])
  })

  it('folds a refusal into its code and message', async () => {
    const { ctx } = await fullBench(PROJECT, undefined, {
      memory: () => Promise.resolve({ ok: false, error: { code: 'project-memory/refused', message: 'The memory text is empty.' } }),
    })
    await expect(actionsOf(ctx).addMemory(sid('project'), ' '))
      .resolves.toEqual({ ok: false, code: 'project-memory/refused', message: 'The memory text is empty.' })
  })
})

describe('Project Library Remote actions', () => {
  it('keys the request by the Session id directly, unlike the branded projectMemory calls', async () => {
    const { ctx, face } = await fullBench(PROJECT)
    const actions = actionsOf(ctx)
    await expect(actions.listLibrary(sid('project'))).resolves.toEqual({
      ok: true,
      value: {
        attachments: { items: [], total: 0, truncated: false },
        presented: { items: [], total: 0, truncated: false },
        changes: { items: [], total: 0, truncated: false },
      },
    })
    expect(face.actionCalls).toEqual([
      { method: 'library', args: [{ projectId: 'project' }] },
    ])
  })

  it('folds a refusal into its code and message', async () => {
    const { ctx } = await fullBench(PROJECT, undefined, {
      library: () => Promise.resolve({ ok: false, error: { code: 'threads/project-not-found', message: 'Unknown project: project' } }),
    })
    await expect(actionsOf(ctx).listLibrary(sid('project')))
      .resolves.toEqual({ ok: false, code: 'threads/project-not-found', message: 'Unknown project: project' })
  })
})

describe('Thread chat tab', () => {
  it('registers the Thread chat type once the resource and Sidebar services exist', async () => {
    const { tabDefinitions } = await fullBench(PROJECT)
    expect(tabDefinitions.map(definition => definition.kind)).toEqual(['threadchat'])
  })
})

/** The sidebar Thread row entry as the slot registry holds it. */
function sidebarEntry(ctx: Context) {
  return ctx.slots.entries('sidebar.workspaces.thread.row.action')
    .find(candidate => candidate.component === SidebarThreadAction)!
}

/** The frame-wide feedback host entry as the slot registry holds it. */
function overlayEntry(ctx: Context) {
  return ctx.slots.entries('shell.overlay')
    .find(candidate => candidate.component === ThreadActionOverlays)!
}

describe('sidebar Thread row action', () => {
  it('registers in the Thread row strip in its own locale', async () => {
    const { ctx } = await fullBench(PROJECT)
    const entry = sidebarEntry(ctx)
    expect(entry.options.id).toBe('thread-row-actions')
    expect(entry.locale).toBe('threads')
  })

  it('stops and archives through the same Remote calls as the roster', async () => {
    const { ctx, face } = await fullBench(PROJECT)
    const actions = sidebarThreadActionsInjected(sidebarEntry(ctx).inject)
    await actions.stopThread(sid('project'), tid('thread-1'))
    await actions.archiveThread(sid('project'), tid('thread-1'), false)
    expect(face.actionCalls).toEqual([
      { method: 'interruptByUser', args: ['thread-1'] },
      { method: 'archive', args: ['project', 'thread-1', { force: false }] },
    ])
  })
})

describe('Thread action feedback host', () => {
  const t = makeTranslate(en)

  it('registers one frame-wide host in its own locale', async () => {
    const { ctx } = await fullBench(PROJECT)
    const entry = overlayEntry(ctx)
    expect(entry.options.id).toBe('thread-action-feedback')
    expect(entry.locale).toBe('threads')
  })

  it('raises an archive success notice in the store the host reads, whatever row asked', async () => {
    const { ctx } = await fullBench(PROJECT)
    const row = sidebarThreadActionsInjected(sidebarEntry(ctx).inject)
    const host = overlayInjected(overlayEntry(ctx).inject)
    await submitThreadArchive(
      { parentSessionId: sid('project'), threadId: tid('thread-1'), label: 'worker' },
      false,
      { archiveThread: row.archiveThread, refreshProjection: row.refreshProjection, feedback: row.feedback, t },
    )
    expect(host.hooks.feedback.getSnapshot().toast).toMatchObject({ text: 'Archived thread worker', tone: 'success' })
    host.dismissToast()
    expect(host.hooks.feedback.getSnapshot().toast).toBeNull()
  })

  it('raises the dirty-worktree confirmation in the shared store, and the forced retry succeeds from the host', async () => {
    const { ctx, face } = await fullBench(PROJECT, undefined, {
      archive: vi.fn()
        .mockResolvedValueOnce({ ok: false, error: { code: 'threads/worktree-dirty', message: 'dirty' } })
        .mockResolvedValueOnce({ ok: true }),
    })
    const row = sidebarThreadActionsInjected(sidebarEntry(ctx).inject)
    const host = overlayInjected(overlayEntry(ctx).inject)
    const request = { parentSessionId: sid('project'), threadId: tid('thread-1'), label: 'worker' }
    await submitThreadArchive(request, false, {
      archiveThread: row.archiveThread, refreshProjection: row.refreshProjection, feedback: row.feedback, t,
    })
    // The refusal is a question, not a failure: no notice, one pending confirmation.
    expect(host.hooks.feedback.getSnapshot().toast).toBeNull()
    expect(host.hooks.feedback.getSnapshot().dirty).toEqual(request)
    host.settleDirtyArchive()
    expect(host.hooks.feedback.getSnapshot().dirty).toBeNull()
    // The confirmed retry rides the host's own injected calls with force.
    await submitThreadArchive(request, true, {
      archiveThread: host.archiveThread, refreshProjection: host.refreshProjection, feedback: host.writes, t,
    })
    expect(face.actionCalls).toEqual([
      { method: 'archive', args: ['project', 'thread-1', { force: false }] },
      { method: 'archive', args: ['project', 'thread-1', { force: true }] },
      { method: 'refreshProjections', args: [sid('project')] },
    ])
    expect(host.hooks.feedback.getSnapshot().toast).toMatchObject({ text: 'Archived thread worker', tone: 'success' })
  })

  it('raises a warning notice for any other refusal', async () => {
    const { ctx } = await fullBench(PROJECT, undefined, {
      archive: () => Promise.resolve({ ok: false, error: { code: 'threads/not-found', message: 'gone' } }),
    })
    const row = sidebarThreadActionsInjected(sidebarEntry(ctx).inject)
    const host = overlayInjected(overlayEntry(ctx).inject)
    await submitThreadArchive(
      { parentSessionId: sid('project'), threadId: tid('thread-1'), label: 'worker' },
      false,
      { archiveThread: row.archiveThread, refreshProjection: row.refreshProjection, feedback: row.feedback, t },
    )
    expect(host.hooks.feedback.getSnapshot().dirty).toBeNull()
    expect(host.hooks.feedback.getSnapshot().toast)
      .toMatchObject({ text: 'Unable to archive thread worker: gone', tone: 'warning' })
  })
})

describe('Thread header', () => {
  it('registers a session-header entry that shares the roster\'s Thread actions', async () => {
    const { ctx, face } = await fullBench(PROJECT)
    const entry = ctx.slots.entries('conversation.session.header.actions')
      .find(candidate => candidate.component === ThreadHeaderAction)!
    expect(entry.options.id).toBe('thread-header')
    const actions = threadActionsInjected(entry.inject)
    await actions.stopThread(sid('project'), tid('thread-1'))
    expect(face.actionCalls).toEqual([
      { method: 'interruptByUser', args: ['thread-1'] },
    ])
  })
})

describe('Project token ledger', () => {
  /** The ledger entry as the slot registry holds it. */
  function ledgerEntry(ctx: Context) {
    return ctx.slots.entries('conversation.session.header.actions')
      .find(candidate => candidate.component === ProjectTokenUsage)!
  }

  it('registers beside the roster, in the same header band, in its own locale', async () => {
    const { ctx } = await fullBench(PROJECT)
    const entry = ledgerEntry(ctx)
    expect(entry.options.id).toBe('project-tokens')
    expect(entry.locale).toBe('threads')
    // Directly after the roster (-25) and ahead of Team navigation (-20): the
    // ledger counts exactly the Threads the roster beside it lists.
    expect(entry.options.order).toBe(-24)
  })

  it('is handed the same configured Project presets the roster recognizes with', async () => {
    const { ctx } = await fullBench(PROJECT, ['team', 'project'])
    const injected = tokensInjected(ledgerEntry(ctx).inject)
    expect(injected.projectAgentPresets).toEqual(['team', 'project'])
  })
})

describe('New Project footer action', () => {
  function newProjectEntry(ctx: Context) {
    return ctx.slots.entries('sidebar.footer.action')
      .find(candidate => candidate.component === NewProjectFooterAction)!
  }
  function startProjectOf(ctx: Context): NewProjectInjected['startProject'] {
    return newProjectInjected(newProjectEntry(ctx).inject).startProject
  }

  it('registers in the sidebar footer, not in a Workspace row or a Session menu', async () => {
    const { ctx } = await fullBench(PROJECT, ['project'])
    const entry = newProjectEntry(ctx)
    expect(entry.options.id).toBe('new-project')
    expect(entry.locale).toBe('threads')
    for (const key of ['sidebar.workspaces.session.menu.item'] as const) {
      expect(ctx.slots.entries(key).some(candidate => candidate.component === NewProjectFooterAction)).toBe(false)
    }
  })

  it('creates the Session, selects the preset before the first turn, then opens it', async () => {
    const { ctx, face } = await fullBench(PROJECT, ['project'])
    await expect(startProjectOf(ctx)('ws/1' as WorkspaceId)).resolves.toEqual({ ok: true })
    expect(face.actionCalls).toEqual([
      { method: 'create', args: [{ workspaceId: 'ws/1' }] },
      { method: 'select', args: ['new-project', 'project'] },
      { method: 'openSession', args: [sid('new-project')] },
    ])
  })

  it('reports a creation that failed with a non-Error reason', async () => {
    const face = sessionsWith(PROJECT)
    // A Host rejection is not guaranteed to be an Error; the outcome must carry whatever it was.
    // oxlint-disable-next-line prefer-promise-reject-errors
    face.create = () => Promise.reject('pipe closed')
    const { ctx } = await fullBench(PROJECT, ['project'], {}, face)
    await expect(startProjectOf(ctx)('ws/1' as WorkspaceId))
      .resolves.toEqual({ ok: false, reason: 'create-failed', message: 'pipe closed' })
  })

  it('reports a missing Project preset without creating anything', async () => {
    const { ctx, face } = await fullBench(PROJECT, [])
    await expect(startProjectOf(ctx)('ws/1' as WorkspaceId)).resolves.toEqual({ ok: false, reason: 'unconfigured' })
    expect(face.actionCalls).toEqual([])
  })

  it('reports a refused creation without selecting or opening', async () => {
    const face = sessionsWith(PROJECT)
    face.create = () => Promise.reject(new Error('session create failed'))
    const { ctx } = await fullBench(PROJECT, ['project'], {}, face)
    await expect(startProjectOf(ctx)('ws/1' as WorkspaceId))
      .resolves.toEqual({ ok: false, reason: 'create-failed', message: 'session create failed' })
    expect(face.actionCalls).toEqual([])
  })

  it.each([
    ['agent-preset/not-found', { ok: false, reason: 'preset-not-found', preset: 'project' }],
    ['agent-preset/locked', { ok: false, reason: 'preset-locked', preset: 'project' }],
    ['agent-preset/invalid', { ok: false, reason: 'preset-failed', message: 'refused' }],
  ])('does not open the Session when preset selection fails with %s', async (code, expected) => {
    const { ctx, face } = await fullBench(PROJECT, ['project'], {
      select: () => Promise.resolve({ ok: false, error: { code, message: 'refused' } }),
    })
    await expect(startProjectOf(ctx)('ws/1' as WorkspaceId)).resolves.toEqual(expected)
    expect(face.actionCalls.map(call => call.method)).toEqual(['create', 'select'])
  })
})

describe('Continue as Project session menu row', () => {
  /** The menu entry as the slot registry holds it. */
  function continueEntry(ctx: Context) {
    return ctx.slots.entries('sidebar.workspaces.session.menu.item')
      .find(candidate => candidate.component === ContinueAsProjectMenuItem)!
  }
  function continueAsProjectOf(ctx: Context): ContinueAsProjectInjected['continueAsProject'] {
    return continueAsProjectInjected(continueEntry(ctx).inject).continueAsProject
  }

  it('registers in the Session menu after the fork row, in its own locale', async () => {
    const { ctx } = await fullBench(PROJECT, ['project'])
    const entry = continueEntry(ctx)
    expect(entry.options.id).toBe('continue-as-project')
    expect(entry.locale).toBe('threads')
    // After the built-in fork row (ui-workspace registers it at 300) and
    // before the session-id row (450): the same verb as a fork, aimed at a
    // Project composition.
    expect(entry.options.order).toBe(350)
  })

  it('forks the Session under the configured Project preset and opens the child', async () => {
    const { ctx, face } = await fullBench(PROJECT, ['project'])
    await expect(continueAsProjectOf(ctx)(sid('project'), 'project')).resolves.toEqual({ ok: true })
    expect(face.actionCalls).toEqual([
      { method: 'forkSession', args: [sid('project'), { agentPreset: 'project' }] },
      { method: 'openSession', args: [sid('project-child')] },
    ])
  })

  it('is handed the same configured Project presets the roster recognizes with', async () => {
    const { ctx } = await fullBench(PROJECT, ['team', 'project'])
    const injected = continueAsProjectInjected(continueEntry(ctx).inject)
    expect(injected.projectAgentPresets).toEqual(['team', 'project'])
  })

  it('reports an absent preset without forking', async () => {
    const { ctx, face } = await fullBench(PROJECT, [])
    await expect(continueAsProjectOf(ctx)(sid('project'), 'project'))
      .resolves.toEqual({ ok: false, reason: 'unconfigured' })
    expect(face.actionCalls).toEqual([])
  })

  it.each([
    ['agent-preset/not-found', { ok: false, reason: 'preset-not-found', preset: 'project' }],
    ['agent-preset/invalid', { ok: false, reason: 'preset-not-found', preset: 'project' }],
  ])('maps a refused preset %s without opening anything', async (code, expected) => {
    const face = sessionsWith(PROJECT)
    const rejection: Error & { rpcError: { code: string } } = Object.assign(new Error('refused'), { rpcError: { code } })
    face.forkSession = () => {
      face.actionCalls.push({ method: 'forkSession', args: [sid('project'), undefined] })
      return Promise.reject(rejection)
    }
    const { ctx } = await fullBench(PROJECT, ['project'], {}, face)
    await expect(continueAsProjectOf(ctx)(sid('project'), 'project')).resolves.toEqual(expected)
    expect(face.actionCalls.map(call => call.method)).toEqual(['forkSession'])
  })

  it('reports a failed fork with its message and opens nothing', async () => {
    const face = sessionsWith(PROJECT)
    face.forkSession = () => {
      face.actionCalls.push({ method: 'forkSession', args: [sid('project'), undefined] })
      return Promise.reject(new Error('pipe closed'))
    }
    const { ctx } = await fullBench(PROJECT, ['project'], {}, face)
    await expect(continueAsProjectOf(ctx)(sid('project'), 'project'))
      .resolves.toEqual({ ok: false, reason: 'fork-failed', message: 'pipe closed' })
    expect(face.actionCalls.map(call => call.method)).toEqual(['forkSession'])
  })

  it('reports a fork that failed with a non-Error reason', async () => {
    const face = sessionsWith(PROJECT)
    face.forkSession = () => {
      face.actionCalls.push({ method: 'forkSession', args: [sid('project'), undefined] })
      // A Host rejection is not guaranteed to be an Error; the outcome must carry whatever it was.
      // oxlint-disable-next-line prefer-promise-reject-errors
      return Promise.reject('pipe closed')
    }
    const { ctx } = await fullBench(PROJECT, ['project'], {}, face)
    await expect(continueAsProjectOf(ctx)(sid('project'), 'project'))
      .resolves.toEqual({ ok: false, reason: 'fork-failed', message: 'pipe closed' })
    expect(face.actionCalls.map(call => call.method)).toEqual(['forkSession'])
  })
})
