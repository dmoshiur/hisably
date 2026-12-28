"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { authClient, type SessionUser } from "@/lib/auth-client";
import { HisablyLocalDB } from "@/lib/offline-db";
import { migrateLegacyData } from "@/lib/legacy";
import { SyncManager, type SyncStatus } from "@/lib/sync";
import {
  activePeople,
  activeTransactions,
  calculateTotals,
  formatMoney,
  fromMinor,
  localDateString,
  personDue,
  toMinor,
  TRANSACTION_LABELS,
} from "@/lib/money";
import { makeBackup, parseBackup } from "@/lib/backup";
import type { PersonRecord, SettingsRecord, TransactionRecord, TransactionType } from "@/lib/types";

type PageId = "home" | "transactions" | "people" | "reports" | "settings";
const TYPE_ICONS: Record<TransactionType, string> = { income: "＋", expense: "−", lend: "↙", borrow: "↗", receive: "✓", repay: "↗" };

function newId() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function TransactionRow({ transaction, onDelete }: { transaction: TransactionRecord; onDelete: (transaction: TransactionRecord) => void }) {
  const positive = ["income", "borrow", "receive"].includes(transaction.type);
  const title = transaction.note || transaction.category || TRANSACTION_LABELS[transaction.type];
  return (
    <div className="tx">
      <div className="txicon">{TYPE_ICONS[transaction.type] || "•"}</div>
      <div className="txmain">
        <strong>{title}</strong>
        <small>{transaction.person || transaction.category || TRANSACTION_LABELS[transaction.type]} · {transaction.date}</small>
      </div>
      <div className={`amount ${positive ? "pos" : "neg"}`}>{positive ? "+" : "−"}{formatMoney(transaction.amountMinor)}</div>
      <button className="delete-tx" type="button" aria-label="Delete transaction" title="Delete transaction" onClick={() => onDelete(transaction)}>×</button>
    </div>
  );
}

