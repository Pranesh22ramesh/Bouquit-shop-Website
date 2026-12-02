import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, download } from './api';
import { discardOfflineDraft, readOfflineDraft, saveOfflineDraft, unlockOfflineDraft } from './offlineDraft';
import './style.css';

const views = ['Dashboard', 'New Bill', 'Customers', 'Credit & Balance', 'Bill History', 'Products', 'Expenses', 'Daily Closing', 'Sales Analytics', 'WhatsApp Logs', 'Audit History', 'Settings'];
const methods = ['Cash', 'UPI', 'Card', 'Bank transfer', 'Other'];
const format = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const display = (paise) => format.format(paise / 100);
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata', dateStyle: 'short' }).format(new Date());
const params = (values) => new URLSearchParams(Object.entries(values).filter(([, value]) => value)).toString();
const emptyLine = () => ({ key: crypto.randomUUID(), name: '', quantity: '1', rate: '', description: '' });

function useLoad(path, revision = 0) {
  const [state, setState] = useState({});
  useEffect(() => {
    if (!path) return;
    const abort = new AbortController();
    api(path, { signal: abort.signal })
      .then((data) => setState({ path, revision, data }))
      .catch((error) => { if (!abort.signal.aborted) setState({ path, revision, error }); });
    return () => abort.abort();
  }, [path, revision]);
  return state.path === path && state.revision === revision ? state : {};
}

function useSubmit() {
  const [state, setState] = useState({ busy: false, error: '', notice: '' });
  const active = React.useRef(false);
  async function run(task, notice = '') {
    if (active.current) return;
    active.current = true;
    setState({ busy: true, error: '', notice: '' });
    try {
      await task();
      setState({ busy: false, error: '', notice });
    } catch (error) {
      setState({ busy: false, error: error.message, notice: '' });
    } finally {
      active.current = false;
    }
  }
  return { ...state, run };
}

function Status({ error, notice }) {
  return <>{error && <p className="error" role="alert">{error.message || error}</p>}{notice && <p className="notice" role="status">{notice}</p>}</>;
}
function Data({ state, children }) {
  if (state.error) return <Status error={state.error} />;
  return state.data ? children(state.data) : <p role="status">Loading…</p>;
}
function Field({ label, children, ...props }) {
  return <label>{label}{children || <input {...props} />}</label>;
}
function Methods({ value }) {
  return <Field label="Payment method"><select name="method" defaultValue={value || 'Cash'}>{methods.map((method) => <option key={method}>{method}</option>)}</select></Field>;
}
function Amount(props) {
  return <Field inputMode="decimal" pattern="[0-9]+([.][0-9]{1,2})?" placeholder="0.00" {...props} />;
}
function Pages({ page, count, setPage }) {
  return <div className="actions">
    {page > 1 && <button onClick={() => setPage(page - 1)}>Previous page</button>}
    {count === 50 && <button onClick={() => setPage(page + 1)}>Next page</button>}
  </div>;
}

function SignIn({ onSignIn }) {
  const action = useSubmit();
  return <main className="sign-in">
    <Brand />
    <section className="card">
      <h1>Owner sign-in</h1>
      <form onSubmit={(event) => {
        event.preventDefault();
        const body = Object.fromEntries(new FormData(event.currentTarget));
        action.run(async () => onSignIn(await api('/session', { method: 'POST', body })));
      }}>
        <Field label="Email" type="email" name="email" autoComplete="username" maxLength={100} required />
        <Field label="Password" type="password" name="password" autoComplete="current-password" required />
        <Field label="Authenticator or recovery code" name="code" autoComplete="one-time-code" maxLength={32} required />
        <Status {...action} />
        <button className="primary" disabled={action.busy}>Sign in</button>
      </form>
      <p><a href="https://karurflowershop.vercel.app/forgot-password">Recover your shop password</a></p>
    </section>
  </main>;
}

function Brand() {
  return <div className="brand"><strong>Midhunya’s Petals</strong><span>Billing · Karur</span></div>;
}

