import { useEffect, useState } from 'react';
import { CalendarClock, Flag, Mail, Star } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { MailConversation } from '../../shared/conversations';
import type { UnifiedConversationItem } from './mail-common';

export type InboxFilter = 'all' | 'unread' | 'starred' | 'important' | 'due';
export type InboxGroup = 'starred' | 'unread' | 'other';

const groupPriority: Record<InboxGroup, number> = { starred: 0, unread: 1, other: 2 };
const filterStorageKey = 'emzero:inbox-filter';

function storedFilter(): InboxFilter {
  const value = window.localStorage.getItem(filterStorageKey);
  return value === 'unread' || value === 'starred' || value === 'important' || value === 'due' ? value : 'all';
}

function hasUnread(conversation: MailConversation, folderPath: string): boolean {
  return conversation.messages.some(
    (message) => message.folderPath === folderPath && message.unread,
  );
}

function hasStarred(conversation: MailConversation, folderPath: string): boolean {
  return conversation.messages.some(
    (message) => message.folderPath === folderPath && message.flagged,
  );
}

/** Earliest due date among the conversation's important messages in this folder, if any. */
function earliestDueDate(conversation: MailConversation, folderPath: string): string | null {
  let earliest: string | null = null;
  for (const message of conversation.messages) {
    if (message.folderPath !== folderPath || !message.important || !message.dueDate) continue;
    if (earliest === null || message.dueDate < earliest) earliest = message.dueDate;
  }
  return earliest;
}

function matchesFilter(conversation: MailConversation, folderPath: string, filter: InboxFilter): boolean {
  if (filter === 'unread') return hasUnread(conversation, folderPath);
  if (filter === 'starred') return hasStarred(conversation, folderPath);
  if (filter === 'important') return conversation.messages.some(
    (message) => message.folderPath === folderPath && message.important,
  );
  if (filter === 'due') return earliestDueDate(conversation, folderPath) !== null;
  return true;
}

/** Due-filter order: soonest (including overdue) first, then newest. */
function compareDue(
  left: MailConversation,
  leftFolder: string,
  right: MailConversation,
  rightFolder: string,
): number {
  const leftDue = earliestDueDate(left, leftFolder) ?? '';
  const rightDue = earliestDueDate(right, rightFolder) ?? '';
  if (leftDue !== rightDue) return leftDue < rightDue ? -1 : 1;
  return conversationTime(right) - conversationTime(left);
}

function conversationTime(conversation: MailConversation): number {
  const latest = conversation.messages[0];
  const value = latest?.sentAt ?? latest?.receivedAt;
  const parsed = value ? new Date(value).getTime() : 0;
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function applyInboxView(
  conversations: MailConversation[],
  folderPath: string,
  filter: InboxFilter,
): MailConversation[] {
  const matching = conversations.filter((conversation) => matchesFilter(conversation, folderPath, filter));
  if (filter === 'due') {
    return matching.sort((left, right) => compareDue(left, folderPath, right, folderPath));
  }
  return matching.sort((left, right) => conversationTime(right) - conversationTime(left));
}

export function applyUnifiedInboxView(
  items: UnifiedConversationItem[],
  filter: InboxFilter,
): UnifiedConversationItem[] {
  const matching = items.filter((item) =>
    matchesFilter(item.conversation, item.selection.folder.path, filter),
  );
  if (filter === 'due') {
    return matching.sort((left, right) =>
      compareDue(left.conversation, left.selection.folder.path, right.conversation, right.selection.folder.path),
    );
  }
  return matching.sort((left, right) => conversationTime(right.conversation) - conversationTime(left.conversation));
}

export function inboxGroup(conversation: MailConversation, folderPath: string): InboxGroup {
  if (hasStarred(conversation, folderPath)) return 'starred';
  if (hasUnread(conversation, folderPath)) return 'unread';
  return 'other';
}

/** Stable-sorts items into Starred, Unread, then other mail, keeping each group's order. */
export function sortByInboxGroup<T>(items: readonly T[], groupOf: (item: T) => InboxGroup): T[] {
  return items
    .map((item, index) => ({ item, index, priority: groupPriority[groupOf(item)] }))
    .sort((left, right) => left.priority - right.priority || left.index - right.index)
    .map(({ item }) => item);
}

export function countByInboxGroup<T>(
  items: readonly T[],
  groupOf: (item: T) => InboxGroup,
): ReadonlyMap<InboxGroup, number> {
  const counts = new Map<InboxGroup, number>();
  for (const item of items) {
    const group = groupOf(item);
    counts.set(group, (counts.get(group) ?? 0) + 1);
  }
  return counts;
}

const collapsedStorageKey = 'emzero:collapsed-inbox-groups';

function storedCollapsedGroups(): ReadonlySet<InboxGroup> {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(collapsedStorageKey) ?? '[]');
    return new Set(
      Array.isArray(value)
        ? value.filter((group): group is InboxGroup => group === 'starred' || group === 'unread' || group === 'other')
        : [],
    );
  } catch {
    return new Set();
  }
}

