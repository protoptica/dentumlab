import { supabase, currentLabId, isDemo } from "./store";
import {
  emptyMarketing,
  completionChange,
  MarketingData,
  MarketingTask,
} from "./marketing-domain";
const demoKey = "dentum-marketing-demo-v1";
export async function loadMarketing(): Promise<MarketingData> {
  if (isDemo) {
    try {
      return (
        JSON.parse(localStorage.getItem(demoKey) || "null") || emptyMarketing()
      );
    } catch {
      return emptyMarketing();
    }
  }
  const { data, error } = await supabase!.rpc("marketing_snapshot", {
    p_lab: currentLabId(),
  });
  if (error) throw error;
  return data;
}
export async function saveTask(
  t: MarketingTask,
  patch: Record<string, unknown>,
): Promise<MarketingTask> {
  if (isDemo) {
    const d = await loadMarketing();
    const next = {
      ...t,
      ...patch,
      ...("completed" in patch ? completionChange(t, !!patch.completed) : {}),
      version: t.version + 1,
    } as MarketingTask;
    const i = d.tasks.findIndex((x) => x.id === t.id);
    if (i < 0) d.tasks.push(next);
    else d.tasks[i] = next;
    localStorage.setItem(demoKey, JSON.stringify(d));
    return next;
  }
  const { data, error } = await supabase!.rpc("marketing_save_task", {
    p_lab: currentLabId(),
    p_id: t.id,
    p_version: t.version,
    p_patch: patch,
  });
  if (error) throw error;
  return data;
}
export async function loadTaskSources(taskId: string) {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("marketing_source")
    .select("payload")
    .eq("lab_id", currentLabId())
    .eq("task_id", taskId)
    .maybeSingle();
  if (error) throw error;
  return data?.payload || [];
}
export async function attachments(taskId: string) {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("marketing_attachment")
    .select("*")
    .eq("lab_id", currentLabId())
    .eq("task_id", taskId)
    .order("created_at");
  if (error) throw error;
  return data || [];
}
export async function addLink(taskId: string, url: string) {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:") throw Error("Укажите ссылку HTTPS");
  if (!supabase) throw Error("Вложения доступны после входа");
  const { error } = await supabase
    .from("marketing_attachment")
    .insert({ lab_id: currentLabId(), task_id: taskId, name: url, url });
  if (error) throw error;
}
export async function uploadFile(taskId: string, file: File) {
  if (!supabase) throw Error("Вложения доступны после входа");
  if (file.size > 20 * 1024 * 1024)
    throw Error("Размер файла не должен превышать 20 МБ");
  const name = file.name.replace(/[^\p{L}\p{N}._-]/gu, "_"),
    path = `${currentLabId()}/${taskId}/${crypto.randomUUID()}-${name}`;
  const { error } = await supabase.storage
    .from("marketing-files")
    .upload(path, file, { upsert: false });
  if (error) throw error;
  const added = await supabase
    .from("marketing_attachment")
    .insert({
      lab_id: currentLabId(),
      task_id: taskId,
      name: file.name,
      storage_path: path,
    });
  if (added.error)
    throw Error("Файл загружен, но не прикреплён. Повторите добавление.");
}
export async function fileUrl(path: string) {
  const { data, error } = await supabase!.storage
    .from("marketing-files")
    .createSignedUrl(path, 120);
  if (error) throw error;
  return data.signedUrl;
}