function NewBillScreen({ onCreated, online, replacement, ownerId }) {
  const [selected, setSelected] = useState(replacement);
  const [revision, setRevision] = useState(0);
  const [reset, setReset] = useState(0);
  const state = useLoad('/drafts', revision);
  const action = useSubmit();
  const recovery = useSubmit();
  const [stored, setStored] = useState(() => {
    try { return readOfflineDraft(); } catch { return null; }
  });
  const passphrase = React.useRef(null);
  const reload = () => setRevision((value) => value + 1);
  const open = (draft) => { setSelected(draft); setReset((value) => value + 1); };
  return <>
    {selected?.body.replaces && <p className="notice">Replacement invoice for the voided bill. Review the items and payment before finalizing.</p>}
    <details className="card">
      <summary>Saved drafts</summary>
      <Data state={state}>{(saved) => saved.length ? <ul className="listing">{saved.map((draft) => (
        <li key={draft.id}>
          <div><strong>{draft.body.customerName || 'Draft bill'}</strong><br />
            <time dateTime={draft.updatedAt}>{new Date(draft.updatedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</time>
          </div>
          <div className="actions">
            <button onClick={() => open(draft)}>Open</button>
            <button disabled={action.busy || !online} onClick={() => {
              if (!window.confirm('Discard this saved draft?')) return;
              action.run(async () => {
                await api('/drafts/' + draft.id, { method: 'DELETE', body: { version: draft.version } });
                if (selected?.id === draft.id) open(null);
                reload();
              }, 'Draft discarded.');
            }}>Discard</button>
          </div>
        </li>
      ))}</ul> : <p>No saved drafts.</p>}</Data>
      <Status {...action} />
      {selected && <button onClick={() => open(null)}>Start another bill</button>}
    </details>
    {stored && <details className="card">
      <summary>Recover encrypted draft</summary>
      <form onSubmit={(event) => {
        event.preventDefault();
        const input = passphrase.current;
        const secret = input.value;
        input.value = '';
        recovery.run(async () => {
          const draft = await unlockOfflineDraft(ownerId, secret, stored);
          open({ ...draft, localCopy: stored });
        }, 'Draft recovered. Save it to sync your changes.');
      }}>
        <label>Draft passphrase<input ref={passphrase} type="password" autoComplete="off" maxLength={128} required /></label>
        <div className="actions">
          <button disabled={recovery.busy}>Unlock draft</button>
          <button type="button" disabled={recovery.busy} onClick={() => {
            if (!window.confirm('Remove this encrypted draft from this browser?')) return;
            recovery.run(() => { discardOfflineDraft(stored); setStored(null); });
          }}>Remove encrypted copy</button>
        </div>
      </form>
      <Status {...recovery} />
    </details>}
    <NewBill key={reset} savedDraft={selected} onCreated={onCreated} online={online} onSaved={reload}
      ownerId={ownerId} stored={stored} setStored={setStored} />
  </>;
}

function NewBill({ onCreated, savedDraft, online, onSaved, ownerId, stored, setStored }) {
  const initial = savedDraft?.body || {};
  const [kind, setKind] = useState(initial.kind || 'cash');
  const [lines, setLines] = useState(() => initial.lines?.map((line) => ({ ...line, key: crypto.randomUUID() })) || [emptyLine()]);
  const [search, setSearch] = useState('');
  const [customerId, selectCustomer] = useState(initial.customerId || '');
  const [requestId] = useState(() => savedDraft?.id || crypto.randomUUID());
  const [version, setVersion] = useState(savedDraft?.version || 0);
  const [queued, setQueued] = useState(savedDraft?.localCopy ? initial : null);
  const [localCopy, setLocalCopy] = useState(savedDraft?.localCopy || null);
  const form = React.useRef(null);
  const passphrase = React.useRef(null);
  const customers = useLoad('/customers?' + params({ search }));
  const products = useLoad('/products');
  const action = useSubmit();
  const replace = (key, values) => setLines((current) => current.map((line) => line.key === key ? { ...line, ...values } : line));
  const total = lines.reduce((sum, line) => sum + Number(line.quantity) * Math.round(Number(line.rate) * 100), 0);

  function formFields() {
    const { confirmDuplicate, ...fields } = Object.fromEntries(new FormData(form.current));
    return { ...fields, customerId, confirmDuplicate: confirmDuplicate === 'on', kind, replaces: initial.replaces || undefined,
      lines: lines.map(({ key, ...line }) => line) };
  }

  async function persist(snapshot) {
    const result = await api('/drafts/' + requestId, { method: 'PUT', body: { version, body: snapshot } });
    setVersion(result.version);
    setQueued(null);
    if (localCopy) {
      try {
        discardOfflineDraft(localCopy);
        setStored(readOfflineDraft());
      } catch { /* The server copy is already safe. */ }
      setLocalCopy(null);
    }
    onSaved();
  }

  const previousOnline = React.useRef(online);
  useEffect(() => {
    const reconnected = online && !previousOnline.current;
    previousOnline.current = online;
    if (reconnected && queued) action.run(() => persist(queued), 'Offline draft synced.');
  }, [online, queued]);

  useEffect(() => {
    if (!queued || localCopy) return;
    const warn = (event) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [queued, localCopy]);

  function submit(event) {
    event.preventDefault();
    const body = formFields();
    action.run(async () => {
      const bill = await api('/invoices', {
        method: 'POST', body: { ...body, requestId, draftVersion: version,
          lines: body.lines.map((line) => ({ ...line, quantity: Number(line.quantity) })),
        },
      });
      onCreated(bill);
    });
  }

  return <form ref={form} className="split draft-form" onSubmit={submit}>
    <div className="stack">
      <section className="card">
        <h2>Customer</h2>
        <Field label="Search name or phone" value={search} onChange={(event) => { setSearch(event.target.value); selectCustomer(''); }} maxLength={100} />
        <Field label="Customer record"><select value={customerId} onChange={(event) => selectCustomer(event.target.value)}>
          <option value="">New customer</option>
          {customerId && !customers.data?.some((customer) => customer.id === customerId) &&
            <option value={customerId}>Saved customer</option>}
          {(customers.data || []).map((customer) => <option key={customer.id} value={customer.id}>{customer.name} · {customer.phone}</option>)}
        </select></Field>
        {customers.error && <Status error={customers.error} />}
        {!customerId && <>
          <div className="grid"><Field label="Name" name="customerName" defaultValue={initial.customerName} maxLength={100} required /><Field label="Phone" name="customerPhone" defaultValue={initial.customerPhone} type="tel" maxLength={30} required /></div>
          <label className="check"><input type="checkbox" name="confirmDuplicate" defaultChecked={initial.confirmDuplicate} />Create a separate record if this phone is already on file</label>
        </>}
      </section>
      <section className="card">
        <h2>Items</h2>
        <datalist id="products">{(products.data || []).filter(({ archived }) => !archived).map(({ id, name }) => <option key={id} value={name} />)}</datalist>
        {lines.map((line, index) => <fieldset key={line.key}>
          <legend>Item {index + 1}</legend>
          <div className="item-fields">
            <Field label="Particulars" list="products" value={line.name} maxLength={120} required onChange={(e) => replace(line.key, { name: e.target.value })} />
            <Field label="Quantity" type="number" min="1" max="1000" required value={line.quantity}
              onChange={(e) => replace(line.key, { quantity: e.target.value })} />
            <Amount label="Rate (₹)" required value={line.rate} onChange={(e) => replace(line.key, { rate: e.target.value })} />
          </div>
          <Field label="Description"><textarea maxLength={800} value={line.description} onChange={(e) => replace(line.key, { description: e.target.value })} /></Field>
          {lines.length > 1 && <button type="button" onClick={() => setLines(lines.filter(({ key }) => key !== line.key))}>Remove item {index + 1}</button>}
        </fieldset>)}
        <button type="button" disabled={lines.length >= 100} onClick={() => setLines([...lines, emptyLine()])}>Add item or charge</button>
      </section>
    </div>
    <section className="card sticky">
      <h2>Payment</h2>
      <Field label="Bill date" name="billDate" type="date" defaultValue={initial.billDate || today()} max={today()} required />
      <Field label="Bill type"><select value={kind} onChange={(event) => setKind(event.target.value)}><option value="cash">Cash bill</option><option value="credit">Credit bill</option></select></Field>
      {kind === 'credit' && <div className="grid">
        <Field label="Due date" name="dueDate" type="date" defaultValue={initial.dueDate} required />
        <Amount label="Initial payment (₹)" name="initialPayment" defaultValue={initial.initialPayment || '0.00'} required />
      </div>}
      <Methods value={initial.method} />
      <Field label="Notes"><textarea name="notes" maxLength={800} defaultValue={initial.notes} /></Field>
      <div className="total"><span>Estimated total</span><strong>{display(total)}</strong></div>
      <Status {...action} />
      {queued && <p role="status">{localCopy ? 'Encrypted draft saved on this browser for up to 24 hours. Save the draft when online to sync.'
        : 'Draft queued in this tab. Keep it open until the draft syncs.'}</p>}
      <div className="actions">
        <button className="primary" disabled={action.busy || !online || Boolean(queued)}>Finalize bill</button>
        <button type="button" disabled={action.busy} onClick={() => {
          const snapshot = formFields();
          if (!online) { setQueued(snapshot); return; }
          action.run(() => persist(snapshot), 'Draft saved.');
        }}>Save draft</button>
        {queued && !localCopy && <button type="button" onClick={() => setQueued(null)}>Clear queued save</button>}
      </div>
      {!online && <details>
        <summary>Keep an encrypted copy on this browser</summary>
        <p>Use a separate passphrase to recover the draft after you sign in again. The copy expires after 24 hours.</p>
        <label>New draft passphrase<input ref={passphrase} type="password" autoComplete="new-password" maxLength={128} /></label>
        <button type="button" disabled={action.busy} onClick={() => {
          const secret = passphrase.current.value;
          passphrase.current.value = '';
          if (stored && !window.confirm('Replace the encrypted draft already saved in this browser?')) return;
          const body = formFields();
          action.run(async () => {
            const copy = await saveOfflineDraft(ownerId, secret, { id: requestId, version, body });
            setLocalCopy(copy);
            setStored(copy);
            setQueued(body);
          }, 'Encrypted draft saved.');
        }}>Save encrypted copy</button>
      </details>}
    </section>
  </form>;
}

function InvoiceTable({ bills, onSelect }) {
  if (!bills.length) return <p className="muted">No invoices found.</p>;
  return <div className="table-wrap"><table>
    <thead><tr><th scope="col">Invoice</th><th scope="col">Customer</th><th scope="col">Date</th><th scope="col">Status</th><th scope="col">Total</th><th scope="col">Balance</th></tr></thead>
    <tbody>{bills.map((bill) => <tr key={bill.id}>
      <td><button className="text-button" onClick={() => onSelect(bill.id)}>{bill.number}</button></td>
      <td>{bill.customerName}</td><td>{bill.billDate}</td><td><span className={'badge ' + (bill.balance ? 'credit' : 'paid')}>{bill.status}</span></td>
      <td>{display(bill.total)}</td><td>{display(bill.balance)}</td>
    </tr>)}</tbody>
  </table></div>;
}

function History({ onSelect }) {
  const [filters, setFilters] = useState({ page: 1 });
  const state = useLoad('/invoices?' + params(filters));
  const action = useSubmit();
  const [selected, setSelected] = useState(new Set());
  const { page, ...exportFilters } = filters;
  return <section className="card">
    <form className="filters" onSubmit={(event) => {
      event.preventDefault();
      setFilters({ ...Object.fromEntries(new FormData(event.currentTarget)), page: 1 });
      setSelected(new Set());
    }}>
      <Field label="Search invoices" name="search" placeholder="Name, phone or invoice no." maxLength={100} />
      <Field label="Status"><select name="status"><option value="">All</option>
        {['cash', 'credit', 'paid', 'pending', 'partial', 'void'].map((key) => <option key={key} value={key}>{key}</option>)}
      </select></Field>
      <Field label="From" name="from" type="date" /><Field label="To" name="to" type="date" />
      <button>Apply filters</button>
    </form>
    <Data state={state}>{(bills) => <>
      {bills.length > 0 && <div className="actions">
        <button disabled={action.busy} onClick={() => action.run(() => download('/invoices/export.pdf?' + params(exportFilters), 'filtered-bills.pdf'))}>Download filtered PDF</button>
        <button disabled={!selected.size || action.busy} onClick={() => action.run(() => download('/invoices/export.pdf?' + params({ ids: [...selected].join(',') }), 'selected-bills.pdf'))}>Download selected PDF</button>
      </div>}
      {bills.length > 0 && <details><summary>Select invoices for download</summary>
        <div className="grid">{bills.map((bill) => <label key={bill.id} className="check">
          <input type="checkbox" checked={selected.has(bill.id)} onChange={(event) => {
            const next = new Set(selected);
            if (event.target.checked) next.add(bill.id);
            else next.delete(bill.id);
            setSelected(next);
          }} />{bill.number} · {bill.customerName}
        </label>)}</div>
      </details>}
      <Status {...action} />
      <InvoiceTable bills={bills} onSelect={onSelect} />
      <Pages page={page} count={bills.length} setPage={(next) => { setFilters({ ...filters, page: next }); setSelected(new Set()); }} />
    </>}</Data>
  </section>;
}

function CorrectionForm({ endpoint, title, onSaved }) {
  const action = useSubmit();
  const [requestId] = useState(() => crypto.randomUUID());
  return <details className="correction">
    <summary>{title}</summary>
    <form onSubmit={(event) => {
      event.preventDefault();
      const fields = Object.fromEntries(new FormData(event.currentTarget));
      action.run(async () => {
        await api(endpoint, { method: 'POST', body: { ...fields, requestId } });
        onSaved();
      });
    }}>
      <Field label="Reason"><textarea name="reason" required minLength={3} maxLength={500} /></Field>
      <Field label="Authenticator or recovery code" name="code" autoComplete="one-time-code" maxLength={32} required />
      <Status {...action} />
      <button type="submit" disabled={action.busy}>{title}</button>
    </form>
  </details>;
}

function Invoice({ id, back, onSelect, onReplace }) {
  const [revision, setRevision] = useState(0);
  const state = useLoad('/invoices/' + id, revision);
  const documents = useLoad('/invoices/' + id + '/documents', revision);
  const reload = () => setRevision((value) => value + 1);
  const action = useSubmit();
  return <section className="card">
    <button onClick={back}>Back to bills</button>
    <Data state={state}>{(invoice) => <>
      <h2>{invoice.number} · {invoice.status}</h2>
      <p>{invoice.customerName} · {invoice.customerPhone}</p>
      <p>{invoice.billDate}{invoice.dueDate && ' · Due ' + invoice.dueDate}</p>
      {invoice.voidReason && <p className="notice">Voided on {invoice.voidedOn}. Reason: {invoice.voidReason}</p>}
      {invoice.replaces && <button onClick={() => onSelect(invoice.replaces)}>View original bill</button>}
      {invoice.replacementId && <button onClick={() => onSelect(invoice.replacementId)}>View replacement bill</button>}
      <div className="table-wrap"><table><thead><tr><th>Particulars</th><th>Quantity</th><th>Rate</th><th>Amount</th></tr></thead>
        <tbody>{invoice.lines.map((line, index) => <tr key={index}>
          <td>{line.name}{line.description && <p className="muted">{line.description}</p>}</td>
          <td>{line.quantity}</td><td>{display(line.rate)}</td><td>{display(line.amount)}</td>
        </tr>)}</tbody></table></div>
      <div className="total"><span>Total {display(invoice.total)} · Received {display(invoice.received)}</span><strong>{display(invoice.balance)} due</strong></div>
      {invoice.notes && <p>{invoice.notes}</p>}
      <h3>Payment history</h3>
      {invoice.payments.length ? <ul>{invoice.payments.map((payment) => <li key={payment.id}>
        {payment.paidOn} · {payment.method} · {display(payment.amount)} {payment.notes}
        {payment.reversedOn ? <p>Reversed on {payment.reversedOn}. Reason: {payment.reversalReason}</p>
          : <CorrectionForm endpoint={'/payments/' + payment.id + '/reverse'} title="Record reversal" onSaved={reload} />}
      </li>)}</ul> : <p>No payments recorded.</p>}
      {!invoice.voidedOn && invoice.received === 0 &&
        <CorrectionForm endpoint={'/invoices/' + id + '/void'} title="Void invoice" onSaved={reload} />}
      <div className="actions">
        <button className="primary" disabled={action.busy} onClick={() => action.run(() => download('/invoices/' + id + '/pdf', invoice.number + '.pdf'))}>Download PDF</button>
        {(invoice.voidedOn || invoice.received !== invoice.initialPayment) && <button disabled={action.busy}
          onClick={() => action.run(() => download('/invoices/' + id + '/pdf?copy=original', invoice.number + '-original.pdf'))}>Original PDF</button>}
        {invoice.voidedOn && !invoice.replacementId && <button onClick={() => onReplace(invoice)}>Create replacement</button>}
      </div>
      <details>
        <summary>PDF history</summary>
        <Data state={documents}>{(versions) => versions.length ? <ul>{versions.map((version) => (
          <li key={version.revision}>
            <button disabled={action.busy} className="text-button" onClick={() => action.run(() =>
              download('/invoices/' + id + '/pdf?revision=' + version.revision, invoice.number + '-r' + version.revision + '.pdf'))}>
              Revision {version.revision} · {version.kind}
            </button>
          </li>
        ))}</ul> : <p>This bill has no archived PDF versions.</p>}</Data>
      </details>
      <Status {...action} />
    </>}</Data>
  </section>;
}

function Customers({ credit, onSelect }) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [customer, setCustomer] = useState(null);
  const [revision, setRevision] = useState(0);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const action = useSubmit();
  const state = useLoad('/customers?' + params({ search, page, outstanding: credit ? 'true' : '' }), revision);
  if (customer) return <Customer customer={customer} credit={credit} onSelect={onSelect}
    close={() => { setCustomer(null); setRevision(revision + 1); }} />;
  return <section className="card">
    {!credit && <details>
      <summary>Add a customer</summary>
      <form onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const { confirmDuplicate, ...fields } = Object.fromEntries(new FormData(form));
        action.run(async () => {
          const record = await api('/customers', { method: 'POST', body: { ...fields, requestId, confirmDuplicate: confirmDuplicate === 'on' } });
          form.reset();
          setRequestId(crypto.randomUUID());
          setCustomer(record);
        });
      }}>
        <div className="grid">
          <Field label="Customer name" name="name" required maxLength={100} />
          <Field label="Phone" name="phone" type="tel" required maxLength={30} />
        </div>
        <label className="check"><input type="checkbox" name="confirmDuplicate" />Create a separate record if this phone is already on file</label>
        <Status {...action} />
        <button type="submit" className="primary" disabled={action.busy}>Add customer</button>
      </form>
    </details>}
    <Field label="Search customers" value={search} maxLength={100} onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
    <Data state={state}>{(all) => <>
      {!all.length ? <p>No customers found.</p> : <div className="table-wrap"><table>
        <thead><tr><th>Customer</th><th>Phone</th><th>Bills</th><th>Paid</th><th>Open</th><th>Outstanding</th><th>Overdue</th></tr></thead>
        <tbody>{all.map((record) => <tr key={record.id}>
          <td><button className="text-button" onClick={() => setCustomer(record)}>{record.name}</button></td>
          <td>{record.phone}</td><td>{record.invoices}</td><td>{record.paid}</td><td>{record.pending}</td>
          <td>{display(record.balance)}</td><td>{display(record.overdue)}</td>
        </tr>)}</tbody>
      </table></div>}
      <Pages page={page} count={all.length} setPage={setPage} />
    </>}</Data>
  </section>;
}

