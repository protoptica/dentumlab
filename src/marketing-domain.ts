export const marketingStatuses = {
  todo: "Открыто",
  active: "В работе",
  waiting: "Ожидание",
  review: "На проверке",
  planned: "Запланировано",
  done: "Выполнено",
  cancelled: "Снято",
};
export type MarketingStatus = keyof typeof marketingStatuses;
export function marketingDueDate(
  value: string | null,
  original?: string | null,
): string | null {
  if (!value?.trim()) return null;
  if (value === original) return value;
  const text = value.trim();
  const manual = text.match(/^(\d{2})[. /](\d{2})[. /](\d{4}|\d{2})$/);
  const iso = manual
    ? `${manual[3].length === 2 ? "20" + manual[3] : manual[3]}-${manual[2]}-${manual[1]}`
    : text;
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const parsed = new Date(iso + "T00:00:00Z");
    if (
      !Number.isNaN(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === iso
    )
      return iso;
  }
  throw Error(
    "Укажите срок в формате ДД.ММ.ГГГГ или выберите дату в календаре",
  );
}
export function marketingDueLabel(value: string | null): string {
  return value?.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3.$2.$1") || "";
}
export type MarketingTask = {
  id: string;
  title: string;
  parent_id: string;
  status: MarketingStatus;
  last_open_status: Exclude<MarketingStatus, "done">;
  description: string;
  due: string | null;
  assignees: string[];
  events: { date: string; text: string }[];
  version: number;
};
export type MarketingData = {
  directions: { id: string; title: string }[];
  projects: { id: string; parent_id: string; title: string }[];
  people: { id: string; name: string }[];
  tasks: MarketingTask[];
  synced_at: string | null;
};
export const emptyMarketing = (): MarketingData => ({
  directions: [],
  projects: [],
  people: [],
  tasks: [],
  synced_at: null,
});
export function completionChange(
  task: MarketingTask,
  completed: boolean,
): Partial<MarketingTask> {
  if (completed)
    return {
      status: "done",
      last_open_status:
        task.status === "done" ? task.last_open_status : task.status,
    };
  return {
    status:
      task.status === "done" ? task.last_open_status || "todo" : task.status,
  };
}
export function marketingRoute(hash: string) {
  const parts = hash.replace(/^#\/?/, "").split("/");
  return {
    direction:
      parts[1] === "direction" ? decodeURIComponent(parts[2] || "") : "",
    task: parts[1] === "task" ? decodeURIComponent(parts[2] || "") : "",
  };
}
