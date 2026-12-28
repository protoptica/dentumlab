import { useEffect, useState } from "react";
import { supabase, currentLabId } from "./store";
type Comment = {
  id: string;
  body: string;
  author_name: string;
  created_at: string;
};
export default function WorkspaceComments({
  scope,
  hidden = false,
}: {
  scope: string;
  hidden?: boolean;
}) {
  const [items, setItems] = useState<Comment[]>([]),
    [text, setText] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    setItems([]);
    setError("");
    if (!supabase) return;
    let active = true;
    void supabase
      .from("workspace_comment")
      .select("id,body,author_name,created_at")
      .eq("lab_id", currentLabId())
      .eq("scope", scope)
      .eq("is_hidden", hidden)
      .order("created_at")
      .then(({ data, error }) => {
        if (active) {
          if (error) setError("Не удалось загрузить комментарии");
          else setItems(data || []);
        }
      });
    return () => {
      active = false;
    };
  }, [scope, hidden]);
  if (!supabase) return null;
  return (
    <section className="workspace-comments">
      <h3>{hidden ? "Скрытые комментарии" : "Комментарии"}</h3>
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
      {items.map((c) => (
        <article key={c.id}>
          <small>
            {c.author_name} · {new Date(c.created_at).toLocaleString("ru-RU")}
          </small>
          <p>{c.body}</p>
        </article>
      ))}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!text.trim() || busy) return;
          setBusy(true);
          setError("");
          try {
            const {
              data: { user },
            } = await supabase!.auth.getUser();
            if (!user) throw Error("Войдите заново");
            const { data, error } = await supabase!
              .from("workspace_comment")
              .insert({
                lab_id: currentLabId(),
                scope,
                is_hidden: hidden,
                body: text.trim(),
                author_id: user.id,
                author_name: user.email || "Пользователь",
              })
              .select("id,body,author_name,created_at")
              .single();
            if (error) throw error;
            setItems((x) => [...x, data]);
            setText("");
          } catch {
            setError("Не удалось отправить комментарий");
          } finally {
            setBusy(false);
          }
        }}
      >
        <textarea
          aria-label={hidden ? "Скрытый комментарий" : "Комментарий"}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={10000}
          required
          rows={3}
        />
        <button className="secondary" disabled={busy || !text.trim()}>
          Добавить комментарий
        </button>
      </form>
    </section>
  );
}