function Customer({ customer, credit, close, onSelect }) {
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState(1);
  const state = useLoad('/invoices?' + params({ customerId: customer.id, status: credit ? 'pending' : '', oldest: credit ? 'true' : '', page }), revision);
  const [allocations, setAllocations] = useState({});
  const [requestId, resetRequest] = useState(() => crypto.randomUUID());
  const action = useSubmit();

  function pay(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    action.run(async () => {
      await api('/payments', { method: 'POST', body: { ...body, requestId, customerId: customer.id,
        allocations: Object.entries(allocations).filter(([, amount]) => Number(amount) > 0).map(([invoiceId, amount]) => ({ invoiceId, amount })),
      } });
      setAllocations({});
      resetRequest(crypto.randomUUID());
      setRevision(revision + 1);
    }, 'Payment recorded.');
  }

  return <section className="card">
    <button onClick={close}>Back to customers</button>
    <h2>{customer.name}</h2><p>{customer.phone}</p>
    {!credit && <><CustomerStatement customer={customer} /><CustomerConsent customer={customer} /></>}
    <Data state={state}>{(bills) => <>
      <InvoiceTable bills={bills} onSelect={onSelect} />
      <Pages page={page} count={bills.length} setPage={setPage} />
      {credit && bills.length > 0 && <form onSubmit={pay}>
        <h3>Record a payment</h3>
        <button type="button" onClick={() => setAllocations({ [bills[0].id]: (bills[0].balance / 100).toFixed(2) })}>Fill oldest bill</button>
        <div className="grid">
          {bills.map((bill) => <Amount label={bill.number + ' · ' + display(bill.balance) + ' due ' + bill.dueDate} key={bill.id}
            value={allocations[bill.id] ?? ''} onChange={(event) => setAllocations({ ...allocations, [bill.id]: event.target.value })} />)}
        </div>
        <div className="grid"><Field label="Payment date" type="date" name="paidOn" defaultValue={today()} max={today()} required /><Methods /></div>
        <Field label="Notes"><textarea name="notes" maxLength={800} /></Field>
        <button className="primary" disabled={action.busy || !Object.values(allocations).some((amount) => Number(amount) > 0)}>Record payment</button>
      </form>}
      <Status {...action} />
    </>}</Data>
  </section>;
}

