import WorkspaceComments from "./WorkspaceComments";
import AuditDetails from "./AuditDetails";
import CategorySelect from "./CategorySelect";
import { matchingMaterials } from "./material-matching";
import { displayVat, vatOptions } from "./vat";
import UserGuide from "./UserGuide";
import { applyDiscount, prepareDiscount, basePrice } from "./discount";
import { loginError } from "./auth-errors";
import AccountSettings from "./AccountSettings";
import React, { useEffect, useRef, useState, lazy, Suspense } from "react";
import { Session } from "@supabase/supabase-js";
import {
  LayoutDashboard,
  ReceiptText,
  Boxes,
  Building2,
  ScanLine,
  Settings,
  Plus,
  ArrowUpRight,
  ArrowDownToLine,
  Search,
  ChevronRight,
  ChevronLeft,
  Upload,
  Check,
  X,
  FileText,
  RefreshCw,
  LogOut,
  WifiOff,
  ArrowRight,
  Trash2,
  Clock,
  CheckCheck,
  SlidersHorizontal,
  ExternalLink,
  Leaf,
  BookOpen,
  ListTodo,
} from "lucide-react";
import {
  Data,
  Invoice,
  Material,
  Supplier,
  Line,
  Status,
  labels,
  money,
  total,
  uid,
  emptyData,
  cents,
  lineTotal,
  mayHaveSwappedQuantityAndPrice,
  csv,
} from "./domain";
import * as api from "./store";
const Marketing = lazy(() => import("./Marketing"));
type Page =
  | "overview"
  | "invoices"
  | "materials"
  | "suppliers"
  | "review"
  | "settings"
  | "guide"
  | "marketing";
