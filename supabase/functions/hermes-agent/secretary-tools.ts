// deno-lint-ignore-file no-explicit-any
/**
 * Secretary tool execution against the teacher's own workspace tables.
 * Reads run with the linked teacher's RLS-scoped client; writes run only
 * after approval, with the APPROVING teacher's own session client.
 */
import { NotFoundError } from '../_shared/agent-context.ts'
import {
  bangkokToday,
  calendarResult,
  kanbanResult,
  listTasksResult,
  normalizeRange,
  normalizeSearch,
  searchNotesResult,
  type NoteRow,
  type TaskRow,
  type TaskStatus,
} from '../_shared/hermes/secretary.ts'

const TASK_COLUMNS = 'id, title, description, status, priority, due_date, start_date, category, important, urgent, sort_order, completed_at, updated_at'
const MAX_ROWS = 2000

async function loadTasks(client: any): Promise<TaskRow[]> {
  const { data, error } = await client.from('workspace_tasks').select(TASK_COLUMNS).order('due_date', { ascending: true, nullsFirst: false }).limit(MAX_ROWS)
  if (error) throw error
  return (data ?? []) as TaskRow[]
}

export async function runSecretaryRead(client: any, tool: string, args: Record<string, unknown>) {
  const today = bangkokToday()
  switch (tool) {
    case 'list_my_tasks':
      return listTasksResult(await loadTasks(client), args, today)
    case 'list_calendar_events':
      return calendarResult(await loadTasks(client), normalizeRange(args), today)
    case 'list_kanban_cards':
      return kanbanResult(await loadTasks(client), args.status as TaskStatus | undefined, today)
    case 'search_notes': {
      const q = normalizeSearch(args)
      const { data, error } = await client.from('workspace_notes').select('id, title, body, category, tags, pinned, archived_at, updated_at').order('updated_at', { ascending: false }).limit(MAX_ROWS)
      if (error) throw error
      return searchNotesResult((data ?? []) as NoteRow[], q)
    }
  }
  throw new Error(`not a secretary read tool: ${tool}`)
}

async function topOrder(client: any, status: TaskStatus, edge: 'top' | 'bottom'): Promise<number> {
  const { data, error } = await client
    .from('workspace_tasks')
    .select('sort_order')
    .eq('status', status)
    .order('sort_order', { ascending: edge === 'top' })
    .limit(1)
  if (error) throw error
  const current = data?.[0]?.sort_order
  if (current === undefined || current === null) return 0
  return edge === 'top' ? Number(current) - 1024 : Number(current) + 1024
}

/**
 * Executes an approved secretary write. A created row uses the request id
 * as its primary key, so even a repeated execution could never create a
 * second record (the database would refuse the duplicate key).
 */
export async function runSecretaryWrite(client: any, tool: string, args: Record<string, any>, requestId: string) {
  switch (tool) {
    case 'create_personal_task':
    case 'create_calendar_event': {
      const row = {
        id: requestId,
        title: args.title,
        description: args.description ?? '',
        due_date: args.dueDate ?? null,
        start_date: args.startDate ?? null,
        priority: args.priority ?? 'medium',
        category: args.category ?? null,
        important: Boolean(args.important),
        urgent: Boolean(args.urgent),
        status: 'todo',
        sort_order: await topOrder(client, 'todo', 'top'),
      }
      const { data, error } = await client.from('workspace_tasks').insert(row).select('id, title, due_date').single()
      if (error) throw error
      return { taskId: data.id, title: data.title, dueDate: data.due_date }
    }
    case 'create_note': {
      const { data, error } = await client
        .from('workspace_notes')
        .insert({ id: requestId, title: args.title ?? '', body: args.body, category: args.category ?? null, tags: args.tags ?? [] })
        .select('id, title')
        .single()
      if (error) throw error
      return { noteId: data.id, title: data.title }
    }
    case 'update_task_status':
    case 'move_kanban_card': {
      const to = (tool === 'update_task_status' ? args.status : args.toStatus) as TaskStatus
      const sortOrder = await topOrder(client, to, args.position === 'bottom' ? 'bottom' : 'top')
      const { data, error } = await client.from('workspace_tasks').update({ status: to, sort_order: sortOrder }).eq('id', args.taskId).select('id, title, status').maybeSingle()
      if (error) throw error
      if (!data) throw new NotFoundError('ไม่พบงานนี้แล้ว (อาจถูกลบไปก่อนอนุมัติ)')
      return { taskId: data.id, title: data.title, status: data.status }
    }
  }
  throw new Error(`not a secretary write tool: ${tool}`)
}