function CustomerStatement({ customer }) {
  const [dates, setDates] = useState(null);
  const endpoint = '/customers/' + customer.id + '/statement';
  const state = useLoad(dates ? endpoint + '?' + params(dates) : null);
  const action = useSubmit();
  return <details>
    <summary>Customer statement</summary>
    <form className="filters" onSubmit={(event) => {
      event.preventDefault();
      setDates(Object.fromEntries(new FormData(event.currentTarget)));
    }}>
      <Field label="Start date" type="date" name="from" defaultValue={today()} required />
      <Field label="End date" type="date" name="to" defaultValue={today()} required />
      <button>View statement</button>
    </form>
    {dates && <Data state={state}>{(item) => <>
      <p>Opening {display(item.opening)} · Billed {display(item.billed)} · Received {display(item.received)} · Closing {display(item.closing)}</p>
      <div className="actions">
        <button disabled={action.busy} onClick={() => action.run(() => download(endpoint + '.pdf?' + params(dates), 'customer-statement.pdf'))}>Download statement PDF</button>
        <button disabled={action.busy} onClick={() => action.run(() => download('/invoices/export.pdf?' + params({ customerId: customer.id }), 'customer-bills.pdf'))}>Download customer bills</button>
      </div>
      <Status {...action} />
    </>}</Data>}
  </details>;
}

