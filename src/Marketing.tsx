import { useEffect, useRef, useState } from "react";
import {
  Plus,
  RefreshCw,
  X,
  Paperclip,
  ExternalLink,
  ChevronDown,
  CalendarDays,
} from "lucide-react";
import { isDeveloper, isDemo } from "./store";
import {
  emptyMarketing,
  marketingRoute,
  marketingStatuses,
  MarketingTask,
  MarketingStatus,
  marketingDueDate,
  marketingDueLabel,
} from "./marketing-domain";
import * as api from "./marketing-store";
import WorkspaceComments from "./WorkspaceComments";
import "./marketing.css";
const date = (s: string) =>
  new Date(s).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" });
function go(path = "") {
  location.hash = "/marketing" + (path ? "/" + path : "");
}
function StatusFilter({
  value,
  onChange,
}: {
  value: MarketingStatus[];
  onChange: (statuses: MarketingStatus[]) => void;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !menu.current?.contains(event.target))
        menu.current?.removeAttribute("open");
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && menu.current?.open) {
        menu.current.removeAttribute("open");
        menu.current.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  return (
    <details className="mk-status-filter" ref={menu}>
      <summary aria-label="Статусы задач">
        <span>{value.length ? `Статусы: ${value.length}` : "Все статусы"}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <div
        className="mk-status-options"
        role="group"
        aria-label="Выбор статусов"
      >
        <button
          type="button"
          onClick={() => onChange([])}
          disabled={!value.length}
        >
          Все статусы
        </button>
        {Object.entries(marketingStatuses).map(([id, name]) => (
          <label key={id}>
            <input
              className="mk-check"
              type="checkbox"
              checked={value.includes(id as MarketingStatus)}
              onChange={(e) =>
                onChange(
                  e.target.checked
                    ? [...value, id as MarketingStatus]
                    : value.filter((status) => status !== id),
                )
              }
            />
            {name}
          </label>
        ))}
      </div>
    </details>
  );
}
export default function Marketing() {
  const [data, setData] = useState(emptyMarketing),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [savedMessage, setSavedMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState<MarketingStatus[]>([]),
    [hideCompleted, setHideCompleted] = useState(false),
    [person, setPerson] = useState(""),
    [view, setView] = useState("tree"),
    [route, setRoute] = useState(() => marketingRoute(location.hash)),
    [draft, setDraft] = useState<MarketingTask | null>(null),
    [sources, setSources] = useState<any[] | null>(null),
    [files, setFiles] = useState<any[]>([]),
    [link, setLink] = useState("");
  const dialog = useRef<HTMLDialogElement>(null),
    titleInput = useRef<HTMLInputElement>(null),
    calendar = useRef<HTMLInputElement>(null),
    mounted = useRef(true);
  const reload = async () => {
    setLoading(true);
    try {
      const next = await api.loadMarketing();
      if (mounted.current) {
        setData(next);
        setError("");
      }
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    } finally {
      if (mounted.current) setLoading(false);
    }
  };
  useEffect(() => {
    mounted.current = true;
    void reload();
    const change = () => setRoute(marketingRoute(location.hash));
    window.addEventListener("hashchange", change);
    return () => {
      mounted.current = false;
      window.removeEventListener("hashchange", change);
    };
  }, []);
  useEffect(() => {
    if (route.task) {
      const task = data.tasks.find((t) => t.id === route.task);
      if (task) setDraft({ ...task, assignees: [...task.assignees] });
    } else setDraft(null);
  }, [route.task, data.tasks]);
  useEffect(() => {
    setSources(null);
    setFiles([]);
    setLink("");
    setSavedMessage("");
    if (draft) {
      dialog.current?.showModal();
      titleInput.current?.focus();
      if (draft.version > 0) {
        let active = true;
        void api
          .attachments(draft.id)
          .then((f) => {
            if (active) setFiles(f);
          })
          .catch((e) => {
            if (active) setError((e as Error).message);
          });
        return () => {
          active = false;
        };
      }
    } else dialog.current?.close();
  }, [draft?.id]);
  const close = () => {
    setDraft(null);
    setSources(null);
    go(
      route.direction ? "direction/" + encodeURIComponent(route.direction) : "",
    );
  };
  async function act(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function change(t: MarketingTask, patch: Record<string, unknown>) {
    const saved = await api.saveTask(t, patch);
    if (!mounted.current) return;
    setData((d) => ({
      ...d,
      tasks: d.tasks.some((x) => x.id === saved.id)
        ? d.tasks.map((x) => (x.id === saved.id ? saved : x))
        : [...d.tasks, saved],
    }));
  }
  const projectById = Object.fromEntries(data.projects.map((p) => [p.id, p])),
    directionById = Object.fromEntries(data.directions.map((d) => [d.id, d]));
  const names = (t: MarketingTask) =>
    t.assignees
      .map((id) => data.people.find((p) => p.id === id)?.name)
      .filter(Boolean)
      .join(", ");
  const path = (t: MarketingTask) => {
    const p = projectById[t.parent_id];
    return p ? `${directionById[p.parent_id]?.title} / ${p.title}` : "";
  };
  const list = data.tasks.filter(
    (t) =>
      (!route.direction ||
        projectById[t.parent_id]?.parent_id === route.direction) &&
      (!filter.length || filter.includes(t.status)) &&
      (!hideCompleted || view === "completed" || t.status !== "done") &&
      (!person || t.assignees.includes(person)) &&
      (view !== "completed" || t.status === "done") &&
      (!search ||
        [t.id, t.title, t.description, names(t), path(t)]
          .join(" ")
          .toLowerCase()
          .includes(search.toLowerCase())),
  );
  function checkbox(t: MarketingTask) {
    return (
      <input
        className="mk-check"
        type="checkbox"
        checked={t.status === "done"}
        disabled={busy || !navigator.onLine}
        aria-label={`Выполнено: ${t.title}`}
        onChange={(e) =>
          void act(() => change(t, { completed: e.target.checked }))
        }
      />
    );
  }
  function row(t: MarketingTask) {
    return (
      <div className="mk-row" key={t.id}>
        {checkbox(t)}
        <button
          className="mk-task-title"
          onClick={() => go("task/" + encodeURIComponent(t.id))}
        >
          <small>{t.id}</small>
          {t.title}
        </button>
        <span className="mk-assignees">{names(t) || "Не назначен"}</span>
        <span className={"mk-status " + t.status}>
          {marketingStatuses[t.status]}
        </span>
      </div>
    );
  }
  const download = () => {
    const q = (v: unknown) => {
        const text = String(v ?? "");
        return (
          '"' +
          (/^[=+@\-\t\r]/.test(text) ? "'" : "") +
          text.replaceAll('"', '""') +
          '"'
        );
      },
      content =
        "\ufeff" +
        [
          [
            "ID",
            "Направление и ветка",
            "Задача",
            "Статус",
            "Исполнители",
            "Срок",
            "Описание",
          ],
          ...list.map((t) => [
            t.id,
            path(t),
            t.title,
            marketingStatuses[t.status],
            names(t),
            t.due,
            t.description,
          ]),
        ]
          .map((r) => r.map(q).join(";"))
          .join("\r\n"),
      url = URL.createObjectURL(
        new Blob([content], { type: "text/csv;charset=utf-8" }),
      ),
      a = document.createElement("a");
    a.href = url;
    a.download = "Маркетинг.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  return (
    <section className="marketing">
      <div className="mk-heading">
        <div>
          <h1>
            {route.direction
              ? directionById[route.direction]?.title || "Маркетинг"
              : "Маркетинг"}
          </h1>
          {data.synced_at && (
            <p>
              Синхронизация:{" "}
              {new Date(data.synced_at).toLocaleString("ru-RU", {
                timeZone: "Europe/Moscow",
                day: "2-digit",
                month: "2-digit",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </p>
          )}
        </div>
        <div className="mk-actions">
          <button className="secondary" onClick={download}>
            Скачать CSV
          </button>
          <button
            className="icon-button"
            aria-label="Обновить доску"
            onClick={() => void reload()}
            disabled={loading}
          >
            <RefreshCw size={17} />
          </button>
          <button
            className="primary"
            disabled={!data.projects.length || busy || !navigator.onLine}
            onClick={() =>
              setDraft({
                id: crypto.randomUUID(),
                title: "",
                parent_id:
                  data.projects.find((p) => p.parent_id === route.direction)
                    ?.id || data.projects[0].id,
                status: "todo",
                last_open_status: "todo",
                description: "",
                due: null,
                assignees: [],
                events: [],
                version: 0,
              })
            }
          >
            <Plus size={17} />
            Новая задача
          </button>
        </div>
      </div>
      {error && (
        <div className="banner error" role="alert">
          {error}
          <button
            className="icon-button"
            onClick={() => setError("")}
            aria-label="Закрыть ошибку"
          >
            <X size={16} />
          </button>
        </div>
      )}
      <div className="mk-layout">
        <nav className="mk-directions" aria-label="Направления маркетинга">
          <a href="#/marketing" className={!route.direction ? "active" : ""}>
            Все направления <small>{data.tasks.length}</small>
          </a>
          {data.directions.map((d) => (
            <a
              key={d.id}
              href={"#/marketing/direction/" + encodeURIComponent(d.id)}
              className={route.direction === d.id ? "active" : ""}
            >
              {d.title}
              <small>
                {
                  data.tasks.filter(
                    (t) => projectById[t.parent_id]?.parent_id === d.id,
                  ).length
                }
              </small>
            </a>
          ))}
        </nav>
        <div className="mk-content">
          <div className="mk-tabs">
            {[
              ["tree", "Ветки задач"],
              ["board", "Доска"],
              ["completed", "Выполненные"],
            ].map(([id, label]) => (
              <button
                key={id}
                className={view === id ? "active" : ""}
                onClick={() => setView(id)}
              >
                {label}
                {id === "completed"
                  ? " " + data.tasks.filter((t) => t.status === "done").length
                  : ""}
              </button>
            ))}
          </div>
          <div className="mk-filters">
            <input
              type="search"
              aria-label="Поиск задач"
              placeholder="Найти задачу"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <StatusFilter value={filter} onChange={setFilter} />
            <select
              aria-label="Исполнитель задач"
              value={person}
              onChange={(e) => setPerson(e.target.value)}
            >
              <option value="">Все исполнители</option>
              {data.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          {view !== "completed" && (
            <label className="mk-hide-completed">
              <input
                className="mk-check"
                type="checkbox"
                checked={hideCompleted}
                onChange={(e) => setHideCompleted(e.target.checked)}
              />
              Скрыть выполненные
            </label>
          )}
          {loading && !data.tasks.length ? (
            <p role="status">Загрузка задач…</p>
          ) : !list.length ? (
            <div className="mk-empty">
              {data.tasks.length ? "Задач не найдено" : "Задач пока нет"}
            </div>
          ) : view === "board" ? (
            <div className="mk-board">
              {Object.entries(marketingStatuses)
                .filter(
                  ([status]) =>
                    (!filter.length ||
                      filter.includes(status as MarketingStatus)) &&
                    (!hideCompleted || status !== "done"),
                )
                .map(([status, label]) => (
                  <section
                    className="mk-lane"
                    key={status}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const t = data.tasks.find(
                        (t) => t.id === e.dataTransfer.getData("text/plain"),
                      );
                      if (t) void act(() => change(t, { status }));
                    }}
                  >
                    <h3>
                      {label}{" "}
                      <small>
                        {list.filter((t) => t.status === status).length}
                      </small>
                    </h3>
                    {list
                      .filter((t) => t.status === status)
                      .map((t) => (
                        <article
                          className="mk-card"
                          key={t.id}
                          draggable={!busy}
                          onDragStart={(e) =>
                            e.dataTransfer.setData("text/plain", t.id)
                          }
                        >
                          <small>{path(t)}</small>
                          <div>
                            {checkbox(t)}
                            <button
                              className="mk-task-title"
                              onClick={() =>
                                go("task/" + encodeURIComponent(t.id))
                              }
                            >
                              {t.title}
                            </button>
                          </div>
                          <footer>
                            {t.id}
                            <span>{names(t)}</span>
                          </footer>
                        </article>
                      ))}
                  </section>
                ))}
            </div>
          ) : (
            data.directions.map((d, di) => {
              const inDirection = list.filter(
                (t) => projectById[t.parent_id]?.parent_id === d.id,
              );
              if (!inDirection.length) return null;
              return (
                <details
                  className="mk-direction"
                  key={d.id}
                  open={
                    !!route.direction ||
                    !!search ||
                    di === 0 ||
                    view === "completed"
                  }
                >
                  <summary>
                    <h2>{d.title}</h2>
                    <span>
                      {inDirection.filter((t) => t.status === "done").length} /{" "}
                      {inDirection.length}
                    </span>
                  </summary>
                  {data.projects
                    .filter((p) => p.parent_id === d.id)
                    .map((p, pi) => {
                      const ts = inDirection.filter(
                        (t) => t.parent_id === p.id,
                      );
                      return ts.length ? (
                        <details
                          className="mk-project"
                          key={p.id}
                          open={
                            !!route.direction ||
                            !!search ||
                            pi === 0 ||
                            view === "completed"
                          }
                        >
                          <summary>
                            {p.title}
                            <span>
                              {ts.filter((t) => t.status === "done").length} /{" "}
                              {ts.length}
                            </span>
                          </summary>
                          {ts.map(row)}
                        </details>
                      ) : null;
                    })}
                </details>
              );
            })
          )}
        </div>
      </div>
      {draft && (
        <dialog
          ref={dialog}
          className="mk-dialog"
          onCancel={(e) => {
            e.preventDefault();
            close();
          }}
        >
          <div className="modal-heading">
            <h2>{draft.version ? `Задача ${draft.id}` : "Новая задача"}</h2>
            <button
              className="icon-button"
              onClick={close}
              aria-label="Закрыть задачу"
            >
              <X size={20} />
            </button>
          </div>
          {error && (
            <p role="alert" className="error-text">
              {error}
            </p>
          )}
          <form
            onChange={() => setSavedMessage("")}
            onSubmit={(e) => {
              e.preventDefault();
              void act(async () => {
                await change(draft, {
                  title: draft.title,
                  description: draft.description,
                  parent_id: draft.parent_id,
                  due: marketingDueDate(
                    draft.due,
                    data.tasks.find((t) => t.id === draft.id)?.due,
                  ),
                  assignees: draft.assignees,
                  status: draft.status,
                });
                setSavedMessage("Изменения сохранены");
                if (!draft.version) close();
              });
            }}
          >
            <label>
              Название задачи
              <input
                ref={titleInput}
                type="text"
                value={draft.title}
                required
                maxLength={500}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              />
            </label>
            <div className="mk-fields">
              <label>
                Ветка
                <select
                  value={draft.parent_id}
                  onChange={(e) =>
                    setDraft({ ...draft, parent_id: e.target.value })
                  }
                >
                  {data.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {directionById[p.parent_id]?.title}: {p.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Статус
                <select
                  value={draft.status}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      status: e.target.value as MarketingStatus,
                    })
                  }
                >
                  {Object.entries(marketingStatuses).map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mk-fields">
              {[0, 1].map((slot) => (
                <label key={slot}>
                  {slot ? "Второй исполнитель" : "Исполнитель"}
                  <select
                    value={draft.assignees[slot] || ""}
                    onChange={(e) => {
                      const values = [...draft.assignees];
                      values[slot] = e.target.value;
                      setDraft({ ...draft, assignees: values.filter(Boolean) });
                    }}
                  >
                    <option value="">Не назначен</option>
                    {data.people.map((p) => (
                      <option
                        key={p.id}
                        value={p.id}
                        disabled={draft.assignees[1 - slot] === p.id}
                      >
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <div className="mk-due-field">
              <label htmlFor="marketing-due">Срок</label>
              <div className="mk-due-control">
                <input
                  id="marketing-due"
                  type="text"
                  inputMode="numeric"
                  placeholder="ДД.ММ.ГГГГ"
                  value={marketingDueLabel(draft.due)}
                  onChange={(e) =>
                    setDraft({ ...draft, due: e.target.value || null })
                  }
                />
                <input
                  ref={calendar}
                  type="date"
                  lang="ru"
                  tabIndex={-1}
                  aria-label="Дата в календаре"
                  className="mk-calendar-native"
                  onChange={(e) =>
                    setDraft({ ...draft, due: e.target.value || null })
                  }
                />
                <button
                  className="secondary mk-calendar-button"
                  type="button"
                  aria-label="Выбрать срок в календаре"
                  title="Выбрать срок в календаре"
                  onClick={() => {
                    const input = calendar.current;
                    if (!input) return;
                    try {
                      input.value = marketingDueDate(draft.due) || "";
                    } catch {
                      input.value = "";
                    }
                    if (typeof input.showPicker === "function")
                      input.showPicker();
                    else {
                      input.classList.add("mk-calendar-fallback");
                      input.focus();
                    }
                  }}
                >
                  <CalendarDays size={20} />
                </button>
              </div>
            </div>
            <label>
              Описание
              <textarea
                rows={4}
                maxLength={15000}
                value={draft.description}
                onChange={(e) =>
                  setDraft({ ...draft, description: e.target.value })
                }
              />
            </label>
            <button className="primary" disabled={busy || !navigator.onLine}>
              {busy ? "Сохранение…" : "Сохранить задачу"}
            </button>
            {savedMessage && (
              <p className="mk-save-message" role="status">
                {savedMessage}
              </p>
            )}
          </form>
          {draft.version > 0 && (
            <>
              <section className="mk-attachments">
                <h3>Файлы и ссылки</h3>
                {files.map((f) => (
                  <div key={f.id}>
                    {f.url ? (
                      <a href={f.url} target="_blank" rel="noopener noreferrer">
                        <ExternalLink size={14} />
                        {f.name}
                      </a>
                    ) : (
                      <button
                        onClick={() =>
                          void act(async () => {
                            const url = await api.fileUrl(f.storage_path);
                            const a = document.createElement("a");
                            a.href = url;
                            a.target = "_blank";
                            a.rel = "noopener noreferrer";
                            a.click();
                          })
                        }
                      >
                        <Paperclip size={14} />
                        {f.name}
                      </button>
                    )}
                  </div>
                ))}
                <label className="mk-upload">
                  Прикрепить файл
                  <input
                    type="file"
                    disabled={busy || isDemo}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file)
                        void act(async () => {
                          await api.uploadFile(draft.id, file);
                          setFiles(await api.attachments(draft.id));
                        });
                      e.target.value = "";
                    }}
                  />
                </label>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void act(async () => {
                      await api.addLink(draft.id, link);
                      setFiles(await api.attachments(draft.id));
                      setLink("");
                    });
                  }}
                >
                  <input
                    type="url"
                    placeholder="https://"
                    aria-label="Ссылка к задаче"
                    value={link}
                    onChange={(e) => setLink(e.target.value)}
                    required
                  />
                  <button className="secondary" disabled={busy || isDemo}>
                    Добавить ссылку
                  </button>
                </form>
              </section>
              <WorkspaceComments scope={"marketing:task:" + draft.id} />
              {draft.events.length > 0 && (
                <section className="mk-history">
                  <h3>История</h3>
                  {draft.events.map((e, i) => (
                    <p key={i}>
                      <time>{date(e.date)}</time>
                      {e.text}
                    </p>
                  ))}
                </section>
              )}
              {isDeveloper && (
                <div className="mk-developer">
                  <WorkspaceComments
                    hidden
                    scope={"marketing:task:" + draft.id}
                  />
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() =>
                      void act(async () =>
                        setSources(await api.loadTaskSources(draft.id)),
                      )
                    }
                  >
                    Исходные сообщения
                  </button>
                  {sources?.map((e, i) => (
                    <article key={i}>
                      <small>
                        {e.author} · {e.local_date} · {e.chat_title} · №
                        {e.message_id}
                      </small>
                      <p>{e.excerpt}</p>
                    </article>
                  ))}
                </div>
              )}
            </>
          )}
        </dialog>
      )}
    </section>
  );
}