/** Persisted set of inbox sections the user has collapsed, shared by account and unified inboxes. */
export function useCollapsedInboxGroups() {
  const [collapsed, setCollapsed] = useState<ReadonlySet<InboxGroup>>(storedCollapsedGroups);

  useEffect(() => {
    try {
      window.localStorage.setItem(collapsedStorageKey, JSON.stringify([...collapsed]));
    } catch {
      // Collapsing still works for this session without storage.
    }
  }, [collapsed]);

  const toggle = (group: InboxGroup) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });

  return { collapsed, toggle };
}

const groupedKey = 'emzero:group-inbox';

export function useInboxViewOptions() {
  const [grouped, setGrouped] = useState(() => window.localStorage.getItem(groupedKey) === 'true');
  useEffect(() => window.localStorage.setItem(groupedKey, String(grouped)), [grouped]);
  const [filter, setFilter] = useState<InboxFilter>(storedFilter);

  useEffect(() => window.localStorage.setItem(filterStorageKey, filter), [filter]);

  return { filter, setFilter, grouped, setGrouped };
}

const quickFilters = [
  { key: 'unread', label: 'Unread', icon: Mail },
  { key: 'starred', label: 'Starred', icon: Star },
  { key: 'important', label: 'Important', icon: Flag },
  { key: 'due', label: 'Due', icon: CalendarClock },
] as const;

export function countInboxFilters<T>(
  items: readonly T[],
  conversationOf: (item: T) => MailConversation,
  folderOf: (item: T) => string,
) {
  const counts = { unread: 0, starred: 0, important: 0, due: 0 };
  for (const item of items) {
    const conversation = conversationOf(item);
    const folder = folderOf(item);
    for (const { key } of quickFilters) {
      if (matchesFilter(conversation, folder, key)) counts[key]++;
    }
  }
  return counts;
}

export function InboxFilters({
  filter,
  counts,
  onChange,
}: {
  filter: InboxFilter;
  counts: ReturnType<typeof countInboxFilters>;
  onChange: (filter: InboxFilter) => void;
}) {
  return (
    <div role="group" aria-label="Filter inbox" className="flex shrink-0 items-center gap-1 bg-accent/55 px-3 py-1.5 lg:px-4">
      {quickFilters.map(({ key, label, icon: Icon }) => {
        const active = filter === key;
        return (
          <button key={key} type="button" aria-pressed={active}
            aria-label={`${label} (${counts[key]})`}
            title={active ? 'Show all mail' : `Show ${label.toLowerCase()} only`}
            className={cn(
              'flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
              active
                ? 'bg-card text-primary shadow-sm ring-1 ring-inset ring-primary/25'
                : 'text-muted-foreground hover:bg-card/80 hover:text-foreground',
            )}
            onClick={() => onChange(active ? 'all' : key)}>
            <Icon className={cn('size-3.5', key === 'starred' && 'fill-starred text-starred', key === 'important' && 'text-danger')} />
            <span className={cn(!active && 'hidden @lg:inline')}>{label}</span>
            <span className="tabular-nums">{counts[key]}</span>
          </button>
        );
      })}
    </div>
  );
}

export function InboxViewOptions({
  grouped,
  onGroupedChange,
}: {
  grouped: boolean;
  onGroupedChange: (grouped: boolean) => void;
}) {
  return (
    <label className="mt-1 flex w-full cursor-pointer items-center gap-2 border-t border-border px-1 pt-3 text-xs">
      <input type="checkbox" className="accent-primary" checked={grouped}
        onChange={(event) => onGroupedChange(event.target.checked)} />
      Group starred and unread
    </label>
  );
}