const pages: { id: Page; label: string; icon: typeof Boxes }[] = [
  { id: "overview", label: "Обзор", icon: LayoutDashboard },
  { id: "invoices", label: "Счета", icon: ReceiptText },
  { id: "materials", label: "Материалы", icon: Boxes },
  { id: "suppliers", label: "Поставщики", icon: Building2 },
  { id: "review", label: "Проверка документов", icon: ScanLine },
  { id: "guide", label: "Инструкция", icon: BookOpen },
];
function pageFromHash(): Page {
  const value = location.hash.replace(/^#\/?/, "").split("/")[0];
  return [
    "overview",
    "invoices",
    "materials",
    "suppliers",
    "review",
    "settings",
    "guide",
    "marketing",
  ].includes(value)
    ? (value as Page)
    : "overview";
}
const formatDate = (s: string) =>
  new Date(s + "T12:00:00").toLocaleDateString("ru-RU", {
    day: "2-digit",
    month: "short",
  });
const pluralize = (count: number, one: string, few: string, many: string) => {
  const n = Math.abs(count) % 100;
  const last = n % 10;
  if (n > 10 && n < 20) return many;
  if (last > 1 && last < 5) return few;
  return last === 1 ? one : many;
};
const compactDecimal = (value: string) =>
  value.replace(/([.,]\d*?[1-9])0+$|[.,]0+$/, "$1");
const displayPack = (value: string) =>
  value.replace(/^(\d+(?:[.,]\d+)?)(?=\s|$)/, compactDecimal);
const today = () => new Date().toLocaleDateString("sv-SE");
const blankLine = (): Line => ({
  id: uid(),
  name: "",
  material_id: null,
  quantity: "1",
  unit: "шт.",
  unit_price: 0,
  total: 0,
  factor: "",
  category: "Без категории",
  page: 1,
});
const blankInvoice = (): Invoice => ({
  id: uid(),
  number: "",
  date: today(),
  supplier_id: "",
  status: "review",
  lines: [blankLine()],
  delivery: 0,
  discount: 0,
  vat: "Не указан",
  paid: 0,
  received: false,
  version: 0,
  seller: "",
  marketplace: "",
  note: "",
});
function Badge({ status }: { status: Status }) {
  return (
    <span className={"badge " + status}>
      <span />
      {labels[status]}
    </span>
  );
}
function download(text: string, name: string, type = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function Modal({
  title,
  close,
  children,
  wide = false,
  error,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
  wide?: boolean;
  error?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  useEffect(() => {
    if (error) ref.current?.scrollTo({ top: 0, behavior: "instant" });
  }, [error]);
  return (
    <dialog ref={ref} className={wide ? "wide" : ""} onCancel={close}>
      <div className="modal-top">
        <div className="modal-heading">
          <h2>{title}</h2>
          <button aria-label="Закрыть" className="icon-button" onClick={close}>
            <X size={20} />
          </button>
        </div>
        {error && (
          <div className="modal-error" role="alert">
            {error}
          </div>
        )}
      </div>
      {children}
    </dialog>
  );
}
function App() {
  const [data, setData] = useState<Data>(emptyData),
    [page, setPage] = useState<Page>(pageFromHash),
    [session, setSession] = useState<Session | null>(null),
    [ready, setReady] = useState(api.isDemo),
    [loading, setLoading] = useState(true),
    [online, setOnline] = useState(navigator.onLine),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [updateAvailable, setUpdateAvailable] = useState(false),
    [search, setSearch] = useState(""),
    [period, setPeriod] = useState("all"),
    [supplier, setSupplier] = useState(""),
    [category, setCategory] = useState(""),
    [status, setStatus] = useState(""),
    [queueStatus, setQueueStatus] = useState<Status | "">(""),
    [payment, setPayment] = useState(""),
    [receipt, setReceipt] = useState(""),
    [sort, setSort] = useState("date"),
    [editing, setEditing] = useState<Invoice | null>(null),
    [material, setMaterial] = useState<Material | null>(null),
    [showUpload, setShowUpload] = useState(false),
    [showSupplier, setShowSupplier] = useState(false),
    [busy, setBusy] = useState(false),
    [originalUrl, setOriginalUrl] = useState("");
  const [selectedInvoices, setSelectedInvoices] = useState<string[]>([]);
  const [invoicePage, setInvoicePage] = useState(1);
  const [originalLoading, setOriginalLoading] = useState(false);
  const [documentPreview, setDocumentPreview] = useState<{
    id: string;
    name: string;
  } | null>(null);
  useEffect(() => {
    let cancelled = false;
    setOriginalUrl("");
    const id = editing?.document_id || documentPreview?.id;
    if (!id) {
      setOriginalLoading(false);
      return;
    }
    setOriginalLoading(true);
    api
      .original(id)
      .then((url) => {
        if (!cancelled) setOriginalUrl(url);
      })
      .catch((e) => {
        if (!cancelled) setError(message(e));
      })
      .finally(() => {
        if (!cancelled) setOriginalLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [editing?.id, documentPreview?.id]);
  const currentUser = useRef(session?.user.id);
  currentUser.current = session?.user.id;
  const refresh = async () => {
    const who = currentUser.current;
    setLoading(true);
    try {
      const next = await api.load();
      if (who !== currentUser.current) return;
      setData(next);
      setError("");
    } catch (e) {
      const saved = await api.cache();
      if (who !== currentUser.current) return;
      if (saved) setData(saved);
      setError(
        saved
          ? "Обновление не удалось. Показана сохранённая копия."
          : message(e),
      );
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    const on = () => {
        setOnline(true);
        if (ready) void refresh();
      },
      off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, [ready]);
  useEffect(() => {
    if (!api.supabase) {
      void refresh();
      return;
    }
    api.supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: listener } = api.supabase.auth.onAuthStateChange(
      (event, s) => {
        if (event === "SIGNED_OUT") {
          void api.clearSessionCache();
          setData(emptyData());
          setReady(false);
        }
        setSession(s);
      },
    );
    return () => listener.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (api.isDemo) return;
    if (!session) {
      setReady(false);
      setLoading(false);
      setData(emptyData());
      return;
    }
    let active = true;
    api
      .initialize(session)
      .then(() => {
        if (active) {
          setReady(true);
          void refresh();
        }
      })
      .catch((e) => setError(message(e)));
    return () => {
      active = false;
    };
  }, [session?.user.id]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 4500);
    return () => clearTimeout(t);
  }, [notice]);
  function message(e: unknown) {
    return e instanceof Error
      ? e.message
      : typeof e === "object" && e && "message" in e
        ? String(e.message)
        : "Не удалось выполнить операцию";
  }
  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const navigate = (p: Page) => {
    if (location.hash !== "#/" + p) history.pushState(null, "", "#/" + p);
    setPage(p);
    setSearch("");
    setStatus("");
    setPayment("");
    setReceipt("");
    setCategory("");
    setSupplier("");
    setOriginalUrl("");
  };
  useEffect(() => {
    const change = () => {
      setPage(pageFromHash());
      setSearch("");
      setStatus("");
      setPayment("");
      setReceipt("");
      setCategory("");
      setSupplier("");
      setOriginalUrl("");
      setEditing(null);
    };
    if (!location.hash) history.replaceState(null, "", "#/" + pageFromHash());
    window.addEventListener("hashchange", change);
    window.addEventListener("popstate", change);
    return () => {
      window.removeEventListener("hashchange", change);
      window.removeEventListener("popstate", change);
    };
  }, []);
  useEffect(() => {
    const update = () => setUpdateAvailable(true);
    window.addEventListener("dentum-update", update);
    return () => window.removeEventListener("dentum-update", update);
  }, []);
  useEffect(() => {
    setInvoicePage(1);
  }, [search, period, supplier, category, status, payment, receipt, sort]);
  const pending =
    data.invoices.filter((i) => i.status === "review").length +
    data.documents.filter((d) => d.status === "error").length;
  const filteredDocuments = data.documents.filter(
    (d) => !queueStatus || d.status === queueStatus,
  );
  const categories = [
    ...new Set(
      data.materials
        .map((m) => m.category)
        .concat(data.invoices.flatMap((i) => i.lines.map((l) => l.category))),
    ),
  ].filter(Boolean);
  const start =
    period === "month"
      ? today().slice(0, 7) + "-01"
      : period === "quarter"
        ? new Date(
            new Date().getFullYear(),
            Math.floor(new Date().getMonth() / 3) * 3,
            1,
            12,
          ).toLocaleDateString("sv-SE")
        : period === "year"
          ? today().slice(0, 4) + "-01-01"
          : "";
  const filtered = data.invoices
    .filter(
      (i) =>
        (!start || (i.date >= start && i.date <= today())) &&
        (!supplier || i.supplier_id === supplier) &&
        (!category || i.lines.some((l) => l.category === category)) &&
        (!status || i.status === status) &&
        (page !== "invoices" ||
          !payment ||
          i.paid > 0 === (payment === "paid")) &&
        (page !== "invoices" ||
          !receipt ||
          i.received === (receipt === "received")) &&
        (!search ||
          [
            i.number,
            data.suppliers.find((s) => s.id === i.supplier_id)?.name,
            ...i.lines.map((l) => l.name),
          ]
            .join(" ")
            .toLowerCase()
            .includes(search.toLowerCase())),
    )
    .sort((a, b) =>
      sort === "sum" ? total(b) - total(a) : b.date.localeCompare(a.date),
    );
  const invoicePageSize = 50;
  const invoicePageCount = Math.ceil(filtered.length / invoicePageSize);
  const currentInvoicePage = Math.min(
    invoicePage,
    Math.max(1, invoicePageCount),
  );
  const pageInvoices = filtered.slice(
    (currentInvoicePage - 1) * invoicePageSize,
    currentInvoicePage * invoicePageSize,
  );
  const selectable = filtered.filter(
    (i) => !["archived", "declined"].includes(i.status),
  );
  const pageSelectable = pageInvoices.filter(
    (i) => !["archived", "declined"].includes(i.status),
  );
  const pageSelectedVisible = pageSelectable.filter((i) =>
    selectedInvoices.includes(i.id),
  );
  const selectedVisible = selectable.filter((i) =>
    selectedInvoices.includes(i.id),
  );
  const paginationItems: (number | "ellipsis")[] = [];
  if (invoicePageCount > 1) {
    const visiblePages = [
      ...new Set(
        [
          1,
          currentInvoicePage - 1,
          currentInvoicePage,
          currentInvoicePage + 1,
          invoicePageCount,
        ]
          .filter((number) => number >= 1 && number <= invoicePageCount)
          .sort((a, b) => a - b),
      ),
    ];
    visiblePages.forEach((number, index) => {
      if (index > 0 && number - visiblePages[index - 1] > 1)
        paginationItems.push("ellipsis");
      paginationItems.push(number);
    });
  }
  const markSelected = (field: "paid" | "received") =>
    void act(async () => {
      setData(
        await api.markInvoices(
          data,
          selectedVisible.map((i) => i.id),
          field,
        ),
      );
      setNotice("Отмечено счетов: " + selectedVisible.length);
    });
  const confirmed = filtered.filter((i) => i.status === "confirmed");
  const reviewCount = data.invoices.filter((i) => i.status === "review").length;
  const sum = confirmed.reduce((s, i) => s + total(i), 0),
    paid = confirmed.reduce((s, i) => s + i.paid, 0);
  const table = (rows: Invoice[]) =>
    rows.length ? (
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {page === "invoices" && (
                <th>
                  <input
                    type="checkbox"
                    aria-label="Выбрать все счета на этой странице"
                    disabled={busy || !pageSelectable.length}
                    checked={
                      !!pageSelectable.length &&
                      pageSelectedVisible.length === pageSelectable.length
                    }
                    onChange={(e) => {
                      const pageIds = pageSelectable.map((i) => i.id);
                      setSelectedInvoices((selected) =>
                        e.target.checked
                          ? [...new Set([...selected, ...pageIds])]
                          : selected.filter((id) => !pageIds.includes(id)),
                      );
                    }}
                  />
                </th>
              )}
              <th>Счёт / дата</th>
              <th>Поставщик</th>
              <th>Сумма</th>
              <th>Статус</th>
              <th>Оплата / получение</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((i) => (
              <tr
                key={i.id}
                onClick={() => {
                  setEditing(structuredClone(i));
                  setOriginalUrl("");
                }}
              >
                {page === "invoices" && (
                  <td onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      aria-label={"Выбрать счёт " + i.number}
                      disabled={
                        busy || ["archived", "declined"].includes(i.status)
                      }
                      checked={selectedInvoices.includes(i.id)}
                      onChange={(e) =>
                        setSelectedInvoices((ids) =>
                          e.target.checked
                            ? [...ids, i.id]
                            : ids.filter((id) => id !== i.id),
                        )
                      }
                    />
                  </td>
                )}
                <td>
                  <button
                    className="row-link"
                    onClick={() => setEditing(structuredClone(i))}
                  >
                    № {i.number}
                  </button>
                  <small>
                    {formatDate(i.date)} · {i.lines.length} поз.
                  </small>
                </td>
                <td>
                  <div className="supplier-cell">
                    <span className="supplier-avatar">
                      {data.suppliers
                        .find((s) => s.id === i.supplier_id)
                        ?.name.slice(0, 1) || "—"}
                    </span>
                    {data.suppliers.find((s) => s.id === i.supplier_id)?.name ||
                      "Не указан"}
                  </div>
                </td>
                <td className="numeric strong">{money(total(i))}</td>
                <td>
                  <Badge status={i.status} />
                </td>
                <td>
                  <span className="muted">
                    {i.paid >= total(i) && total(i) > 0
                      ? "Оплачен"
                      : i.paid
                        ? "Частично"
                        : "Не оплачен"}
                  </span>
                  <small>
                    {i.received ? "Товар получен" : "Ожидается товар"}
                  </small>
                </td>
                <td>
                  <ChevronRight size={16} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ) : (
      <div className="empty-inline">
        <Search size={26} />
        <h3>Счета не найдены</h3>
        <p>Измените фильтры или добавьте счёт.</p>
      </div>
    );
  const filters = (
    <div className="filters">
      <label className="search">
        <Search size={17} />
        <input
          aria-label="Поиск"
          placeholder={
            page === "materials"
              ? "Найти материал или артикул…"
              : "Найти счёт, поставщика, материал…"
          }
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      <select
        aria-label="Поставщик"
        value={supplier}
        onChange={(e) => setSupplier(e.target.value)}
      >
        <option value="">Все поставщики</option>
        {data.suppliers.map((s) => (
          <option value={s.id} key={s.id}>
            {s.name}
          </option>
        ))}
      </select>
      <select
        aria-label="Категория"
        value={category}
        onChange={(e) => setCategory(e.target.value)}
      >
        <option value="">Все категории</option>
        {categories.map((c) => (
          <option key={c}>{c}</option>
        ))}
      </select>
      {page === "invoices" && (
        <select
          aria-label="Статус"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">Все статусы</option>
          {Object.entries(labels).map(([s, l]) => (
            <option value={s} key={s}>
              {l}
            </option>
          ))}
        </select>
      )}
      {page === "invoices" && (
        <>
          <select
            aria-label="Статус оплаты"
            value={payment}
            onChange={(e) => setPayment(e.target.value)}
          >
            <option value="">Любая оплата</option>
            <option value="paid">Оплачено</option>
            <option value="unpaid">Не оплачено</option>
          </select>
          <select
            aria-label="Статус получения"
            value={receipt}
            onChange={(e) => setReceipt(e.target.value)}
          >
            <option value="">Любое получение</option>
            <option value="received">Получено</option>
            <option value="not_received">Не получено</option>
          </select>
        </>
      )}
    </div>
  );
  if (!ready && !api.isDemo)
    return (
      <div className="login">
        <div className="brand-mark">
          <Leaf />
        </div>
        <h1>Закупки лаборатории</h1>
        <p>Войдите в учётную запись Дентум</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void act(async () => {
              const { error } = await api.supabase!.auth.signInWithPassword({
                email: String(f.get("email")).trim(),
                password: String(f.get("password")),
              });
              if (error) throw Error(loginError(error));
            });
          }}
        >
          <label>
            Электронная почта
            <input type="email" name="email" required autoComplete="email" />
          </label>
          <label>
            Пароль
            <input
              name="password"
              type="password"
              required
              autoComplete="current-password"
            />
          </label>
          <button className="primary" disabled={busy}>
            {busy ? "Входим…" : "Войти"} <ArrowRight size={16} />
          </button>
        </form>
        {error && (
          <p role="alert" className="error-text">
            {error}
          </p>
        )}
        <small>Доступ выдаёт администратор лаборатории.</small>
      </div>
    );
  return (
    <div className="app">
      <aside className="sidebar">
        <a
          className="brand"
          href="#/overview"
          onClick={(e) => {
            e.preventDefault();
            navigate("overview");
          }}
        >
          <span className="brand-mark">
            <Leaf size={21} />
          </span>
          <span>
            дентум<span className="brand-sub">ЛАБОРАТОРИЯ</span>
          </span>
        </a>
        <div className="workspace">
          <span className="workspace-dot" />
          <div>Учёт закупок</div>
        </div>
        <div className="nav-label">УЧЁТ</div>
        <nav>
          {pages.map(({ id, label, icon: Icon }) => (
            <a
              key={id}
              className={page === id ? "active" : ""}
              href={"#/" + id}
              aria-current={page === id ? "page" : undefined}
            >
              <Icon size={19} />
              <span>{label}</span>
              {id === "review" && pending > 0 && <b>{pending}</b>}
            </a>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="storage-note">
            <span className="status-dot" />
            {api.isDemo
              ? "Локальный деморежим"
              : online
                ? "Подключено к Supabase"
                : "Нет связи"}
            <small>
              {api.isDemo
                ? "Данные только в этом браузере"
                : "Общая база лаборатории"}
            </small>
          </div>
          <a
            className={"settings-nav " + (page === "settings" ? "active" : "")}
            href="#/settings"
            aria-current={page === "settings" ? "page" : undefined}
          >
            <Settings size={19} />
            Настройки
          </a>
          <div className="user">
            <span className="user-avatar">ДЛ</span>
            <div>
              {api.isDemo ? "Демо-лаборатория" : "Лаборатория Дентум"}
              <small>{session?.user.email || "Локальное пространство"}</small>
            </div>
            {session && (
              <button
                aria-label="Выйти"
                className="icon-button"
                onClick={() =>
                  void act(async () => {
                    await api.signOut();
                    setData(emptyData());
                    setSession(null);
                  })
                }
              >
                <LogOut size={16} />
              </button>
            )}
          </div>
        </div>
        <nav className="marketing-main-nav" aria-label="Другие разделы">
          <a
            className={page === "marketing" ? "active" : ""}
            href="#/marketing"
            aria-current={page === "marketing" ? "page" : undefined}
          >
            <ListTodo size={19} />
            <span>Маркетинг</span>
          </a>
        </nav>
      </aside>
      <div className="main-wrap">
        <header className="topbar">
          <span>
            Лаборатория <ChevronRight size={13} />
            <b>
              {(page === "marketing"
                ? "Маркетинг"
                : pages.find((p) => p.id === page)?.label) || "Настройки"}
            </b>
          </span>
          <div>
            {api.isDemo && <span className="demo-tag">ДЕМО</span>}
            <button
              className="icon-button mobile-settings"
              aria-label="Настройки приложения"
              onClick={() => navigate("settings")}
            >
              <Settings size={17} />
            </button>
            <span className="top-date">
              {new Date().toLocaleDateString("ru-RU", {
                day: "numeric",
                month: "long",
                year: "numeric",
              })}
            </span>
            <button
              className="icon-button"
              aria-label="Обновить данные"
              onClick={() => void refresh()}
              disabled={loading || !online}
            >
              <RefreshCw size={17} className={loading ? "spin" : ""} />
            </button>
          </div>
        </header>
        <main>
          {!online && (
            <div className="banner">
              <WifiOff size={18} />
              <span>
                Нет связи. Сохранённые данные:{" "}
                {new Date(data.synced_at).toLocaleString("ru-RU")}. Изменения
                недоступны.
              </span>
            </div>
          )}
          {error && (
            <div className="banner error" role="alert">
              <span>{error}</span>
              <button
                aria-label="Закрыть ошибку"
                className="icon-button"
                onClick={() => setError("")}
              >
                <X size={16} />
              </button>
            </div>
          )}
          {page !== "marketing" && (
            <div className="page-heading">
              <div>
                <div className="eyebrow">ЗАКУПКИ ЛАБОРАТОРИИ</div>
                <h1>
                  {page === "overview"
                    ? "Обзор закупок"
                    : pages.find((p) => p.id === page)?.label || "Настройки"}
                </h1>
                <p>
                  {
                    {
                      overview: "Расходы, счета и материалы — в одном месте.",
                      invoices: "Все закупки и их текущий статус.",
                      materials:
                        "Справочник материалов и история закупочных цен.",
                      suppliers: "Поставщики лаборатории и объём закупок.",
                      review: "Проверьте данные перед включением в отчёты.",
                      settings: "Подключения, данные и журнал изменений.",
                      guide: "Как загрузить, проверить и учесть счёт.",
                      marketing: "",
                    }[page]
                  }
                </p>
              </div>
              <div className="heading-actions">
                {page === "suppliers" ? (
                  <button
                    className="primary"
                    disabled={!online}
                    onClick={() => setShowSupplier(true)}
                  >
                    <Plus size={17} />
                    Поставщик
                  </button>
                ) : (
                  page !== "settings" &&
                  page !== "guide" && (
                    <>
                      <button
                        className="secondary"
                        disabled={!online}
                        onClick={() => setEditing(blankInvoice())}
                      >
                        <Plus size={17} />
                        Новый счёт
                      </button>
                      <button
                        className="primary"
                        disabled={!online}
                        onClick={() => setShowUpload(true)}
                      >
                        <Upload size={17} />
                        Загрузить счёт
                      </button>
                    </>
                  )
                )}
              </div>
            </div>
          )}
          {page === "marketing" && (
            <Suspense fallback={<p>Загрузка маркетинга…</p>}>
              <Marketing />
            </Suspense>
          )}
          {(page === "overview" || page === "invoices") && (
            <div className="period-row">
              <div className="tabs">
                {[
                  ["month", "Этот месяц"],
                  ["quarter", "Квартал"],
                  ["year", "Год"],
                  ["all", "Всё время"],
                ].map(([v, l]) => (
                  <button
                    key={v}
                    className={period === v ? "selected" : ""}
                    onClick={() => setPeriod(v)}
                  >
                    {l}
                  </button>
                ))}
              </div>
              <span className="muted period-note">
                {start
                  ? `${formatDate(start)} — ${formatDate(today())}`
                  : "За всё время"}
              </span>
            </div>
          )}
          {page === "overview" && (
            <>
              {start && !filtered.length && data.invoices.length > 0 && (
                <div className="review-info">
                  <p>
                    За выбранный период счетов нет. В базе есть счета за другие
                    даты.
                  </p>
                  <button
                    onClick={() => {
                      setPeriod("all");
                      setSearch("");
                      setSupplier("");
                      setCategory("");
                      setStatus("");
                      setPayment("");
                      setReceipt("");
                    }}
                  >
                    Показать все счета
                  </button>
                </div>
              )}
              {!data.invoices.length ? (
                <section className="welcome panel">
                  <div className="welcome-icon">
                    <ReceiptText size={40} />
                  </div>
                  <h2>Начните с первого счёта</h2>
                  <p>
                    Загрузите PDF или изображение, проверьте строки
                    <br />и подтвердите закупку. Здесь появятся ваши расходы.
                  </p>
                  <button
                    className="primary"
                    disabled={!online}
                    onClick={() => setShowUpload(true)}
                  >
                    <Upload size={17} />
                    Загрузить счёт
                  </button>
                  {api.isDemo && (
                    <button
                      className="text-button"
                      onClick={() =>
                        void act(async () => {
                          setData(await api.demoReset(true));
                          setNotice("Загружены демонстрационные данные");
                        })
                      }
                    >
                      Посмотреть на примере <ArrowRight size={16} />
                    </button>
                  )}
                  <div className="welcome-steps">
                    <span>
                      <b>01</b> Загрузите документ
                    </span>
                    <span>
                      <b>02</b> Проверьте строки
                    </span>
                    <span>
                      <b>03</b> Подтвердите счёт
                    </span>
                  </div>
                </section>
              ) : (
                <>
                  {filters}
                  <div className="metrics">
                    <section className="metric featured">
                      <div>
                        Подтверждённые закупки <ReceiptText size={17} />
                      </div>
                      <strong>{money(sum)}</strong>
                      <small>
                        {confirmed.length}{" "}
                        {pluralize(confirmed.length, "счёт", "счёта", "счетов")}{" "}
                        за период
                      </small>
                    </section>
                    <section className="metric">
                      <div>
                        Оплачено <CheckCheck size={18} />
                      </div>
                      <strong>{money(paid)}</strong>
                      <small>Осталось оплатить {money(sum - paid)}</small>
                    </section>
                    <section className="metric">
                      <div>
                        Товар получен <Boxes size={18} />
                      </div>
                      <strong>
                        {confirmed.filter((i) => i.received).length}
                        <em>
                          {` / ${confirmed.length} ${pluralize(
                            confirmed.length,
                            "счёт",
                            "счёта",
                            "счетов",
                          )}`}
                        </em>
                      </strong>
                      <small>По отметкам о получении</small>
                    </section>
                    <section className="metric">
                      <div>
                        Ожидают проверки <ScanLine size={18} />
                      </div>
                      <strong>
                        {reviewCount}
                        <em>
                          {" "}
                          {pluralize(reviewCount, "счёт", "счёта", "счетов")}
                        </em>
                      </strong>
                      <button
                        className="text-button"
                        onClick={() => navigate("review")}
                      >
                        Перейти к проверке <ArrowUpRight size={15} />
                      </button>
                    </section>
                  </div>
                  <div className="charts">
                    <section className="panel chart-panel">
                      <div className="section-heading">
                        <div>
                          <h2>Динамика закупок</h2>
                          <p>Подтверждённые счета · последние 6 месяцев</p>
                        </div>
                        <span className="chart-legend">
                          <i />
                          Сумма закупок
                        </span>
                      </div>
                      <MonthChart
                        invoices={data.invoices.filter(
                          (i) =>
                            i.status === "confirmed" &&
                            (!supplier || i.supplier_id === supplier) &&
                            (!category ||
                              i.lines.some((l) => l.category === category)),
                        )}
                      />
                    </section>
                    <section className="panel category-panel">
                      <div className="section-heading">
                        <h2>По категориям</h2>
                        <SlidersHorizontal size={16} />
                      </div>
                      <CategoryChart invoices={confirmed} />
                    </section>
                  </div>
                  {pending > 0 && (
                    <button
                      className="review-callout"
                      onClick={() => navigate("review")}
                    >
                      <span className="review-icon">
                        <ScanLine size={21} />
                      </span>
                      <span>
                        <strong>Есть документы для проверки</strong>
                        <small>
                          Проверьте строки и сопоставьте материалы со
                          справочником.
                        </small>
                      </span>
                      <span className="callout-action">
                        Открыть проверку <ArrowRight size={18} />
                      </span>
                    </button>
                  )}
                  <section className="panel">
                    <div className="section-heading">
                      <div>
                        <h2>Последние счета</h2>
                        <p>Закупки за выбранный период</p>
                      </div>
                      <button
                        className="text-button"
                        onClick={() => navigate("invoices")}
                      >
                        Все счета <ArrowRight size={16} />
                      </button>
                    </div>
                    {table(filtered.slice(0, 5))}
                  </section>
                </>
              )}
            </>
          )}
          {page === "invoices" && (
            <>
              {filters}
              <section className="panel">
                <div className="section-heading">
                  <h2>
                    Счета <span className="count">{filtered.length}</span>
                  </h2>
                  <div className="inline">
                    <select
                      aria-label="Сортировка"
                      value={sort}
                      onChange={(e) => setSort(e.target.value)}
                    >
                      <option value="date">Сначала новые</option>
                      <option value="sum">По сумме</option>
                    </select>
                    <button
                      className="secondary"
                      onClick={() => download(csv(data, filtered), "Счета.csv")}
                    >
                      <ArrowDownToLine size={16} />
                      CSV
                    </button>
                  </div>
                </div>
                <div className="bulk-actions">
                  <span>Выбрано: {selectedVisible.length}</span>
                  <button
                    className="secondary"
                    disabled={busy || !selectedVisible.length}
                    onClick={() => markSelected("paid")}
                  >
                    ✅ Оплачено
                  </button>
                  <button
                    className="secondary"
                    disabled={busy || !selectedVisible.length}
                    onClick={() => markSelected("received")}
                  >
                    📦 Получено
                  </button>
                  <button
                    className="text-button"
                    disabled={busy || !selectedInvoices.length}
                    onClick={() => setSelectedInvoices([])}
                  >
                    Снять выбор
                  </button>
                </div>
                {table(pageInvoices)}
                {invoicePageCount > 1 && (
                  <nav
                    className="invoice-pagination"
                    aria-label="Страницы счетов"
                  >
                    <span>
                      Показаны {(currentInvoicePage - 1) * invoicePageSize + 1}–
                      {Math.min(
                        currentInvoicePage * invoicePageSize,
                        filtered.length,
                      )}{" "}
                      из {filtered.length}
                    </span>
                    <div>
                      <button
                        type="button"
                        className="secondary"
                        aria-label="Предыдущая страница счетов"
                        disabled={currentInvoicePage === 1}
                        onClick={() => setInvoicePage(currentInvoicePage - 1)}
                      >
                        <ChevronLeft size={16} />
                        Назад
                      </button>
                      {paginationItems.map((item, index) =>
                        item === "ellipsis" ? (
                          <span key={"ellipsis-" + index} aria-hidden="true">
                            …
                          </span>
                        ) : (
                          <button
                            type="button"
                            key={item}
                            className={
                              item === currentInvoicePage
                                ? "pagination-current"
                                : "pagination-number"
                            }
                            aria-label={"Страница " + item}
                            aria-current={
                              item === currentInvoicePage ? "page" : undefined
                            }
                            onClick={() => setInvoicePage(item)}
                          >
                            {item}
                          </button>
                        ),
                      )}
                      <button
                        type="button"
                        className="secondary"
                        aria-label="Следующая страница счетов"
                        disabled={currentInvoicePage === invoicePageCount}
                        onClick={() => setInvoicePage(currentInvoicePage + 1)}
                      >
                        Далее
                        <ChevronRight size={16} />
                      </button>
                    </div>
                  </nav>
                )}
                <div className="table-footer">
                  Подтверждено: {money(sum)}{" "}
                  <span>Непроверенные счета не включены в сумму</span>
                </div>
              </section>
            </>
          )}
          {page === "materials" && (
            <>
              {filters}
              <section className="panel">
                <div className="section-heading">
                  <h2>
                    Справочник{" "}
                    <span className="count">{data.materials.length}</span>
                  </h2>
                  <span className="muted">
                    Карточки создаются при подтверждении счетов
                  </span>
                </div>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Материал</th>
                        <th>Категория</th>
                        <th>Фасовка</th>
                        <th>Последняя цена за баз. ед.</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {data.materials
                        .filter(
                          (m) =>
                            (!category || m.category === category) &&
                            (!search ||
                              [m.name, m.sku, m.manufacturer]
                                .join(" ")
                                .toLowerCase()
                                .includes(search.toLowerCase())) &&
                            (!supplier ||
                              data.invoices.some(
                                (i) =>
                                  i.supplier_id === supplier &&
                                  i.lines.some((l) => l.material_id === m.id),
                              )),
                        )
                        .map((m) => {
                          const l = data.invoices
                            .filter((i) => i.status === "confirmed")
                            .sort((a, b) => b.date.localeCompare(a.date))
                            .flatMap((i) => i.lines)
                            .find((l) => l.material_id === m.id);
                          return (
                            <tr
                              key={m.id}
                              onClick={() => setMaterial({ ...m })}
                            >
                              <td>
                                <button
                                  className="row-link"
                                  onClick={() => setMaterial({ ...m })}
                                >
                                  {m.name}
                                </button>
                                <small>
                                  {m.manufacturer || "Производитель не указан"}
                                  {m.sku && ` · ${m.sku}`}
                                </small>
                              </td>
                              <td>{m.category}</td>
                              <td>{displayPack(m.pack) || "Не указана"}</td>
                              <td className="numeric">
                                {l?.factor
                                  ? `${money(Math.round(l.unit_price / Number(l.factor)))} / ${m.unit}`
                                  : "Нет коэффициента"}
                              </td>
                              <td>
                                <ChevronRight size={16} />
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
                {!data.materials.length && (
                  <div className="empty-inline">
                    <Boxes />
                    <h3>Справочник пока пуст</h3>
                    <p>Добавьте и подтвердите первый счёт.</p>
                  </div>
                )}
              </section>
            </>
          )}
          {page === "suppliers" && (
            <>
              <label className="search standalone">
                <Search size={17} />
                <input
                  aria-label="Поиск поставщика"
                  placeholder="Найти поставщика…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
              <div className="supplier-grid">
                {data.suppliers
                  .filter((s) =>
                    s.name.toLowerCase().includes(search.toLowerCase()),
                  )
                  .map((s) => {
                    const invoices = data.invoices.filter(
                      (i) => i.supplier_id === s.id && i.status === "confirmed",
                    );
                    return (
                      <button
                        className="panel supplier-card"
                        key={s.id}
                        onClick={() => {
                          navigate("invoices");
                          setPeriod("all");
                          setSupplier(s.id);
                        }}
                      >
                        <span className="supplier-avatar large">
                          {s.name.slice(0, 1)}
                        </span>
                        <ArrowUpRight className="card-arrow" size={18} />
                        <h2>{s.name}</h2>
                        <p>{s.inn ? `ИНН ${s.inn}` : "ИНН не указан"}</p>
                        <div>
                          <strong>
                            {money(invoices.reduce((v, i) => v + total(i), 0))}
                          </strong>
                          <small>{invoices.length} подтверждённых счетов</small>
                        </div>
                      </button>
                    );
                  })}
              </div>
              {!data.suppliers.length && (
                <div className="empty-inline">
                  <Building2 />
                  <h3>Добавьте первого поставщика</h3>
                </div>
              )}
            </>
          )}
          {page === "review" && (
            <>
              <div className="review-info">
                <ScanLine size={19} />
                <p>
                  Сверьте цены после скидок, фасовку и НДС с оригиналом.
                  Подтверждённый счёт попадёт в отчёты.
                </p>
              </div>
              <section className="panel">
                <div className="section-heading">
                  <h2>
                    Требуют проверки{" "}
                    <span className="count">
                      {
                        data.invoices.filter((i) => i.status === "review")
                          .length
                      }
                    </span>
                  </h2>
                </div>
                {table(data.invoices.filter((i) => i.status === "review"))}
              </section>
              <section className="panel queue">
                <div className="section-heading">
                  <h2>Очередь документов</h2>
                  <div className="queue-controls">
                    <select
                      className="queue-filter"
                      aria-label="Фильтр очереди документов по статусу"
                      value={queueStatus}
                      onChange={(event) =>
                        setQueueStatus(event.target.value as Status | "")
                      }
                    >
                      <option value="">Все статусы</option>
                      {Object.entries(labels).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                    <button
                      className="text-button"
                      onClick={() => void refresh()}
                      disabled={!online}
                    >
                      <RefreshCw size={15} />
                      Обновить
                    </button>
                  </div>
                </div>
                {filteredDocuments.length ? (
                  filteredDocuments.map((d) => (
                    <div className="queue-row" key={d.id}>
                      <FileText />
                      <div>
                        <button
                          className="text-button"
                          onClick={() => {
                            setError("");
                            const invoice = data.invoices.find(
                              (i) => i.document_id === d.id,
                            );
                            if (invoice) setEditing(structuredClone(invoice));
                            else setDocumentPreview({ id: d.id, name: d.name });
                          }}
                        >
                          {d.name}
                        </button>
                        <small>
                          {d.source === "telegram"
                            ? "Telegram"
                            : "Загрузка с сайта"}{" "}
                          · {new Date(d.created_at).toLocaleString("ru-RU")} ·{" "}
                          {d.archive_status === "saved"
                            ? "Оригинал сохранён"
                            : "Архивирование ожидается"}
                        </small>
                        {d.error && <p className="error-text">{d.error}</p>}
                      </div>
                      <Badge status={d.status} />
                      {d.status === "error" && (
                        <button
                          className="secondary"
                          disabled={!online || busy}
                          onClick={() =>
                            void act(async () => {
                              await api.retry(d.id);
                              await refresh();
                            })
                          }
                        >
                          Повторить
                        </button>
                      )}
                    </div>
                  ))
                ) : (
                  <div className="empty-inline compact">
                    <Clock size={23} />
                    <p>
                      {data.documents.length
                        ? "Нет документов с таким статусом"
                        : "В очереди нет документов"}
                    </p>
                  </div>
                )}
              </section>
            </>
          )}
          {page === "guide" && <UserGuide />}
          {page === "settings" && (
            <div className="settings-grid">
              {!api.isDemo && <AccountSettings />}
              <section className="panel settings-panel">
                <h2>Подключения</h2>
                <div className="setting-row">
                  <div>
                    <strong>Общая база Supabase</strong>
                    <small>
                      {api.isDemo
                        ? "Не подключена. Работает локальный деморежим."
                        : "Подключена. Доступ ограничен участниками лаборатории."}
                    </small>
                  </div>
                  <span
                    className={"badge " + (api.isDemo ? "review" : "confirmed")}
                  >
                    {api.isDemo ? "Не настроена" : "Подключена"}
                  </span>
                </div>
                <div className="setting-row">
                  <div>
                    <strong>Telegram и распознавание</strong>
                    <small>
                      Настраиваются на сервере. Токены не вводятся в браузере.
                    </small>
                  </div>
                </div>
                <p className="muted">
                  Инструкция по подключению: procurement/README.md
                </p>
                <h3>Данные</h3>
                <p className="muted">
                  CSV содержит строки счетов. Для восстановления нужны резервная
                  копия PostgreSQL и отдельная настройка Auth.
                </p>
                <button
                  className="secondary"
                  onClick={() =>
                    download(csv(data, data.invoices), "Все-счета.csv")
                  }
                >
                  <ArrowDownToLine size={16} />
                  Выгрузить счета в CSV
                </button>
                {api.isDemo && (
                  <div className="demo-actions">
                    <h3>Демонстрационный режим</h3>
                    <p className="muted">
                      Примеры вымышлены. Изменения сохраняются в этом браузере.
                    </p>
                    <button
                      className="secondary"
                      onClick={() => {
                        if (
                          window.confirm(
                            "Заменить текущие демонстрационные данные примерами?",
                          )
                        )
                          void act(async () =>
                            setData(await api.demoReset(true)),
                          );
                      }}
                    >
                      Загрузить примеры
                    </button>
                    <button
                      className="text-button danger"
                      onClick={() => {
                        if (
                          window.confirm(
                            "Удалить все локальные демонстрационные данные?",
                          )
                        )
                          void act(async () =>
                            setData(await api.demoReset(false)),
                          );
                      }}
                    >
                      Очистить демоданные
                    </button>
                  </div>
                )}
              </section>
              <section className="panel settings-panel">
                <h2>Журнал изменений</h2>
                {data.audit.length ? (
                  data.audit.slice(0, 30).map((a) => (
                    <details className="audit-row" key={a.id}>
                      <summary>
                        {a.action}
                        <small>
                          {new Date(a.created_at).toLocaleString("ru-RU")}
                        </small>
                      </summary>
                      <AuditDetails
                        before={a.before}
                        after={a.after}
                        data={data}
                      />
                      {a.action === "Связи материалов и фасовка изменены" &&
                        !data.audit.some(
                          (x) =>
                            x.action === "Связи восстановлены" &&
                            x.entity_id === a.id,
                        ) && (
                          <button
                            className="secondary"
                            disabled={!online || busy}
                            onClick={() =>
                              void act(async () => {
                                setData(await api.undoMove(data, a.id));
                                setNotice("Связи восстановлены");
                              })
                            }
                          >
                            Восстановить связи
                          </button>
                        )}
                    </details>
                  ))
                ) : (
                  <p className="muted">Изменений пока нет</p>
                )}
              </section>
            </div>
          )}
          {api.isDeveloper && (
            <details className="developer-panel">
              <summary>Скрытые комментарии</summary>
              <WorkspaceComments
                key={location.hash}
                hidden
                scope={"site:" + location.hash.replace(/^#\/?/, "")}
              />
            </details>
          )}
          <footer className="page-footer">
            <span>Дентум · Учёт закупок</span>
            <span>
              {api.isDemo
                ? "Демонстрационные данные хранятся локально"
                : `Обновлено ${new Date(data.synced_at).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}`}
            </span>
          </footer>
        </main>
      </div>
      {documentPreview && (
        <Modal
          title={documentPreview.name}
          error={error}
          wide
          close={() => {
            setDocumentPreview(null);
            setOriginalUrl("");
            setError("");
          }}
        >
          <div className="document-preview">
            {data.documents.find((d) => d.id === documentPreview.id)?.status ===
              "error" && (
              <div className="review-info">
                <p>Не удалось распознать документ. Заполните счёт вручную.</p>
                <button
                  className="primary"
                  disabled={!online}
                  onClick={() => {
                    setError("");
                    setDocumentPreview(null);
                    setEditing({
                      ...blankInvoice(),
                      document_id: documentPreview.id,
                    });
                  }}
                >
                  Заполнить вручную
                </button>
              </div>
            )}
            {originalLoading ? (
              <p role="status">Загружаем документ…</p>
            ) : originalUrl ? (
              <iframe title="Оригинал документа" src={originalUrl} />
            ) : (
              <p>
                Предпросмотр пока недоступен. Офисный документ появится здесь в
                PDF после конвертации обработчиком.
              </p>
            )}
          </div>
        </Modal>
      )}
      {editing && (
        <Modal
          error={error}
          title={editing.version ? `Счёт № ${editing.number}` : "Новый счёт"}
          close={() => {
            setEditing(null);
            setOriginalUrl("");
          }}
          wide
        >
          <InvoiceEditor
            onRenameMaterial={(m, name) =>
              void act(async () => {
                setData(
                  await api.saveMaterial(data, { ...m, name: name.trim() }),
                );
                setNotice("Название карточки материала исправлено");
              })
            }
            onAddSupplier={async (name) => {
              const next = await api.addSupplier(data, name, "");
              setData(next);
              const added = next.suppliers.find(
                (s) => s.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
              );
              if (!added) throw Error("Не удалось добавить поставщика");
              setNotice("Поставщик добавлен");
              return added;
            }}
            onDecline={() =>
              void act(async () => {
                setData(await api.declineInvoice(data, editing));
                setEditing(null);
                setNotice("Счёт отклонён. Оригинал сохранён в архиве");
              })
            }
            onArchive={() =>
              void act(async () => {
                setData(await api.archiveInvoice(data, editing));
                setEditing(null);
                setNotice("Счёт архивирован и исключён из отчётов");
              })
            }
            invoice={editing}
            data={data}
            busy={busy}
            disabled={!online}
            originalUrl={originalUrl}
            originalLoading={originalLoading}
            onOriginal={() =>
              void act(async () => {
                if (originalUrl) {
                  setOriginalUrl("");
                  return;
                }
                if (!editing.document_id)
                  throw Error("У этого счёта нет прикреплённого оригинала");
                setOriginalUrl(await api.original(editing.document_id));
              })
            }
            onSave={(i, confirm) =>
              void act(async () => {
                setData(await api.saveInvoice(data, i, confirm));
                setEditing(null);
                setNotice(
                  confirm
                    ? "Счёт подтверждён и включён в отчёты"
                    : "Изменения сохранены",
                );
              })
            }
          />
        </Modal>
      )}
      {material && (
        <Modal
          error={error}
          title="Карточка материала"
          close={() => setMaterial(null)}
          wide
        >
          <MaterialEditor
            onDelete={
              api.canDeleteMaterials
                ? () => {
                    if (!window.confirm("Удалить карточку материала?")) return;
                    void act(async () => {
                      setData(await api.deleteMaterial(material));
                      setMaterial(null);
                      setNotice("Карточка удалена");
                    });
                  }
                : undefined
            }
            onOpenInvoice={(invoice) => {
              setMaterial(null);
              setError("");
              setEditing(structuredClone(invoice));
            }}
            onMove={(target, name, lines, factor) =>
              void act(async () => {
                setData(
                  await api.moveLines(
                    data,
                    material,
                    target,
                    name,
                    lines,
                    factor,
                  ),
                );
                setMaterial(null);
                setNotice("Связи обновлены. Отмена доступна в журнале.");
              })
            }
            material={material}
            data={data}
            busy={busy}
            disabled={!online}
            onSave={(m) =>
              void act(async () => {
                setData(await api.saveMaterial(data, m));
                setMaterial(null);
                setNotice("Материал сохранён");
              })
            }
          />
        </Modal>
      )}
      {showSupplier && (
        <Modal
          error={error}
          title="Новый поставщик"
          close={() => setShowSupplier(false)}
        >
          <form
            className="modal-form"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void act(async () => {
                setData(
                  await api.addSupplier(
                    data,
                    String(f.get("name")).trim(),
                    String(f.get("inn")).trim(),
                  ),
                );
                setShowSupplier(false);
                setNotice("Поставщик добавлен");
              });
            }}
          >
            <label>
              Название
              <input name="name" required maxLength={200} />
            </label>
            <label>
              ИНН <span className="muted">необязательно</span>
              <input name="inn" pattern="([0-9]{10}|[0-9]{12})?" />
            </label>
            <button className="primary" disabled={busy}>
              Добавить поставщика
            </button>
          </form>
        </Modal>
      )}
      {showUpload && (
        <Modal
          error={error}
          title="Загрузить счёт"
          close={() => setShowUpload(false)}
        >
          <div className="modal-form">
            {api.isDemo ? (
              <>
                <div className="review-info">
                  <FileText />
                  <p>
                    Для загрузки и распознавания нужны Supabase, Telegram и
                    обработчик. Сейчас открыт локальный деморежим.
                  </p>
                </div>
                <button
                  className="primary"
                  onClick={() => {
                    setShowUpload(false);
                    setEditing(blankInvoice());
                  }}
                >
                  Создать счёт вручную <ArrowRight size={17} />
                </button>
              </>
            ) : (
              <>
                <label
                  className="dropzone"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const file = e.dataTransfer.files[0];
                    if (file)
                      void act(async () => {
                        await api.upload(file);
                        await refresh();
                        setShowUpload(false);
                        setNotice("Документ принят в очередь");
                      });
                  }}
                >
                  <Upload size={30} />
                  <strong>Выберите файл или перетащите сюда</strong>
                  <span>
                    PDF, изображения, Excel, Word, ODT, ODS, RTF · до 20 МБ
                  </span>
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.xls,.xlsx,.doc,.docx,.odt,.ods,.rtf"
                    disabled={busy}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f)
                        void act(async () => {
                          await api.upload(f);
                          await refresh();
                          setShowUpload(false);
                          setNotice("Документ принят в очередь");
                        });
                    }}
                  />
                </label>
                <p className="muted">
                  Оригинал будет отправлен в закрытый Telegram-архив.
                  Распознавание начнётся, когда обработчик будет доступен.
                </p>
              </>
            )}
          </div>
        </Modal>
      )}
      {updateAvailable && (
        <div role="status" className="toast">
          Доступна новая версия. Сохраните изменения.
          <button className="secondary" onClick={() => location.reload()}>
            Обновить сайт
          </button>
        </div>
      )}
      {!updateAvailable && notice && (
        <div role="status" className="toast">
          <Check size={18} />
          {notice}
        </div>
      )}
      {busy && (
        <div className="busy-indicator" role="status">
          Сохранение…
        </div>
      )}
    </div>
  );
}
function MonthChart({ invoices }: { invoices: Invoice[] }) {
  const months = Array.from({ length: 6 }, (_, n) => {
    const d = new Date(
        new Date().getFullYear(),
        new Date().getMonth() - 5 + n,
        1,
        12,
      ),
      key = d.toLocaleDateString("sv-SE").slice(0, 7);
    return {
      label: d.toLocaleDateString("ru-RU", { month: "short" }).replace(".", ""),
      sum: invoices
        .filter((i) => i.date.startsWith(key))
        .reduce((s, i) => s + total(i), 0),
    };
  });
  const max = Math.max(...months.map((m) => m.sum), 100);
  return (
    <div className="bar-chart">
      <div className="chart-axis">
        {[1, 0.75, 0.5, 0.25, 0].map((v) => (
          <span key={v}>{Math.round((max * v) / 100000)} тыс.</span>
        ))}
      </div>
      <div className="bar-area">
        <div className="grid-lines">
          <i />
          <i />
          <i />
          <i />
          <i />
        </div>
        {months.map((m, n) => (
          <div className="bar-column" key={m.label}>
            <div className="bar-space">
              <div
                className={"bar " + (n === 5 ? "current" : "")}
                style={{
                  height: `${Math.max((m.sum / max) * 100, m.sum ? 2 : 0)}%`,
                }}
                title={`${m.label}: ${money(m.sum)}`}
              >
                <span>{money(m.sum)}</span>
              </div>
            </div>
            <span>{m.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
function CategoryChart({ invoices }: { invoices: Invoice[] }) {
  const [expanded, setExpanded] = useState(false);
  const map: Record<string, number> = {};
  invoices.forEach((i) => {
    i.lines.forEach(
      (l) => (map[l.category] = (map[l.category] || 0) + l.total),
    );
    if (i.delivery) map["Доставка"] = (map["Доставка"] || 0) + i.delivery;
  });
  const all = Object.values(map).reduce((s, v) => s + v, 0);
  return (
    <div className="category-list">
      {Object.entries(map)
        .sort((a, b) => b[1] - a[1])
        .slice(0, expanded ? undefined : 6)
        .map(([name, v], n) => (
          <div key={name}>
            <div>
              <span>
                <i
                  style={{
                    background: [
                      "#2f6456",
                      "#8caa8c",
                      "#bfbaa2",
                      "#d4ae7d",
                      "#b8c8cc",
                    ][n % 5],
                  }}
                />
                {name}
              </span>
              <strong>{money(v)}</strong>
            </div>
            <div className="category-track">
              <i
                style={{
                  width: `${all ? (v / all) * 100 : 0}%`,
                  background: [
                    "#2f6456",
                    "#8caa8c",
                    "#bfbaa2",
                    "#d4ae7d",
                    "#b8c8cc",
                  ][n % 5],
                }}
              />
            </div>
          </div>
        ))}
      {Object.keys(map).length > 6 && (
        <button
          type="button"
          className="text-button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Свернуть" : "Развернуть"}
        </button>
      )}
      {!all && <p className="muted">Нет подтверждённых закупок за период</p>}
    </div>
  );
}
function InvoiceEditor({
  invoice,
  data,
  onAddSupplier,
  onRenameMaterial,
  onSave,
  busy,
  disabled,
  onOriginal,
  originalUrl,
  originalLoading,
  onArchive,
  onDecline,
}: {
  invoice: Invoice;
  data: Data;
  onAddSupplier: (name: string) => Promise<Supplier>;
  onRenameMaterial: (m: Material, name: string) => void;
  onSave: (i: Invoice, c: boolean) => void;
  busy: boolean;
  disabled: boolean;
  onOriginal: () => void;
  onArchive: () => void;
  onDecline: () => void;
  originalUrl: string;
  originalLoading: boolean;
}) {
  const [i, set] = useState(() => prepareDiscount(invoice)),
    [error, setError] = useState(""),
    [supplierQuery, setSupplierQuery] = useState(
      data.suppliers.find((supplier) => supplier.id === invoice.supplier_id)
        ?.name || "",
    ),
    [addingSupplier, setAddingSupplier] = useState(false),
    [renamingLine, setRenamingLine] = useState<string | null>(null);
  const manualEntry = invoice.version === 0;
  const exactSupplier = data.suppliers.find(
    (supplier) =>
      supplier.name.trim().toLocaleLowerCase() ===
      supplierQuery.trim().toLocaleLowerCase(),
  );
  const possibleSwapLines = i.lines.filter(mayHaveSwappedQuantityAndPrice);
  useEffect(() => {
    const selected = data.suppliers.find(
      (supplier) => supplier.id === i.supplier_id,
    );
    if (selected) setSupplierQuery(selected.name);
  }, [data.suppliers, i.supplier_id]);
  const patch = (p: Partial<Invoice>) => {
    let next = { ...i, ...p };
    try {
      if (p.lines)
        next = applyDiscount(
          next,
          next.discount || 0,
          next.discount_percent ?? null,
        );
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    setError("");
    next.paid = (p.paid !== undefined ? p.paid > 0 : i.paid > 0)
      ? total(next)
      : 0;
    set(next);
  };
  const update = (id: string, p: Partial<Line>) => {
    try {
      patch(
        applyDiscount(
          {
            ...i,
            lines: i.lines.map((l) => {
              if (l.id !== id) return l;
              const next = { ...l, ...p };
              if (p.unit_price !== undefined || p.quantity !== undefined) {
                next.base_total = lineTotal(
                  next.quantity,
                  p.unit_price ?? basePrice(l),
                );
              }
              next.total = next.base_total! - (next.discount_amount || 0);
              return next;
            }),
          },
          i.discount || 0,
          i.discount_percent ?? null,
        ),
      );
      setError("");
    } catch {
      setError(
        manualEntry
          ? "Проверьте количество и цену. Для нового счёта количество должно быть целым."
          : "Проверьте числовые значения. Количество — до 3 знаков после запятой.",
      );
    }
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!i.supplier_id) {
          setError("Выберите поставщика из списка или добавьте нового.");
          return;
        }
        onSave(i, true);
      }}
    >
      <div className="editor-body">
        <div className="invoice-fields">
          <label>
            Номер счёта
            <input
              required
              value={i.number}
              disabled={disabled}
              onChange={(e) => patch({ number: e.target.value })}
            />
          </label>
          <label>
            Дата
            <input
              type="date"
              required
              value={i.date}
              disabled={disabled}
              onChange={(e) => patch({ date: e.target.value })}
            />
          </label>
          <label>
            Поставщик
            <input
              required
              list={`suppliers-${i.id}`}
              autoComplete="off"
              placeholder="Начните вводить название"
              maxLength={200}
              value={supplierQuery}
              disabled={disabled}
              onChange={(e) => {
                const value = e.target.value;
                const match = data.suppliers.find(
                  (supplier) =>
                    supplier.name.trim().toLocaleLowerCase() ===
                    value.trim().toLocaleLowerCase(),
                );
                setSupplierQuery(value);
                patch({ supplier_id: match?.id || "" });
              }}
            />
            <datalist id={`suppliers-${i.id}`}>
              {data.suppliers.map((s) => (
                <option
                  key={s.id}
                  value={s.name}
                  label={s.inn ? `ИНН ${s.inn}` : undefined}
                />
              ))}
            </datalist>
            {supplierQuery.trim() && !exactSupplier && (
              <button
                type="button"
                className="text-button supplier-add"
                disabled={disabled || busy || addingSupplier}
                onClick={() => {
                  setAddingSupplier(true);
                  void onAddSupplier(supplierQuery.trim())
                    .then((supplier) => {
                      setSupplierQuery(supplier.name);
                      patch({ supplier_id: supplier.id });
                      setError("");
                    })
                    .catch((e) =>
                      setError(
                        e instanceof Error
                          ? e.message
                          : "Не удалось добавить поставщика",
                      ),
                    )
                    .finally(() => setAddingSupplier(false));
                }}
              >
                {addingSupplier
                  ? "Добавляем поставщика…"
                  : `Добавить «${supplierQuery.trim()}»`}
              </button>
            )}
          </label>
          <label>
            НДС
            <select
              value={displayVat(i.vat)}
              disabled={disabled}
              onChange={(e) => patch({ vat: e.target.value })}
            >
              {Array.from(new Set([...vatOptions, displayVat(i.vat)])).map(
                (v) => (
                  <option key={v}>{v}</option>
                ),
              )}
            </select>
          </label>
        </div>
        {possibleSwapLines.length > 0 && (
          <div className="review-info" role="alert">
            <p>
              Проверьте количество и цену в оригинале: они могли распознаться в
              обратном порядке.
            </p>
            {possibleSwapLines.map((line) => (
              <small key={line.id}>{line.name}</small>
            ))}
          </div>
        )}
        <div className="original-toolbar">
          {i.version > 0 &&
            i.status !== "archived" &&
            i.status !== "declined" && (
              <button
                type="button"
                className="text-button"
                disabled={busy || disabled}
                onClick={onArchive}
              >
                Архивировать счёт
              </button>
            )}
          <Badge status={i.status} />
          <button
            type="button"
            className="text-button"
            disabled={!i.document_id || originalLoading}
            onClick={onOriginal}
          >
            <ExternalLink size={16} />
            {originalLoading
              ? "Загружаем оригинал…"
              : originalUrl
                ? "Скрыть оригинал"
                : i.document_id
                  ? "Открыть оригинал"
                  : "Оригинал не прикреплён"}
          </button>
        </div>
        <div className={originalUrl ? "split-review" : ""}>
          {originalUrl && <iframe title="Оригинал счёта" src={originalUrl} />}
          <div>
            <div className="table-scroll line-table">
              <table>
                <thead>
                  <tr>
                    <th>Наименование / материал</th>
                    <th>Кол-во</th>
                    <th>Цена до скидки, ₽</th>
                    <th>Сумма после скидки</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {i.lines.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <input
                          aria-label="Название строки"
                          value={l.name}
                          required
                          disabled={disabled}
                          onChange={(e) =>
                            update(l.id, { name: e.target.value })
                          }
                        />
                        <select
                          aria-label="Материал из справочника"
                          value={l.material_id || ""}
                          disabled={disabled}
                          onChange={(e) => {
                            const m = data.materials.find(
                              (m) => m.id === e.target.value,
                            );
                            update(l.id, {
                              material_id: m?.id || null,
                              category: m?.category || l.category,
                            });
                          }}
                        >
                          <option value="">+ Создать новый материал</option>
                          {matchingMaterials(
                            data.materials,
                            l.name,
                            l.material_id,
                          ).map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                        </select>
                        {l.material_id &&
                          l.name.trim() &&
                          (() => {
                            const linked = data.materials.find(
                              (m) => m.id === l.material_id,
                            );
                            if (!linked || linked.name.trim() === l.name.trim())
                              return null;
                            const count = data.invoices.reduce(
                              (n, invoice) =>
                                n +
                                invoice.lines.filter(
                                  (line) => line.material_id === linked.id,
                                ).length,
                              0,
                            );
                            return (
                              <div className="material-name-correction">
                                <small>
                                  Название строки отличается от названия
                                  карточки.
                                </small>
                                <button
                                  type="button"
                                  className="text-button"
                                  disabled={disabled || busy}
                                  onClick={() => setRenamingLine(l.id)}
                                >
                                  Переименовать карточку по этой строке
                                </button>
                                {renamingLine === l.id && (
                                  <div className="rename-material-panel">
                                    <p>Новое название: «{l.name.trim()}»</p>
                                    <p className="muted">
                                      Карточка используется в {count}{" "}
                                      {pluralize(
                                        count,
                                        "строке",
                                        "строках",
                                        "строках",
                                      )}{" "}
                                      закупок. Названия строк в других счетах
                                      сохранятся.
                                    </p>
                                    <button
                                      type="button"
                                      className="secondary"
                                      disabled={disabled || busy}
                                      onClick={() => {
                                        onRenameMaterial(linked, l.name);
                                        setRenamingLine(null);
                                      }}
                                    >
                                      Сохранить название карточки
                                    </button>
                                    <button
                                      type="button"
                                      className="text-button"
                                      disabled={busy}
                                      onClick={() => setRenamingLine(null)}
                                    >
                                      Отмена
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        <div className="line-meta">
                          <label>
                            Категория
                            <CategorySelect
                              data={data}
                              value={l.category}
                              disabled={disabled}
                              onChange={(category) =>
                                update(l.id, { category })
                              }
                            />
                          </label>
                          <label>
                            Баз. ед. в упаковке
                            <input
                              aria-label="Коэффициент фасовки"
                              placeholder="Неизвестно"
                              inputMode="decimal"
                              value={compactDecimal(l.factor)}
                              disabled={disabled}
                              onChange={(e) =>
                                update(l.id, { factor: e.target.value })
                              }
                            />
                          </label>
                          {!l.material_id && (
                            <label>
                              Базовая ед.
                              <input
                                placeholder="кг, л, шт."
                                value={l.base_unit || ""}
                                disabled={disabled}
                                onChange={(e) =>
                                  update(l.id, { base_unit: e.target.value })
                                }
                              />
                            </label>
                          )}
                          <label>
                            Ед. счёта
                            <input
                              aria-label="Единица строки"
                              value={l.unit}
                              disabled={disabled}
                              onChange={(e) =>
                                update(l.id, { unit: e.target.value })
                              }
                            />
                          </label>
                        </div>
                      </td>
                      <td>
                        <input
                          aria-label="Количество"
                          type="number"
                          min={manualEntry ? "1" : "0.001"}
                          step={manualEntry ? "1" : "0.001"}
                          value={compactDecimal(l.quantity)}
                          required
                          disabled={disabled}
                          onChange={(e) =>
                            update(l.id, { quantity: e.target.value || "0" })
                          }
                        />
                      </td>
                      <td>
                        <input
                          aria-label="Цена"
                          type="number"
                          min="0"
                          step="0.01"
                          value={basePrice(l) / 100}
                          required
                          disabled={disabled}
                          onChange={(e) => {
                            try {
                              update(l.id, {
                                unit_price: cents(e.target.value || "0"),
                              });
                            } catch {
                              setError(
                                "Цена должна содержать не больше двух знаков после запятой",
                              );
                            }
                          }}
                        />
                        <small>После скидки: {money(l.unit_price)}</small>
                      </td>
                      <td className="numeric">{money(l.total)}</td>
                      <td>
                        <button
                          type="button"
                          className="icon-button"
                          aria-label="Удалить строку"
                          disabled={disabled || i.lines.length === 1}
                          onClick={() =>
                            patch({
                              lines: i.lines.filter((v) => v.id !== l.id),
                            })
                          }
                        >
                          <Trash2 size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button
              type="button"
              className="text-button add-line"
              disabled={disabled}
              onClick={() => patch({ lines: [...i.lines, blankLine()] })}
            >
              <Plus size={16} />
              Добавить строку
            </button>
          </div>
        </div>
        <div className="invoice-fields bottom-fields">
          <label>
            Скидка на товары, ₽
            <input
              type="number"
              min="0"
              step="0.01"
              value={(i.discount || 0) / 100}
              disabled={disabled}
              onChange={(e) => {
                try {
                  patch(applyDiscount(i, cents(e.target.value || "0")));
                  setError("");
                } catch {
                  setError("Скидка не должна превышать стоимость товаров");
                }
              }}
            />
          </label>
          <label>
            Скидка на товары, %
            <input
              type="number"
              min="0"
              max="100"
              step="0.01"
              value={i.discount_percent ?? ""}
              disabled={disabled}
              onChange={(e) => {
                try {
                  patch(
                    applyDiscount(
                      i,
                      i.discount || 0,
                      e.target.value === "" ? null : Number(e.target.value),
                    ),
                  );
                  setError("");
                } catch {
                  setError("Скидка должна быть от 0 до 100%");
                }
              }}
            />
          </label>
          <label>
            Доставка, ₽
            <input
              type="number"
              min="0"
              step="0.01"
              value={i.delivery / 100}
              disabled={disabled}
              onChange={(e) => {
                try {
                  patch({ delivery: cents(e.target.value || "0") });
                } catch {
                  setError("Проверьте сумму доставки");
                }
              }}
            />
          </label>
          <label>
            Площадка
            <input
              placeholder="Например, Ozon"
              value={i.marketplace}
              disabled={disabled}
              onChange={(e) => patch({ marketplace: e.target.value })}
            />
          </label>
          <label>
            Фактический продавец
            <input
              placeholder="Неизвестен"
              value={i.seller}
              disabled={disabled}
              onChange={(e) => patch({ seller: e.target.value })}
            />
          </label>
        </div>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={i.paid > 0}
            disabled={disabled}
            onChange={(e) => patch({ paid: e.target.checked ? total(i) : 0 })}
          />
          Оплачено
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={i.received}
            disabled={disabled}
            onChange={(e) => patch({ received: e.target.checked })}
          />
          Товар получен
        </label>
        <label>
          Примечание
          <textarea
            rows={2}
            value={i.note}
            disabled={disabled}
            onChange={(e) => patch({ note: e.target.value })}
          />
        </label>
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="modal-footer">
        <div>
          <span className="muted">Итого по счёту</span>
          <strong>{money(total(i))}</strong>
        </div>
        <div className="inline">
          <button
            type="button"
            className="secondary"
            disabled={busy || disabled || i.status === "declined"}
            onClick={() => onSave(i, false)}
          >
            Сохранить
          </button>
          {i.version > 0 &&
            i.status !== "declined" &&
            i.status !== "archived" && (
              <button
                type="button"
                className="secondary"
                disabled={busy || disabled}
                onClick={onDecline}
              >
                Отклонить счёт
              </button>
            )}
          <button
            className="primary"
            disabled={busy || disabled || i.status === "declined"}
          >
            <Check size={17} />
            {i.status === "confirmed"
              ? "Сохранить исправления"
              : "Подтвердить счёт"}
          </button>
        </div>
      </div>
    </form>
  );
}
function MaterialEditor({
  onDelete,
  onOpenInvoice,
  material,
  data,
  onSave,
  busy,
  disabled,
  onMove,
}: {
  onDelete?: () => void;
  onOpenInvoice: (invoice: Invoice) => void;
  onMove: (
    target: string,
    name: string,
    lines: string[],
    factor: string,
  ) => void;
  material: Material;
  data: Data;
  onSave: (m: Material) => void;
  busy: boolean;
  disabled: boolean;
}) {
  const [m, set] = useState(material),
    [selected, setSelected] = useState<string[]>([]),
    [target, setTarget] = useState(material.id),
    [newName, setNewName] = useState(""),
    [factor, setFactor] = useState("");
  const history = data.invoices
    .filter(
      (i) =>
        i.status === "confirmed" && i.lines.some((l) => l.material_id === m.id),
    )
    .sort((a, b) => b.date.localeCompare(a.date));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(m);
      }}
    >
      <div className="editor-body">
        <div className="material-fields">
          {(
            [
              ["name", "Название"],
              ["category", "Категория"],
              ["manufacturer", "Производитель"],
              ["sku", "Артикул"],
              ["unit", "Базовая единица"],
              ["pack", "Фасовка"],
              ["properties", "Характеристики"],
            ] as const
          ).map(([key, label]) => (
            <label key={key}>
              {label}
              {key === "category" ? (
                <CategorySelect
                  data={data}
                  value={m.category}
                  disabled={disabled}
                  onChange={(category) => set({ ...m, category })}
                />
              ) : (
                <input
                  required={key === "name" || key === "unit"}
                  value={key === "pack" ? displayPack(m[key]) : m[key]}
                  disabled={disabled}
                  onChange={(e) => set({ ...m, [key]: e.target.value })}
                />
              )}
            </label>
          ))}
        </div>
        <p className="review-info">
          Изменение карточки не переписывает фасовку и исходные названия в
          старых счетах.
        </p>
        <h3>История закупок</h3>
        <p className="muted">
          Выберите строки для переноса в другую карточку или исправления
          фасовки.
        </p>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Дата / счёт</th>
                <th>Исходное название</th>
                <th>Цена упаковки</th>
                <th>Цена за баз. ед.</th>
              </tr>
            </thead>
            <tbody>
              {history.flatMap((i) =>
                i.lines
                  .filter((l) => l.material_id === m.id)
                  .map((l) => (
                    <tr key={l.id}>
                      <td>
                        <label className="checkbox">
                          <input
                            type="checkbox"
                            disabled={disabled}
                            checked={selected.includes(l.id)}
                            onChange={(e) =>
                              setSelected(
                                e.target.checked
                                  ? [...selected, l.id]
                                  : selected.filter((id) => id !== l.id),
                              )
                            }
                          />
                          {formatDate(i.date)}
                        </label>
                        <button
                          type="button"
                          className="row-link"
                          onClick={() => {
                            if (
                              JSON.stringify(m) !== JSON.stringify(material) &&
                              !window.confirm(
                                "Открыть счёт без сохранения изменений материала?",
                              )
                            )
                              return;
                            onOpenInvoice(i);
                          }}
                        >
                          № {i.number}
                        </button>
                      </td>
                      <td>
                        {l.name}
                        <small>
                          {
                            data.suppliers.find((s) => s.id === i.supplier_id)
                              ?.name
                          }
                        </small>
                      </td>
                      <td>{money(l.unit_price)}</td>
                      <td>
                        {l.factor
                          ? `${money(Math.round(l.unit_price / Number(l.factor)))} / ${material.unit}`
                          : "Неизвестна"}
                      </td>
                    </tr>
                  )),
              )}
            </tbody>
          </table>
        </div>
        {selected.length > 0 && (
          <section className="move-panel">
            <h3>Изменить выбранные строки: {selected.length}</h3>
            <div className="material-fields">
              <label>
                Карточка материала
                <select
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                >
                  <option value="">Создать отдельную карточку</option>
                  {data.materials
                    .filter((x) => x.unit === material.unit)
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                </select>
              </label>
              {!target && (
                <label>
                  Название новой карточки
                  <input
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                  />
                </label>
              )}
              <label>
                Новый коэффициент фасовки
                <input
                  placeholder="Оставить прежний"
                  value={factor}
                  onChange={(e) => setFactor(e.target.value)}
                />
              </label>
            </div>
            <p className="muted">
              Суммы закупок сохранятся.{" "}
              {factor && Number(factor) > 0
                ? "Цена за базовую единицу станет равна цене упаковки / " +
                  compactDecimal(factor)
                : "Историческая фасовка сохранится."}
            </p>
            {factor &&
              Number(factor) > 0 &&
              history.flatMap((i) =>
                i.lines
                  .filter((l) => selected.includes(l.id))
                  .map((l) => (
                    <p key={l.id} className="muted">
                      № {i.number}:{" "}
                      {l.factor
                        ? money(Math.round(l.unit_price / Number(l.factor)))
                        : "неизвестно"}{" "}
                      → {money(Math.round(l.unit_price / Number(factor)))} /{" "}
                      {material.unit}
                    </p>
                  )),
              )}
            <button
              className="secondary"
              type="button"
              disabled={busy || disabled || (!target && !newName.trim())}
              onClick={() => onMove(target, newName, selected, factor)}
            >
              Применить к выбранным строкам
            </button>
          </section>
        )}
      </div>
      <div className="modal-footer">
        <span className="muted">Изменения попадут в журнал</span>
        {onDelete && (
          <button
            type="button"
            className="secondary"
            disabled={busy || disabled}
            onClick={onDelete}
          >
            Удалить карточку
          </button>
        )}
        <button className="primary" disabled={busy || disabled}>
          Сохранить карточку
        </button>
      </div>
    </form>
  );
}

export default App;
