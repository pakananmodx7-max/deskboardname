// deno-lint-ignore-file no-explicit-any
/**
 * Who may use Hermes — decided on the SERVER, from the workers the owner
 * registered in the database (hermes_register_worker_for, SQL Editor only).
 *
 * A Hermes runtime acts with the identity of the ONE teacher it is linked
 * to. So the web assistant and the linking of a runtime are offered only to
 * a teacher who has a worker of their own:
 *
 *   queue a job        the teacher has an active worker bound to them
 *                      (or an unbound worker exists — test stacks only: its
 *                      runtime calls tools with the job's own token)
 *   link a runtime     while ANY bound worker exists the project is in
 *                      owner-only mode: only a teacher with a bound worker
 *                      may redeem a link code. With no bound worker at all
 *                      (before the assistant was installed) linking is as
 *                      it always was.
 *
 * Hiding a button is not this rule; this file is. Fails CLOSED once the
 * project is known to be in owner-only mode, and is skipped only where the
 * worker table does not exist (a project without migration 0038).
 */

export interface WorkerRow {
  user_id: string | null
}

export function mayQueueJob(workers: WorkerRow[], teacherId: string): boolean {
  return workers.some((w) => w.user_id === teacherId || w.user_id === null)
}

export function mayLinkRuntime(workers: WorkerRow[], teacherId: string): boolean {
  const bound = workers.filter((w) => w.user_id !== null)
  return bound.length === 0 || bound.some((w) => w.user_id === teacherId)
}

/** active workers, or null where the table does not exist (no migration 0038: nothing to enforce yet) */
export async function activeWorkers(admin: any): Promise<WorkerRow[] | null> {
  const { data, error } = await admin.from('hermes_workers').select('user_id').eq('status', 'active').limit(200)
  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205') return null
    throw error
  }
  return (data ?? []) as WorkerRow[]
}

/** the teacher a link code belongs to (null = no such code; the redeem itself then answers) */
export async function linkCodeTeacher(admin: any, codeHash: string): Promise<string | null> {
  const { data, error } = await admin.from('agent_link_codes').select('teacher_id').eq('code_hash', codeHash).maybeSingle()
  if (error) throw error
  return (data?.teacher_id as string | undefined) ?? null
}

export async function linkAllowed(admin: any, codeHash: string): Promise<boolean> {
  const teacherId = await linkCodeTeacher(admin, codeHash)
  if (!teacherId) return true
  const workers = await activeWorkers(admin)
  return workers === null || mayLinkRuntime(workers, teacherId)
}