function CustomerConsent({ customer }) {
  const [decision, setDecision] = useState('opt-out');
  const action = useSubmit();
  return <details>
    <summary>WhatsApp permission</summary>
    <form onSubmit={(event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const body = Object.fromEntries(new FormData(form));
      action.run(async () => {
        await api('/customers/' + customer.id + '/whatsapp', { method: 'POST', body });
        form.reset();
        setDecision('opt-out');
      }, 'WhatsApp preference saved.');
    }}>
      <Field label="Permission"><select name="decision" value={decision} onChange={(event) => setDecision(event.target.value)}>
        <option value="opt-out">Stop messages</option><option value="opt-in">Allow invoices and payment reminders</option>
      </select></Field>
      {decision === 'opt-in' && <label className="check"><input type="checkbox" required />
        I verified {customer.phone} directly with this customer and they agreed to receive these messages.
      </label>}
      <Field label="Authenticator or recovery code" name="code" autoComplete="one-time-code" maxLength={32} required />
      <Status {...action} />
      <button disabled={action.busy}>Save permission</button>
    </form>
  </details>;
}

const amounts = {
  sales: 'Billed sales', collections: 'Actual collections', outstanding: 'Closing outstanding',
  cashSales: 'Cash sales', creditSales: 'Credit sales', creditCreated: 'Credit created',
  immediateCollections: 'Immediate collections', creditCollections: 'Credit payments received',
  overdueToday: 'Overdue today', expenses: 'Expenses', netMovement: 'Collections less expenses',
};

