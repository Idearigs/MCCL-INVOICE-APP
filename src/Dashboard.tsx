import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, clearToken } from './api';

function formatDate(iso: string) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatAmount(raw: string) {
  const n = parseFloat((raw || '').replace(/[£,\s]/g, ''));
  if (isNaN(n)) return raw || '';
  return n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const IcEdit = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
  </svg>
);
const IcEye = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
    <circle cx="12" cy="12" r="3"/>
  </svg>
);
const IcDownload = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
    <polyline points="7 10 12 15 17 10"/>
    <line x1="12" y1="15" x2="12" y2="3"/>
  </svg>
);
const IcTrash = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="3 6 5 6 21 6"/>
    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
  </svg>
);

export default function Dashboard() {
  const navigate = useNavigate();
  const [records, setRecords] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const load = async () => {
    try {
      const data = await api.getInvoices();
      setRecords(data);
      setLoadError('');
    } catch (err: any) {
      console.error(err);
      setLoadError(err?.message || 'The invoices could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const handleDelete = async (id: string) => {
    try {
      await api.deleteInvoice(id);
      setDeleteConfirm(null);
      load();
    } catch (err: any) {
      console.error(err);
      setDeleteConfirm(null);
      alert(err?.message || 'The invoice could not be deleted. Please try again.');
    }
  };

  const handleLogout = () => {
    clearToken();
    window.location.href = '/login';
  };

  const q = search.trim().toLowerCase();
  const filtered = records.filter(r => {
    const isoDate = (r.date_of_issue || '').split('T')[0];
    const [yy, mm, dd] = isoDate.split('-');
    // Dates can be searched the way they are written: 23/12/2026, 23 Dec 2026 or 2026-12-23
    const dateForms = isoDate
      ? [isoDate, `${dd}/${mm}/${yy}`, formatDate(r.date_of_issue).toLowerCase()]
      : [];
    const matchesSearch =
      !q ||
      (r.customer_name || '').toLowerCase().includes(q) ||
      (r.invoice_number || '').toLowerCase().includes(q) ||
      dateForms.some(f => f.includes(q));
    const dateField = (r.date_of_issue || '').split('T')[0];
    const matchesFrom = !dateFrom || dateField >= dateFrom;
    const matchesTo = !dateTo || dateField <= dateTo;
    return matchesSearch && matchesFrom && matchesTo;
  });

  const thisMonth = records.filter(r => {
    const d = new Date(r.created_at);
    const now = new Date();
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  }).length;

  const totalRevenue = records.reduce((sum, r) => {
    const n = parseFloat((r.amount || '').replace(/[£,]/g, ''));
    return sum + (isNaN(n) ? 0 : n);
  }, 0);

  return (
    <div className="dash-shell">
      <header className="dash-header">
        <div className="dash-header-inner">
          <div className="dash-brand">
            <div className="dash-brand-text">MCCL · Invoice</div>
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <button className="btn btn-primary btn-sm dash-nav-btn" onClick={() => navigate('/new')}>+ New</button>
            <button className="dash-signout-btn" onClick={handleLogout}>Sign out</button>
          </div>
        </div>
      </header>

      <main className="dash-main">
        <div className="dash-stats">
          <div className="dash-stat-card">
            <div className="dash-stat-label">Total Invoices</div>
            <div className="dash-stat-value">{records.length}</div>
          </div>
          <div className="dash-stat-card">
            <div className="dash-stat-label">This Month</div>
            <div className="dash-stat-value">{thisMonth}</div>
          </div>
          <div className="dash-stat-card">
            <div className="dash-stat-label">Complete</div>
            <div className="dash-stat-value">{records.filter(r => r.status === 'complete').length}</div>
          </div>
          <div className="dash-stat-card">
            <div className="dash-stat-label">Total Revenue</div>
            <div className="dash-stat-value">
              {totalRevenue > 0 ? `£${totalRevenue.toLocaleString('en-GB', { minimumFractionDigits: 2 })}` : '—'}
            </div>
          </div>
        </div>

        <div className="dash-table-card">
          <div className="dash-table-toolbar">
            <input
              type="text"
              placeholder="Search by customer, date or invoice number…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="dash-search"
            />
            <span className="dash-count">{filtered.length} {filtered.length === 1 ? 'invoice' : 'invoices'}</span>
          </div>
          <div className="dash-date-filters">
            <span className="dash-date-label">Date:</span>
            <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} className="dash-date-input" title="From date" />
            <span className="dash-date-label">—</span>
            <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} className="dash-date-input" title="To date" />
            {(dateFrom || dateTo) && (
              <button className="btn btn-ghost btn-sm" style={{ padding: '4px 8px', fontSize: 11 }} onClick={() => { setDateFrom(''); setDateTo(''); }}>✕</button>
            )}
          </div>

          {loading ? (
            <div className="dash-empty"><div style={{ color: 'var(--grey)' }}>Loading…</div></div>
          ) : loadError && records.length === 0 ? (
            <div className="dash-empty">
              <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 6 }}>Could not load invoices</div>
              <div style={{ color: 'var(--grey)', marginBottom: 20 }}>{loadError} Your invoices are safe.</div>
              <button className="btn btn-primary" onClick={() => { setLoading(true); load(); }}>Try again</button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="dash-empty">
              {records.length === 0 ? (
                <>
                  <div style={{ fontSize: 48, marginBottom: 12 }}>🧾</div>
                  <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 6 }}>No invoices yet</div>
                  <div style={{ color: 'var(--grey)', marginBottom: 20 }}>Create your first invoice</div>
                  <button className="btn btn-primary" onClick={() => navigate('/new')}>+ New Invoice</button>
                </>
              ) : (
                <>
                  <div style={{ fontSize: 36, marginBottom: 8 }}>🔍</div>
                  <div>{search.trim() ? `No results for "${search.trim()}"` : 'No invoices in this date range'}</div>
                </>
              )}
            </div>
          ) : (
            <>
              {/* Desktop table */}
              <div className="dash-table-wrap dash-desktop-only">
                <table className="dash-table">
                  <thead>
                    <tr>
                      <th>Invoice #</th>
                      <th>Customer</th>
                      <th>Item</th>
                      <th>Amount (GBP)</th>
                      <th>Date of Issue</th>
                      <th>Status</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map(r => (
                      <tr key={r.id} className="dash-row">
                        <td className="dash-cell-meta">{r.invoice_number ? `#${r.invoice_number}` : '—'}</td>
                        <td className="dash-cell-name">{r.customer_name || '—'}</td>
                        <td>{r.item_name || '—'}</td>
                        <td className="dash-cell-value">
                          {r.amount ? `£${formatAmount(r.amount)}` : '—'}
                        </td>
                        <td>{formatDate(r.date_of_issue)}</td>
                        <td><span className={`dash-badge ${r.status}`}>{r.status === 'complete' ? 'Complete' : 'Draft'}</span></td>
                        <td>
                          <div className="dash-actions">
                            <button className="dash-action-btn" onClick={() => navigate(`/edit/${r.id}`)} title="Edit">✏️</button>
                            <button className="dash-action-btn" onClick={() => navigate(`/preview/${r.id}`)} title="Preview & Print">🖨️</button>
                            <button className="dash-action-btn download" onClick={() => navigate(`/preview/${r.id}?download=true`)} title="Download PDF">⬇</button>
                            <button className="dash-action-btn danger" onClick={() => setDeleteConfirm(r.id)} title="Delete">🗑️</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile cards */}
              <div className="dash-cards dash-mobile-only">
                {filtered.map(r => (
                  <div key={r.id} className="dash-card">
                    <div className="dash-card-body">
                      <div className="dash-card-row1">
                        <div className="dash-card-left">
                          <div className="dash-card-name">{r.customer_name || '—'}</div>
                          <div className="dash-card-sub">
                            {[r.invoice_number ? `#${r.invoice_number}` : null, formatDate(r.date_of_issue), r.item_name || null].filter(Boolean).join(' · ')}
                          </div>
                        </div>
                        <div className="dash-card-right">
                          {r.amount && <div className="dash-card-amount">£{formatAmount(r.amount)}</div>}
                          <span className={`dash-badge ${r.status}`}>{r.status === 'complete' ? 'Complete' : 'Draft'}</span>
                        </div>
                      </div>
                    </div>
                    <div className="dash-card-actions">
                      <button className="dash-ic-btn" onClick={() => navigate(`/edit/${r.id}`)} title="Edit"><IcEdit /></button>
                      <button className="dash-ic-btn" onClick={() => navigate(`/preview/${r.id}`)} title="Preview"><IcEye /></button>
                      <button className="dash-ic-btn accent" onClick={() => navigate(`/preview/${r.id}?download=true`)} title="Download PDF"><IcDownload /></button>
                      <button className="dash-ic-btn danger" onClick={() => setDeleteConfirm(r.id)} title="Delete"><IcTrash /></button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </main>

      {deleteConfirm && (
        <div className="modal-overlay" onClick={() => setDeleteConfirm(null)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <h3 style={{ fontSize: 17, fontWeight: 700, marginBottom: 8 }}>Delete Invoice?</h3>
            <p style={{ color: 'var(--grey)', marginBottom: 24, fontSize: 14 }}>This cannot be undone.</p>
            <div style={{ display: 'flex', gap: 10 }}>
              <button className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setDeleteConfirm(null)}>Cancel</button>
              <button className="btn btn-danger" style={{ flex: 1 }} onClick={() => handleDelete(deleteConfirm)}>Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
