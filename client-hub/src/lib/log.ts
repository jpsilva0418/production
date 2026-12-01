import type { Me } from './auth';

/** Appends to the activity log (append-only; admin inserts are allowed by RLS). */
export async function log(me: Me, clientId: string | null, action: string, detail: Record<string, unknown> = {}, visibleToClient = false) {
  await me.supabase.from('activity').insert({ client_id: clientId, actor_id: me.userId, action, detail, visible_to_client: visibleToClient });
}