function analyticsPreset(period) {
  const to = today();
  if (period === 'week') {
    const monday = new Date(to + 'T00:00:00Z');
    monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
    return { from: monday.toISOString().slice(0, 10), to };
  }
  if (period === 'month') return { from: to.slice(0, 8) + '01', to };
  if (period === 'year') return { from: to.slice(0, 4) + '-01-01', to };
  return { from: to, to };
}

function SalesBreakdown({ state }) {
  return <Data state={state}>{({ daily, items, overdueAtClose }) => <>
    <section className="card">
      <h2>Daily sales and collections</h2>
      <p>Overdue at close {display(overdueAtClose)}</p>
      <div className="table-wrap"><table>
        <thead><tr><th scope="col">Date</th><th scope="col">Billed sales</th><th scope="col">Collections</th>
          <th scope="col">Expenses</th><th scope="col">Closing outstanding</th></tr></thead>
        <tbody>{daily.map((row) => <tr key={row.date}><th scope="row">{row.date}</th>
          <td>{display(row.sales)}</td><td>{display(row.collections)}</td>
          <td>{display(row.expenses)}</td><td>{display(row.outstanding)}</td></tr>)}</tbody>
      </table></div>
    </section>
    <section className="card">
      <h2>Sales by invoice item</h2>
      {items.length ? <div className="table-wrap"><table>
        <thead><tr><th scope="col">Item</th><th scope="col">Net quantity</th><th scope="col">Billed sales</th></tr></thead>
        <tbody>{items.map(({ name, quantity, sales }) => <tr key={name}><th scope="row">{name}</th>
          <td>{quantity}</td><td>{display(sales)}</td></tr>)}</tbody>
      </table></div> : <p>No item sales for these dates.</p>}
    </section>
  </>}</Data>;
}

function CashClosing({ day }) {
  const [revision, setRevision] = useState(0);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const state = useLoad('/cash-closing?' + params({ day }), revision);
  const action = useSubmit();
  return <section className="card">
    <h2>Cash reconciliation</h2>
    <Data state={state}>{({ receipts, expenses, records }) => <>
      <p>Cash received {display(receipts)} · Cash expenses {display(expenses)}</p>
      <form onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = Object.fromEntries(new FormData(form));
        action.run(async () => {
          await api('/cash-closing', { method: 'POST', body: { ...fields, day, requestId } });
          setRequestId(crypto.randomUUID());
          setRevision((value) => value + 1);
          form.reset();
        }, 'Cash count recorded.');
      }}>
        <div className="grid">
          <Amount name="opening" label="Opening cash (₹)" required />
          <Amount name="counted" label="Counted cash (₹)" required />
        </div>
        <Field label="Reconciliation note"><textarea name="note" maxLength={500} /></Field>
        <button className="primary" disabled={action.busy}>Record cash count</button>
      </form>
      <Status {...action} />
      {records.length > 0 && <>
        {(records[0].receipts !== receipts || records[0].expenses !== expenses) &&
          <p className="notice">Cash ledger totals changed after the latest count.</p>}
        <div className="table-wrap"><table>
          <thead><tr><th scope="col">Recorded</th><th scope="col">Expected cash</th>
            <th scope="col">Counted cash</th><th scope="col">Difference</th><th scope="col">Note</th></tr></thead>
          <tbody>{records.map((record) => <tr key={record.id}>
            <th scope="row"><time dateTime={record.createdAt}>{new Date(record.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</time></th>
            <td>{display(record.opening + record.receipts - record.expenses)}</td>
            <td>{display(record.counted)}</td><td>{display(record.difference)}</td><td>{record.note}</td>
          </tr>)}</tbody>
        </table></div>
      </>}
    </>}</Data>
  </section>;
}

