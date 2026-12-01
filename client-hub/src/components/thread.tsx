import { shortDate } from '@/lib/format';

export function Thread({
  comments,
  people,
  meId,
}: {
  comments: { id: string; author_id: string | null; body: string; created_at: string }[];
  people: Record<string, string>;
  meId: string;
}) {
  if (!comments.length) return <p className="text-sm text-graphite">No messages yet.</p>;
  return (
    <ul className="space-y-3">
      {comments.map((c) => {
        const mine = c.author_id === meId;
        return (
          <li key={c.id} className={`max-w-[85%] rounded-2xl px-4 py-3 ${mine ? 'ml-auto bg-accent text-white' : 'bg-panel'}`}>
            <p className="whitespace-pre-line text-[0.95rem]">{c.body}</p>
            <p className={`mt-1 text-xs ${mine ? 'text-white/75' : 'text-graphite'}`}>
              {mine ? 'You' : (people[c.author_id ?? ''] ?? 'Someone')} · {shortDate(c.created_at)}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
