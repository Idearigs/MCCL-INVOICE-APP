import { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, clearToken } from './api';

const MAX_IMAGE_PX = 1400;

/** Downscale a photo in the browser so invoices stay small and save quickly. */
function resizeImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, MAX_IMAGE_PX / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) { reject(new Error('No canvas')); return; }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Unreadable image')); };
    img.src = url;
  });
}

function localToday(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const draftKey = (id?: string) => `inv_unsaved_${id || 'new'}`;

function ItemImageUploader({ value, onChange }: { value: string; onChange: (src: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div>
      <input ref={inputRef} type="file" accept="image/*" style={{ display: 'none' }}
        onChange={e => {
          const file = e.target.files?.[0];
          if (!file) return;
          e.target.value = '';
          resizeImage(file).then(onChange).catch(() => {
            alert('This image could not be read. Please use a JPEG or PNG photo.');
          });
        }} />
      {value ? (
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          <img src={value} alt="Item" style={{ width: 100, height: 100, objectFit: 'contain', border: '1px solid #ddd', borderRadius: 6 }} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <button className="btn btn-ghost btn-sm" onClick={() => inputRef.current?.click()}>Replace</button>
            <button className="btn btn-ghost btn-sm" style={{ color: 'var(--red, #c0392b)' }} onClick={() => onChange('')}>Remove</button>
          </div>
        </div>
      ) : (
        <div className="image-dropzone" style={{ padding: '16px 24px', cursor: 'pointer' }} onClick={() => inputRef.current?.click()}>
          <div className="image-dropzone-icon">📷</div>
          <p style={{ fontWeight: 600, margin: 0 }}>Click to add item image</p>
          <p style={{ margin: 0, fontSize: 12 }}>JPEG, PNG, WEBP</p>
        </div>
      )}
    </div>
  );
}

const makeEmptyData = () => ({
  invoiceNumber: '',
  customerName: '',
  customerAddress: '',
  dateOfIssue: localToday(),
  amount: '',
  descriptionHtml: '',
  itemName: '',
  ringSize: '',
  totalWeight: '',
  metal: '',
  itemImage: '',
});

export default function Editor() {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState(makeEmptyData);
  const [saving, setSaving] = useState(false);
  // Until the invoice has loaded, saving is blocked so a blank form can never overwrite it.
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [existingStatus, setExistingStatus] = useState<'draft' | 'complete'>('draft');
  const editorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    setLoadError('');

    const apply = (next: ReturnType<typeof makeEmptyData>) => {
      setData(next);
      if (editorRef.current) editorRef.current.innerHTML = next.descriptionHtml;
    };

    const fromRecord = (r: any) => ({
      invoiceNumber: r.invoice_number || '',
      customerName: r.customer_name || '',
      customerAddress: r.customer_address || '',
      dateOfIssue: r.date_of_issue ? r.date_of_issue.split('T')[0] : localToday(),
      amount: r.amount || '',
      descriptionHtml: r.description_html || '',
      itemName: r.item_name || '',
      ringSize: r.ring_size || '',
      totalWeight: r.total_weight || '',
      metal: r.metal || '',
      itemImage: r.item_image || '',
    });

    // Work that was kept when a save failed because the login had expired.
    let restored: any = null;
    try {
      const raw = sessionStorage.getItem(draftKey(id));
      if (raw) restored = JSON.parse(raw);
    } catch { restored = null; }
    sessionStorage.removeItem(draftKey(id));

    if (id) {
      api.getInvoice(id).then(r => {
        if (cancelled) return;
        setExistingStatus(r.status === 'complete' ? 'complete' : 'draft');
        if (restored?.data) {
          apply({ ...makeEmptyData(), ...restored.data, itemImage: restored.imageDropped ? (r.item_image || '') : (restored.data.itemImage || '') });
        } else {
          apply(fromRecord(r));
        }
        setLoaded(true);
      }).catch((err: any) => {
        if (cancelled) return;
        if (restored) { try { sessionStorage.setItem(draftKey(id), JSON.stringify(restored)); } catch { /* ignore */ } }
        setLoadError(err?.message || 'This invoice could not be loaded.');
      });
    } else {
      setExistingStatus('draft');
      if (restored?.data) {
        apply({ ...makeEmptyData(), ...restored.data });
        if (restored.imageDropped) alert('Your invoice was restored, but the item image was too large to keep — please add it again.');
      } else {
        apply(makeEmptyData());
        api.nextNumber().then(({ next }) => { if (!cancelled) setData(d => ({ ...d, invoiceNumber: next })); }).catch(() => {});
      }
      setLoaded(true);
    }
    return () => { cancelled = true; };
  }, [id]);

  const set = (field: string, value: string) => setData(d => ({ ...d, [field]: value }));

  const execCmd = (cmd: string) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false, undefined);
    setData(d => ({ ...d, descriptionHtml: editorRef.current?.innerHTML ?? '' }));
  };

  const payload = (status: 'draft' | 'complete') => ({
    invoice_number: data.invoiceNumber,
    customer_name: data.customerName,
    customer_address: data.customerAddress,
    date_of_issue: data.dateOfIssue || null,
    amount: data.amount,
    description_html: data.descriptionHtml,
    item_name: data.itemName,
    ring_size: data.ringSize,
    total_weight: data.totalWeight,
    metal: data.metal,
    item_image: data.itemImage,
    status,
  });

  /** Login expired mid-edit: keep what was typed, sign in again, then come back here. */
  const keepWorkAndLogin = () => {
    const key = draftKey(id);
    try {
      sessionStorage.setItem(key, JSON.stringify({ data, imageDropped: false }));
    } catch {
      try {
        sessionStorage.setItem(key, JSON.stringify({ data: { ...data, itemImage: '' }, imageDropped: true }));
      } catch { /* nothing more we can do */ }
    }
    sessionStorage.setItem('inv_return_to', id ? `/edit/${id}` : '/new');
    clearToken();
    alert('Your login has expired. Enter your PIN again — what you typed has been kept.');
    window.location.href = '/login';
  };

  const handleSave = async (andPreview = false) => {
    if (!loaded || saving) return;
    setSaving(true);
    try {
      // "Save Draft" on an invoice that is already complete must not turn it back into a draft.
      const status = andPreview ? 'complete' : (id ? existingStatus : 'draft');
      let saved;
      if (id) {
        saved = await api.updateInvoice(id, payload(status));
      } else {
        try {
          saved = await api.createInvoice(payload(status));
        } catch (err: any) {
          if (err?.status === 409 && err?.code === 'DUPLICATE_NUMBER') {
            const ok = window.confirm(`${err.message}\n\nSave another invoice with the same number anyway?`);
            if (!ok) return;
            saved = await api.createInvoice({ ...payload(status), allow_duplicate: true });
          } else {
            throw err;
          }
        }
      }
      if (andPreview) navigate(`/preview/${saved.id}`);
      else navigate('/');
    } catch (err: any) {
      if (err?.status === 401) { keepWorkAndLogin(); return; }
      alert(err?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  if (loadError) {
    return (
      <div className="form-shell">
        <main className="form-main">
          <div className="section-card">
            <div className="section-body" style={{ textAlign: 'center', padding: 32 }}>
              <div style={{ fontWeight: 700, marginBottom: 8 }}>Could not open this invoice</div>
              <div style={{ color: 'var(--grey)', marginBottom: 20 }}>{loadError}</div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                <button className="btn btn-primary btn-sm" onClick={() => window.location.reload()}>Try again</button>
                <button className="btn btn-ghost btn-sm" onClick={() => navigate('/')}>Back</button>
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="form-shell">
      <header className="form-header">
        <div className="form-header-inner">
          <div className="form-brand">McCulloch — <span>Invoice Manager</span></div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-ghost btn-sm" onClick={() => navigate('/')}>Cancel</button>
            <button className="btn btn-ghost btn-sm" onClick={() => handleSave(false)} disabled={saving || !loaded}>{id && existingStatus === 'complete' ? 'Save' : 'Save Draft'}</button>
            <button className="btn btn-primary btn-sm" onClick={() => handleSave(true)} disabled={saving || !loaded}>
              {saving ? 'Saving…' : !loaded ? 'Loading…' : 'Save & Preview'}
            </button>
          </div>
        </div>
      </header>

      <main className="form-main">
        <div className="section-card">
          <div className="section-header">
            <div className="section-number">1</div>
            <div className="section-title">Invoice Details</div>
          </div>
          <div className="section-body">
            <div className="form-grid-2">
              <div className="form-row">
                <label className="form-label">Invoice Number</label>
                <input type="text" value={data.invoiceNumber} onChange={e => set('invoiceNumber', e.target.value)} placeholder="0001" />
              </div>
              <div className="form-row">
                <label className="form-label">Date of Issue</label>
                <input type="date" value={data.dateOfIssue} onChange={e => set('dateOfIssue', e.target.value)} />
              </div>
            </div>
            <div className="form-row">
              <label className="form-label">Amount (GBP) <span className="form-hint">numbers only, e.g. 2500.00</span></label>
              <input type="text" value={data.amount} onChange={e => set('amount', e.target.value)} placeholder="2500.00" />
            </div>
          </div>
        </div>

        <div className="section-card">
          <div className="section-header">
            <div className="section-number">2</div>
            <div className="section-title">Customer</div>
          </div>
          <div className="section-body">
            <div className="form-row">
              <label className="form-label">Customer Name</label>
              <input type="text" value={data.customerName} onChange={e => set('customerName', e.target.value)} placeholder="LDN Professional" />
            </div>
            <div className="form-row">
              <label className="form-label">Customer Address</label>
              <textarea value={data.customerAddress} onChange={e => set('customerAddress', e.target.value)} placeholder="105, 3&#10;Limeharbour&#10;London" rows={3} />
            </div>
          </div>
        </div>

        <div className="section-card">
          <div className="section-header">
            <div className="section-number">3</div>
            <div className="section-title">Description</div>
          </div>
          <div className="section-body">
            <div className="form-row">
              <label className="form-label">Description <span className="form-hint">appears on left side of invoice</span></label>
              <div className="editor-wrap">
                <div className="editor-toolbar">
                  <button className="toolbar-btn" onMouseDown={e => { e.preventDefault(); execCmd('bold'); }}>B</button>
                  <button className="toolbar-btn" onMouseDown={e => { e.preventDefault(); execCmd('italic'); }}>I</button>
                  <div className="toolbar-sep" />
                  <button className="toolbar-btn" onMouseDown={e => { e.preventDefault(); execCmd('insertUnorderedList'); }}>List</button>
                  <button className="toolbar-btn" onMouseDown={e => { e.preventDefault(); execCmd('removeFormat'); }}>Clear</button>
                </div>
                <div
                  ref={editorRef}
                  className="editor-content"
                  contentEditable
                  suppressContentEditableWarning
                  data-placeholder="Enter description..."
                  onInput={() => setData(d => ({ ...d, descriptionHtml: editorRef.current?.innerHTML ?? '' }))}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="section-card">
          <div className="section-header">
            <div className="section-number">4</div>
            <div className="section-title">Item Details</div>
          </div>
          <div className="section-body">
            <div className="form-row">
              <label className="form-label">Item</label>
              <input type="text" value={data.itemName} onChange={e => set('itemName', e.target.value)} placeholder="Green Sapphire & Diamond Three-Stone Ring" />
            </div>
            <div className="form-grid-2">
              <div className="form-row">
                <label className="form-label">Ring Size <span className="form-hint">optional</span></label>
                <input type="text" value={data.ringSize} onChange={e => set('ringSize', e.target.value)} placeholder="N" />
              </div>
              <div className="form-row">
                <label className="form-label">Total Weight <span className="form-hint">optional</span></label>
                <input type="text" value={data.totalWeight} onChange={e => set('totalWeight', e.target.value)} placeholder="3.0 grams" />
              </div>
            </div>
            <div className="form-row">
              <label className="form-label">Metal <span className="form-hint">optional</span></label>
              <input type="text" value={data.metal} onChange={e => set('metal', e.target.value)} placeholder="18 Carat Yellow Gold (Hallmarked)" />
            </div>
            <div className="form-row">
              <label className="form-label">Item Image <span className="form-hint">optional — appears on invoice</span></label>
              <ItemImageUploader value={data.itemImage} onChange={v => set('itemImage', v)} />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