function Report({ dashboard, analytics, onSelect, revision }) {
  const [range, setRange] = useState({ from: today(), to: today() });
  const [period, setPeriod] = useState('day');
  const [dates, setDates] = useState(range);
  const state = useLoad('/report?' + params(range), revision);
  const breakdown = useLoad(analytics ? '/analytics?' + params(range) : null, revision);
  const latest = useLoad(dashboard ? '/invoices' : null, revision);
  const selected = dashboard ? ['sales', 'collections', 'outstanding', 'overdueToday', 'expenses', 'creditCollections'] : Object.keys(amounts);
  const action = useSubmit();
  return <div className={analytics ? 'analytics-print' : undefined}>
    {!dashboard && <form className="card filters" onSubmit={(event) => {
      event.preventDefault();
      const fields = Object.fromEntries(new FormData(event.currentTarget));
      setRange({ from: fields.from, to: fields.to || fields.from });
    }}>
      {analytics && <Field label="Report period"><select value={period} onChange={(event) => {
        const value = event.target.value;
        setPeriod(value);
        if (value !== 'custom') {
          const next = analyticsPreset(value);
          setDates(next);
          setRange(next);
        }
      }}><option value="day">Today</option><option value="week">This week</option><option value="month">This month</option>
        <option value="year">This year</option><option value="custom">Custom dates</option></select></Field>}
      <Field label={analytics ? 'Start date' : 'Closing date'} name="from" type="date" value={dates.from} onChange={(event) => {
        setDates({ ...dates, from: event.target.value });
        if (analytics) setPeriod('custom');
      }} required />
      {analytics && <Field label="End date" name="to" type="date" value={dates.to} onChange={(event) => {
        setDates({ ...dates, to: event.target.value });
        setPeriod('custom');
      }} required />}
      <button>View report</button>
      <button type="button" disabled={action.busy} onClick={() => action.run(() =>
        download((analytics ? '/analytics.csv?' : '/report.csv?') + params(range), 'sales-report.csv'))}>Download CSV</button>
      {analytics && <button type="button" disabled={!breakdown.data} onClick={() => window.print()}>Print report</button>}
    </form>}
    <Status {...action} />
    <Data state={state}>{(report) => <div className="metrics">
      {selected.map((key) => <div className="card metric" key={key}><span>{amounts[key]}</span><strong>{display(report[key])}</strong></div>)}
    </div>}</Data>
    {analytics && <><p className="report-dates">{range.from} – {range.to}</p><SalesBreakdown state={breakdown} /></>}
    {!dashboard && !analytics && <CashClosing key={range.to} day={range.to} />}
    {dashboard && <section className="card"><h2>Recent bills</h2>
      <Data state={latest}>{(bills) => <InvoiceTable bills={bills.slice(0, 6)} onSelect={onSelect} />}</Data>
    </section>}
  </div>;
}

function Expenses() {
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState(1);
  const [requestId, resetRequest] = useState(() => crypto.randomUUID());
  const state = useLoad('/expenses?page=' + page, revision);
  const action = useSubmit();
  return <>
    <form className="card" onSubmit={(event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const body = Object.fromEntries(new FormData(form));
      action.run(async () => {
        await api('/expenses', { method: 'POST', body: { ...body, requestId } });
        form.reset();
        resetRequest(crypto.randomUUID());
        setRevision(revision + 1);
      }, 'Expense recorded.');
    }}>
      <h2>Record an expense</h2>
      <div className="grid"><Field label="Date" name="spentOn" type="date" defaultValue={today()} max={today()} required />
        <Field label="Category" name="category" maxLength={100} required /><Amount label="Amount (₹)" name="amount" required /><Methods /></div>
      <Field label="Notes"><textarea name="notes" maxLength={800} /></Field>
      <Status {...action} />
      <button className="primary" disabled={action.busy}>Save expense</button>
    </form>
    <section className="card"><h2>Recent expenses</h2>
      <Data state={state}>{(expenses) => <>
        {expenses.length ? <ul className="listing">{expenses.map((item) => <li key={item.id}>
          <span>{item.spentOn} · {item.category} · {item.method}{item.notes && ' · ' + item.notes}</span><strong>{display(item.amount)}</strong>
        </li>)}</ul> : <p>No expenses recorded.</p>}
        <Pages page={page} count={expenses.length} setPage={setPage} />
      </>}</Data>
    </section>
  </>;
}

function Products() {
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState(null);
  const state = useLoad('/products', revision);
  const action = useSubmit();
  return <section className="card">
    <form key={editing?.id || 'new'} onSubmit={(event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const { archived, ...fields } = Object.fromEntries(new FormData(form));
      action.run(async () => {
        await api(editing ? '/products/' + editing.id : '/products', {
          method: editing ? 'PATCH' : 'POST',
          body: editing ? { ...fields, archived: archived === 'on' } : fields,
        });
        form.reset();
        setEditing(null);
        setRevision(revision + 1);
      }, 'Product saved.');
    }}>
      <h2>{editing ? 'Edit product' : 'Add product'}</h2>
      <div className="grid"><Field label="Name" name="name" maxLength={120} defaultValue={editing?.name} required />
        <Field label="Category" name="category" maxLength={100} defaultValue={editing?.category} required /></div>
      {editing && <label className="check"><input type="checkbox" name="archived" defaultChecked={editing.archived} />Archived</label>}
      <Status {...action} />
      <div className="actions"><button className="primary" disabled={action.busy}>Save product</button>
        {editing && <button type="button" onClick={() => setEditing(null)}>Cancel editing</button>}
      </div>
    </form>
    <Data state={state}>{(products) => <ul className="listing">{products.map((product) => <li key={product.id}>
      <span>{product.name} · {product.category}{product.archived ? ' · Archived' : ''}</span>
      <button onClick={() => setEditing(product)}>Edit <span className="sr-only">{product.name}</span></button>
    </li>)}</ul>}</Data>
  </section>;
}

