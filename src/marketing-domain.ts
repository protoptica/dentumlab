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