export function HisablyApp({ user, onlineSession, onSignedOut }: { user: SessionUser; onlineSession: boolean; onSignedOut: () => void }) {
  const dbRef = useRef<HisablyLocalDB | null>(null);
  const syncRef = useRef<SyncManager | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [loading, setLoading] = useState(true);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [people, setPeople] = useState<PersonRecord[]>([]);
  const [settings, setSettings] = useState<SettingsRecord>({ userId: user.id, openingBalanceMinor: 0, theme: "light", updatedAt: new Date(0).toISOString() });
  const [status, setStatus] = useState<SyncStatus>({ state: "idle", pending: 0 });
  const [online, setOnline] = useState(() => typeof navigator === "undefined" ? true : navigator.onLine);
  const [page, setPage] = useState<PageId>("home");
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [openingValue, setOpeningValue] = useState("0");
  const [txOpen, setTxOpen] = useState(false);
  const [txType, setTxType] = useState<TransactionType>("income");
  const [personOpen, setPersonOpen] = useState(false);
  const [toast, setToast] = useState("");

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 3500);
  }, []);

  const loadData = useCallback(async () => {
    const db = dbRef.current;
    if (!db) return;
    const [nextTransactions, nextPeople, nextSettings, pending] = await Promise.all([
      db.getTransactions(), db.getPeople(), db.getSettings(), db.getPendingCount(),
    ]);
    setTransactions(nextTransactions);
    setPeople(nextPeople);
    setSettings(nextSettings);
    setOpeningValue(fromMinor(nextSettings.openingBalanceMinor));
    setStatus((current) => ({ ...current, pending }));
  }, []);

  useEffect(() => {
    let cancelled = false;
    const db = new HisablyLocalDB(user.id);
    dbRef.current = db;
    (async () => {
      try {
        await migrateLegacyData(db);
        if (cancelled) return;
        await loadData();
        if (cancelled) return;
        const manager = new SyncManager(db, (nextStatus) => {
          if (cancelled) return;
          setStatus(nextStatus);
          if (nextStatus.state === "synced") void loadData();
        });
        syncRef.current = manager;
        setLoading(false);
        if (onlineSession && navigator.onLine) void manager.sync();
        else void manager.refreshStatus();
      } catch (error) {
        if (!cancelled) {
          setLoading(false);
          notify(error instanceof Error ? error.message : "Could not open local data");
        }
      }
    })();
    return () => {
      cancelled = true;
      db.close();
      if (dbRef.current === db) dbRef.current = null;
      syncRef.current = null;
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, [loadData, notify, onlineSession, user.id]);

  useEffect(() => {
    document.body.classList.toggle("dark", settings.theme === "dark");
    localStorage.setItem("hisably_theme", settings.theme);
  }, [settings.theme]);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      if (onlineSession) void syncRef.current?.sync().then(() => loadData());
      else void syncRef.current?.refreshStatus();
    };
    const onOffline = () => {
      setOnline(false);
      setStatus((current) => ({ ...current, state: "offline", message: "You are offline. Changes are safe on this device." }));
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    const interval = window.setInterval(() => {
      if (onlineSession && navigator.onLine) void syncRef.current?.sync().then(() => loadData());
    }, 30_000);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.clearInterval(interval);
    };
  }, [loadData, onlineSession]);

  const totals = useMemo(() => calculateTotals(activeTransactions(transactions), settings), [transactions, settings]);
  const active = useMemo(() => activeTransactions(transactions), [transactions]);
  const recent = useMemo(() => [...active].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)).slice(0, 5), [active]);
  const visible = useMemo(() => {
    const search = query.trim().toLowerCase();
    return [...active]
      .filter((transaction) => filter === "all" || transaction.type === filter)
      .filter((transaction) => !search || [transaction.note, transaction.person, transaction.category, transaction.type].join(" ").toLowerCase().includes(search))
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }, [active, filter, query]);
  const peopleBalances = useMemo(() => {
    const map = new Map<string, { name: string; receive: number; pay: number }>();
    const ensure = (name: string) => {
      const key = name.trim().toLowerCase();
      if (!key) return null;
      if (!map.has(key)) map.set(key, { name: name.trim(), receive: 0, pay: 0 });
      return map.get(key)!;
    };
    activePeople(people).forEach((person) => ensure(person.name));
    active.forEach((transaction) => {
      const person = ensure(transaction.person);
      if (!person) return;
      if (transaction.type === "lend") person.receive += transaction.amountMinor;
      if (transaction.type === "receive") person.receive -= transaction.amountMinor;
      if (transaction.type === "borrow") person.pay += transaction.amountMinor;
      if (transaction.type === "repay") person.pay -= transaction.amountMinor;
    });
    return Array.from(map.values()).filter((person) => person.receive !== 0 || person.pay !== 0 || activePeople(people).some((saved) => saved.name.toLowerCase() === person.name.toLowerCase()));
  }, [active, people]);

  function showPage(id: PageId) {
    setPage(id);
    if (id === "settings") setOpeningValue(fromMinor(settings.openingBalanceMinor));
  }

  function openTransaction(type: TransactionType = "income") {
    setTxType(type);
    setTxOpen(true);
  }

  async function saveTransaction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const db = dbRef.current;
    if (!db) return;
    const form = new FormData(event.currentTarget);
    const type = String(form.get("type")) as TransactionType;
    const amountMinor = toMinor(String(form.get("amount") || ""));
    const person = String(form.get("person") || "").trim();
    const date = String(form.get("date") || localDateString());
    if (!(amountMinor > 0)) return notify("Enter an amount greater than zero.");
    if (["lend", "borrow", "receive", "repay"].includes(type) && !person) return notify("Enter the person name for this transaction.");
    if (["receive", "repay"].includes(type)) {
      const due = personDue(active, person, type === "receive" ? "receivable" : "payable");
      if (amountMinor > due && !window.confirm("This amount is greater than the recorded due. Save anyway?")) return;
    }
    const now = new Date().toISOString();
    const record: TransactionRecord = {
      id: newId(), userId: user.id, type, amountMinor, person,
      category: String(form.get("category") || "").trim(), date,
      note: String(form.get("note") || "").trim(), createdAt: now, updatedAt: now, deletedAt: null,
    };
    try {
      await db.writeRecord("transaction", record);
      if (person && !people.some((saved) => saved.name.toLowerCase() === person.toLowerCase() && !saved.deletedAt)) {
        await db.writeRecord("person", { id: newId(), userId: user.id, name: person, phone: "", createdAt: now, updatedAt: now, deletedAt: null });
      }
      setTxOpen(false);
      await loadData();
      if (onlineSession) void syncRef.current?.sync();
      notify(navigator.onLine ? "Transaction saved and sync started." : "Transaction saved offline. It will sync later.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not save transaction");
    }
  }

  async function deleteTransaction(transaction: TransactionRecord) {
    if (!window.confirm("Delete this transaction? The change will sync to your other devices.")) return;
    const db = dbRef.current;
    if (!db) return;
    const now = new Date().toISOString();
    await db.writeRecord("transaction", { ...transaction, updatedAt: now, deletedAt: now }, "delete");
    await loadData();
    if (onlineSession) void syncRef.current?.sync();
    notify("Transaction deleted.");
  }

  async function savePerson(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const db = dbRef.current;
    if (!db) return;
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") || "").trim();
    if (!name) return notify("Enter a person name.");
    if (people.some((person) => person.name.toLowerCase() === name.toLowerCase() && !person.deletedAt)) return notify("This person is already saved.");
    const now = new Date().toISOString();
    await db.writeRecord("person", { id: newId(), userId: user.id, name, phone: String(form.get("phone") || "").trim(), createdAt: now, updatedAt: now, deletedAt: null });
    setPersonOpen(false);
    await loadData();
    if (onlineSession) void syncRef.current?.sync();
    notify("Person saved.");
  }

  async function saveOpeningBalance() {
    const db = dbRef.current;
    if (!db || !Number.isFinite(Number(openingValue))) return notify("Enter a valid opening balance.");
    const record: SettingsRecord = { ...settings, openingBalanceMinor: toMinor(openingValue), updatedAt: new Date().toISOString() };
    await db.writeRecord("settings", record);
    await loadData();
    if (onlineSession) void syncRef.current?.sync();
    notify("Opening balance saved.");
  }

  async function toggleTheme() {
    const db = dbRef.current;
    if (!db) return;
    const record: SettingsRecord = { ...settings, theme: settings.theme === "dark" ? "light" : "dark", updatedAt: new Date().toISOString() };
    await db.writeRecord("settings", record);
    setSettings(record);
    if (onlineSession) void syncRef.current?.sync();
  }

  async function syncNow() {
    if (!onlineSession) return notify("Sign in again when you are online to sync this account.");
    const result = await syncRef.current?.sync();
    await loadData();
    if (result) notify("Your data is synced with Turso.");
    else notify(status.message || "Could not sync. Your local changes are still safe.");
  }

  function exportBackup() {
    const blob = new Blob([JSON.stringify(makeBackup(active, activePeople(people), settings), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `hisably-backup-${localDateString()}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify("Backup exported.");
  }

  async function importBackup(file: File) {
    const db = dbRef.current;
    if (!db) return;
    try {
      const parsed = parseBackup(JSON.parse(await file.text()), user.id);
      if (!window.confirm("Importing will replace the current records on this device and queue the changes for sync. Continue?")) return;
      await db.replaceData(parsed);
      await loadData();
      if (onlineSession) void syncRef.current?.sync();
      notify("Backup restored. Sync has been queued.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Invalid Hisably backup file.");
    }
  }

  async function clearData() {
    if (!window.confirm("Delete all transactions, people, and opening balance from this app? Export a backup first if needed.")) return;
    const db = dbRef.current;
    if (!db) return;
    await db.clearLocalData();
    await loadData();
    if (onlineSession) void syncRef.current?.sync();
    notify("App data cleared. The changes are queued for sync.");
  }

  async function signOut() {
    if (status.pending > 0 && onlineSession && navigator.onLine) await syncRef.current?.sync();
    try { await authClient.signOut(); } catch { /* Local sign-out still proceeds offline. */ }
    localStorage.removeItem("hisably_offline_profile");
    onSignedOut();
  }

  if (loading) return <div className="loading-screen">Loading your money…</div>;

  const syncLabel = !online ? "Offline" : status.state === "syncing" ? "Syncing…" : status.pending > 0 ? `${status.pending} pending` : status.state === "error" ? "Sync issue" : onlineSession ? "Synced" : "Local only";
  const syncTitle = status.message || (status.pending ? `${status.pending} changes waiting to sync` : "Sync with Turso");

  return (
    <div className="app">
      <header className="top">
        <div className="brand-lockup">
          <Image src="/icon-192.png" alt="Hisably logo" width={56} height={56} className="brand-logo" unoptimized />
          <div><div className="brand">Hisably<span>.</span></div><div className="tag">Your Money. Your Control.</div></div>
        </div>
        <div className="top-actions">
          <button className="sync-btn" data-state={status.state} onClick={syncNow} title={syncTitle}><span className="sync-dot" /><span className="sync-label">{syncLabel}</span></button>
          <button className="icon-btn" id="themeBtn" aria-label="Toggle theme" onClick={toggleTheme}>{settings.theme === "dark" ? "☀" : "☾"}</button>
        </div>
      </header>

      <main>
        <section className={`page ${page === "home" ? "active" : ""}`} id="home">
          <div className="balance">
            <div className="balance-label">AVAILABLE BALANCE</div><div className="balance-value">{formatMoney(totals.balance)}</div>
            <div className="balance-foot"><div><small>Total Income</small><strong className="green">{formatMoney(totals.income)}</strong></div><div><small>Total Expense</small><strong className="red">{formatMoney(totals.expense)}</strong></div></div>
          </div>
          <div className="section-head"><h2>Money Overview</h2><span className="muted small">All-time</span></div>
          <div className="stats">
            <div className="stat"><div className="ico">↙</div><label>Money to Receive</label><strong>{formatMoney(totals.receivable)}</strong></div>
            <div className="stat"><div className="ico">↗</div><label>Money to Pay</label><strong>{formatMoney(totals.payable)}</strong></div>
          </div>
          <div className="section-head"><h2>Quick Actions</h2></div>
          <div className="actions">
            {(["income", "expense", "lend", "borrow", "receive", "repay"] as TransactionType[]).map((type) => <button className="action" key={type} onClick={() => openTransaction(type)}><b>{TYPE_ICONS[type]}</b>{TRANSACTION_LABELS[type]}</button>)}
          </div>
          <div className="section-head"><h2>Recent Transactions</h2><button className="secondary" onClick={() => showPage("transactions")}>See all</button></div>
          <div className="panel">{recent.length ? recent.map((transaction) => <TransactionRow key={transaction.id} transaction={transaction} onDelete={deleteTransaction} />) : <div className="empty">No transactions yet.<br />Add your first income or expense.</div>}</div>
        </section>

        <section className={`page ${page === "transactions" ? "active" : ""}`} id="transactions">
          <div className="section-head"><h2>Transactions</h2><button className="primary" onClick={() => openTransaction()}>＋ Add New</button></div>
          <input className="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search note, person or category…" aria-label="Search transactions" />
          <div className="pillrow" style={{ margin: "12px 0" }}>
            {[["all", "All"], ["income", "Income"], ["expense", "Expense"], ["lend", "Given"], ["borrow", "Borrowed"], ["receive", "Received"], ["repay", "Repaid"]].map(([value, label]) => <button key={value} className={`pill ${filter === value ? "active" : ""}`} onClick={() => setFilter(value)}>{label}</button>)}
          </div>
          <div className="panel">{visible.length ? visible.map((transaction) => <TransactionRow key={transaction.id} transaction={transaction} onDelete={deleteTransaction} />) : <div className="empty">No matching transactions found.</div>}</div>
        </section>

        <section className={`page ${page === "people" ? "active" : ""}`} id="people">
          <div className="section-head"><h2>People & Due</h2><button className="primary" onClick={() => setPersonOpen(true)}>＋ Person</button></div>
          <div className="stats" style={{ marginBottom: 14 }}><div className="stat"><label>Total to Receive</label><strong>{formatMoney(totals.receivable)}</strong></div><div className="stat"><label>Total to Pay</label><strong>{formatMoney(totals.payable)}</strong></div></div>
          <div className="panel">{peopleBalances.length ? peopleBalances.map((person) => <div className="personrow" key={person.name.toLowerCase()}><div><strong>{person.name}</strong><small>To receive: {formatMoney(person.receive)} · To pay: {formatMoney(person.pay)}</small></div><span className="amount">{formatMoney(person.receive - person.pay)}</span></div>) : <div className="empty">No outstanding dues.<br />Add a transaction with a person name to track dues.</div>}</div>
          <p className="muted small">People appear here when you record a transaction with their name.</p>
        </section>

        <section className={`page ${page === "reports" ? "active" : ""}`} id="reports">
          <div className="section-head"><h2>Reports</h2></div>
          <div className="panel">
            <div className="personrow"><strong>Opening balance</strong><b>{formatMoney(settings.openingBalanceMinor)}</b></div>
            <div className="personrow"><strong>Total income</strong><b className="pos">{formatMoney(totals.income)}</b></div>
            <div className="personrow"><strong>Total expense</strong><b className="neg">{formatMoney(totals.expense)}</b></div>
            <div className="personrow"><strong>Available balance</strong><b>{formatMoney(totals.balance)}</b></div>
            <div className="personrow"><strong>Net receivable</strong><b>{formatMoney(totals.receivable)}</b></div>
            <div className="personrow"><strong>Net payable</strong><b>{formatMoney(totals.payable)}</b></div>
          </div>
          <div className="section-head"><h2>Transaction Breakdown</h2></div>
          <div className="panel">{(Object.keys(TRANSACTION_LABELS) as TransactionType[]).map((type) => <div className="personrow" key={type}><span>{TRANSACTION_LABELS[type]}</span><b>{formatMoney(totals[type])}</b></div>)}</div>
        </section>

        <section className={`page ${page === "settings" ? "active" : ""}`} id="settings">
          <div className="section-head"><h2>Settings & Backup</h2></div>
          <div className="panel"><div className="account-card"><div className="avatar">{user.name ? user.name.charAt(0).toUpperCase() : <Image src="/hisably-logo.png" alt="Hisably logo" width={44} height={44} className="avatar-logo" unoptimized />}</div><div><strong>{user.name || "Hisably user"}</strong><small>{user.email}</small></div></div><div style={{ height: 14 }} /><button className="secondary full" onClick={signOut}>Sign out</button></div>
          <div className="section-head"><h2>Cloud Sync</h2></div>
          <div className="panel"><div className="notice">{onlineSession ? "Your records sync to your private Turso database when you are online." : "You are using the last signed-in profile offline. Sign in again online to sync."}</div><p className="muted small">{status.message || syncTitle}</p><button className="secondary full" onClick={syncNow} disabled={!online || status.state === "syncing"}>{status.state === "syncing" ? "Syncing…" : "Sync now"}</button></div>
          <div className="section-head"><h2>Opening Balance (৳)</h2></div>
          <div className="panel"><div className="field"><input aria-label="Opening balance" type="number" step="0.01" value={openingValue} onChange={(event) => setOpeningValue(event.target.value)} placeholder="0" /></div><button className="primary full" onClick={saveOpeningBalance}>Save Opening Balance</button></div>
          <div className="section-head"><h2>Data Backup</h2></div>
          <div className="panel"><p className="muted small">Export a backup file regularly. Keep it somewhere safe. Import it to restore your records on this phone or another device.</p><button className="secondary full" onClick={exportBackup}>↓ Export Backup (JSON)</button><div style={{ height: 9 }} /><label className="secondary full" style={{ display: "block", textAlign: "center" }}>↑ Import Backup (JSON)<input type="file" accept=".json,application/json" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) void importBackup(file); event.target.value = ""; }} /></label></div>
          <div className="section-head"><h2>Privacy & Storage</h2></div>
          <div className="panel"><div className="notice">Records are stored in this app&apos;s private IndexedDB database. When online, authenticated changes sync to Turso. Clearing app data can erase local copies, so export backups regularly.</div></div>
          <div className="section-head"><h2>Danger Zone</h2></div>
          <div className="panel"><button className="danger-btn full" onClick={clearData}>Delete All App Data</button></div>
          <p className="app-footer muted small">
            <Image src="/icon-192.png" alt="" width={20} height={20} className="footer-logo" unoptimized />
            <span>Hisably v0.1 · Offline-first money manager</span>
          </p>
        </section>
      </main>

      <nav className="nav"><div className="navinner">
        {(["home", "transactions", "people", "reports", "settings"] as PageId[]).map((id) => <button key={id} className={page === id ? "active" : ""} onClick={() => showPage(id)}><span>{{ home: "⌂", transactions: "▤", people: "♙", reports: "▥", settings: "⚙" }[id]}</span>{{ home: "Home", transactions: "History", people: "People", reports: "Reports", settings: "Settings" }[id]}</button>)}
      </div></nav>

      {txOpen && <div className="modalback show" onMouseDown={(event) => { if (event.target === event.currentTarget) setTxOpen(false); }}><div className="modal" role="dialog" aria-modal="true" aria-labelledby="tx-title"><div className="modalhead"><h2 id="tx-title">Add {TRANSACTION_LABELS[txType]}</h2><button className="close" type="button" onClick={() => setTxOpen(false)}>×</button></div><form key={txType} onSubmit={saveTransaction}>
        <div className="field"><label htmlFor="type">Transaction Type</label><select id="type" name="type" defaultValue={txType} required>{(Object.keys(TRANSACTION_LABELS) as TransactionType[]).map((type) => <option value={type} key={type}>{TRANSACTION_LABELS[type]}</option>)}</select></div>
        <div className="field"><label htmlFor="amount">Amount (৳) *</label><input id="amount" name="amount" type="number" min="0.01" step="0.01" required placeholder="Enter amount" autoFocus /></div>
        <div className="field"><label htmlFor="person">Person Name</label><input id="person" name="person" placeholder="Who is involved?" /></div>
        <div className="formgrid"><div className="field"><label htmlFor="category">Category</label><input id="category" name="category" placeholder="e.g. Food, Salary" /></div><div className="field"><label htmlFor="date">Date</label><input id="date" name="date" type="date" defaultValue={localDateString()} required /></div></div>
        <div className="field"><label htmlFor="note">Note (optional)</label><textarea id="note" name="note" rows={2} placeholder="Add a short note…" /></div>
        <button className="primary full" type="submit">Save Transaction</button>
      </form></div></div>}

      {personOpen && <div className="modalback show" onMouseDown={(event) => { if (event.target === event.currentTarget) setPersonOpen(false); }}><div className="modal" role="dialog" aria-modal="true" aria-labelledby="person-title"><div className="modalhead"><h2 id="person-title">Add Person</h2><button className="close" type="button" onClick={() => setPersonOpen(false)}>×</button></div><form onSubmit={savePerson}><div className="field"><label htmlFor="new-person-name">Person Name *</label><input id="new-person-name" name="name" required placeholder="Enter name" autoFocus /></div><div className="field"><label htmlFor="new-person-phone">Phone (optional)</label><input id="new-person-phone" name="phone" placeholder="Phone number" /></div><button className="primary full" type="submit">Save Person</button></form></div></div>}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