function Audit() {
  const [page, setPage] = useState(1);
  const state = useLoad('/audit?page=' + page);
  return <section className="card"><Data state={state}>{(events) => <>
    {events.length ? <ul className="listing">{events.map((event) => <li key={event.id}><span>{event.action}</span>
      <time dateTime={event.createdAt}>{new Date(event.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</time></li>)}</ul> : <p>No activity recorded.</p>}
    <Pages page={page} count={events.length} setPage={setPage} />
  </>}</Data></section>;
}

function Messages() {
  const state = useLoad('/messages');
  return <section className="card"><Data state={state}>{({ enabled, entries }) => <>
    {!enabled && <p className="notice">WhatsApp automation is disabled. Download PDFs to share through your approved shop channel.</p>}
    {entries.length ? <ul className="listing">{entries.map((event) => <li key={event.id}>
      <span>{event.number} · {event.kind} · {event.status}{event.failure && ' · ' + event.failure}</span>
      <time dateTime={event.changedAt}>{new Date(event.changedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</time>
    </li>)}</ul> : <p>No messages recorded.</p>}
  </>}</Data></section>;
}

function Workspace({ session, signOut }) {
  const [view, setView] = useState('Dashboard');
  const [invoice, setInvoice] = useState(null);
  const [revision, setRevision] = useState(0);
  const [replacement, setReplacement] = useState(null);
  const [online, setOnline] = useState(navigator.onLine);
  const action = useSubmit();
  useEffect(() => {
    try { readOfflineDraft(); } catch { /* Browser storage can be disabled. */ }
    const sync = () => setOnline(navigator.onLine);
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);
  const onSelect = (id) => setInvoice(id);
  function replace(source) {
    setReplacement({ id: crypto.randomUUID(), version: 0, body: {
      kind: source.kind, customerId: source.customerId, replaces: source.id,
      lines: source.lines.map((line) => ({ name: line.name, description: line.description,
        quantity: String(line.quantity), rate: (line.rate / 100).toFixed(2) })),
    } });
    setInvoice(null);
    setView('New Bill');
  }

  return <div className="workspace">
    <a className="skip" href="#work">Skip to content</a>
    <header><Brand /><div>{session.name}<button onClick={() => action.run(signOut)} disabled={action.busy}>Sign out</button></div></header>
    <aside><nav aria-label="Billing">{views.map((name) => <button key={name} aria-current={view === name && !invoice ? 'page' : undefined}
      onClick={() => { setView(name); setInvoice(null); setReplacement(null); }}>{name}</button>)}</nav></aside>
    <main id="work" tabIndex="-1">
      {!online && <p className="notice" role="status">Offline. Reconnect to save a bill or record a payment. Keep this tab open to retain the current form.</p>}
      <Status {...action} />
      <div className="page-head"><h1>{invoice ? 'Invoice' : view}</h1>
        {!invoice && view === 'Dashboard' && <button className="primary" onClick={() => setView('New Bill')}>New bill</button>}
      </div>
      {invoice ? <Invoice key={invoice} id={invoice} back={() => setInvoice(null)} onSelect={onSelect} onReplace={replace} /> : <>
        {view === 'Dashboard' && <Report dashboard onSelect={onSelect} revision={revision} />}
        {view === 'New Bill' && <NewBillScreen replacement={replacement} online={online} ownerId={session.ownerId}
          onCreated={(bill) => { setReplacement(null); setInvoice(bill.id); setView('Bill History'); setRevision(revision + 1); }} />}
        {view === 'Customers' && <Customers key="all" onSelect={onSelect} />}
        {view === 'Credit & Balance' && <Customers key="credit" credit onSelect={onSelect} />}
        {view === 'Bill History' && <History onSelect={onSelect} />}
        {view === 'Products' && <Products />}
        {view === 'Expenses' && <Expenses />}
        {view === 'Daily Closing' && <Report key="daily" revision={revision} />}
        {view === 'Sales Analytics' && <Report key="range" analytics revision={revision} />}
        {view === 'WhatsApp Logs' && <Messages />}
        {view === 'Audit History' && <Audit />}
        {view === 'Settings' && <section className="card"><h2>Owner session</h2>
          <p>{session.name}</p>
          <p>Currency: INR · Business time: Asia/Kolkata</p>
          <p>Session ends at {new Date(session.expiresAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })} India time.</p>
        </section>}
      </>}
    </main>
  </div>;
}

function App() {
  const [session, setSession] = useState(undefined);
  const [error, setError] = useState('');
  useEffect(() => {
    api('/session').then(setSession).catch((error) => {
      if (error.status !== 401) setError(error.message);
      setSession(null);
    });
    const expired = () => { setError('Your billing session ended. Sign in again.'); setSession(null); };
    window.addEventListener('billing-expired', expired);
    return () => window.removeEventListener('billing-expired', expired);
  }, []);
  useEffect(() => {
    if (!session) return;
    const timer = setTimeout(() => { setError('Your billing session ended. Sign in again.'); setSession(null); },
      Math.max(0, Date.parse(session.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [session]);
  async function signOut() {
    try { await api('/session', { method: 'DELETE' }); }
    catch (error) { if (error.status !== 401) throw error; }
    setSession(null);
    setError('');
  }

  if (session === undefined) return <main className="sign-in"><p role="status">Checking billing session…</p></main>;
  return session ? <Workspace session={session} signOut={signOut} />
    : <><Status error={error} /><SignIn onSignIn={(next) => { setError(''); setSession(next); }} /></>;
}

createRoot(document.getElementById('root')).render(<App />);
