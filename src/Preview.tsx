import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from './api';

function formatDate(iso: string) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function formatAmount(raw: string) {
  const n = parseFloat((raw || '').replace(/[£,\s]/g, ''));
  if (isNaN(n)) return raw || '';
  return n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const BLOCKED_TAGS = 'script,style,iframe,object,embed,link,meta,base,form,input,button,textarea,select,svg,math,audio,video,source,template,noscript';

/** Strip anything executable from the stored description before it is put on the page. */
function sanitizeHtml(html: string): string {
  const doc = new DOMParser().parseFromString(`<div>${html || ''}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return '';
  root.querySelectorAll(BLOCKED_TAGS).forEach(el => el.remove());
  root.querySelectorAll('*').forEach(el => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const value = attr.value.replace(/\s+/g, '').toLowerCase();
      if (
        name.startsWith('on') ||
        name === 'srcdoc' ||
        ((name === 'href' || name === 'src' || name === 'xlink:href' || name === 'action' || name === 'formaction') &&
          (value.startsWith('javascript:') || value.startsWith('vbscript:') || value.startsWith('data:text')))
      ) {
        el.removeAttribute(attr.name);
      }
    }
  });
  return root.innerHTML;
}

export default function Preview() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [record, setRecord] = useState<any>(null);
  const [loadError, setLoadError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const docRef = useRef<HTMLDivElement>(null);
  const outerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const A4_PX = 210 * (96 / 25.4); // 210mm in px at 96dpi ≈ 794px
    const applyScale = () => {
      if (!outerRef.current || !docRef.current) return;
      const available = outerRef.current.offsetWidth;
      const scale = Math.min(1, available / A4_PX);
      docRef.current.style.transform = scale < 1 ? `scale(${scale})` : '';
      docRef.current.style.transformOrigin = 'top left';
      outerRef.current.style.height = scale < 1
        ? `${docRef.current.scrollHeight * scale}px`
        : '';
    };
    const resetForPrint = () => {
      if (docRef.current) {
        docRef.current.style.transform = '';
        docRef.current.querySelectorAll<HTMLElement>('.doc-lh-img, .doc-lf-img')
          .forEach(el => { el.style.display = 'none'; });
      }
      if (outerRef.current) { outerRef.current.style.height = ''; outerRef.current.style.overflow = ''; }
    };
    const restoreAfterPrint = () => {
      if (docRef.current) {
        docRef.current.querySelectorAll<HTMLElement>('.doc-lh-img, .doc-lf-img')
          .forEach(el => { el.style.display = ''; });
      }
      applyScale();
    };
    applyScale();
    window.addEventListener('resize', applyScale);
    window.addEventListener('beforeprint', resetForPrint);
    window.addEventListener('afterprint', restoreAfterPrint);
    return () => {
      window.removeEventListener('resize', applyScale);
      window.removeEventListener('beforeprint', resetForPrint);
      window.removeEventListener('afterprint', restoreAfterPrint);
    };
  }, [record]);
  const autoDownloadTriggered = useRef<boolean>(false);

  useEffect(() => {
    if (!id) return;
    setLoadError('');
    api.getInvoice(id).then(setRecord).catch((err: any) => {
      console.error(err);
      setLoadError(err?.message || 'This invoice could not be loaded.');
    });
  }, [id]);

  useEffect(() => {
    if (record && searchParams.get('download') === 'true' && !autoDownloadTriggered.current) {
      autoDownloadTriggered.current = true;
      handleDownloadPdf();
    }
  }, [record]);

  const handleDownloadPdf = async () => {
    if (!docRef.current || !record) return;
    setDownloading(true);
    // Reset mobile scale so html2canvas captures at full A4 resolution
    const origTransform = docRef.current.style.transform;
    docRef.current.style.transform = '';
    try {
      const [{ jsPDF }, { default: html2canvas }] = await Promise.all([
        import('jspdf'),
        import('html2canvas'),
      ]);

      const pages = docRef.current.querySelectorAll('.doc-page');
      const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
      const filename = `Invoice-${record.invoice_number || id}.pdf`;

      for (let i = 0; i < pages.length; i++) {
        const canvas = await html2canvas(pages[i] as HTMLElement, {
          scale: 2,
          useCORS: true,
          backgroundColor: '#ffffff',
          logging: false,
        });
        if (i > 0) pdf.addPage();
        // Keep the page's proportions: a long description shrinks to fit instead of being squashed.
        const naturalH = (canvas.height / canvas.width) * 210;
        if (naturalH <= 297.5) {
          pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, 210, naturalH);
        } else {
          const w = 210 * (297 / naturalH);
          pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', (210 - w) / 2, 0, w, 297);
        }
      }

      pdf.save(filename);
    } catch (err) {
      console.error(err);
      alert('The PDF could not be created. Please try again, or use Print and choose "Save as PDF".');
    } finally {
      if (docRef.current) docRef.current.style.transform = origTransform;
      setDownloading(false);
    }
  };

  if (loadError && !record) {
    return (
      <div style={{ padding: 40, textAlign: 'center' }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>Could not open this invoice</div>
        <div style={{ marginBottom: 20 }}>{loadError}</div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
          <button className="btn btn-primary btn-sm" onClick={() => window.location.reload()}>Try again</button>
          <button className="btn btn-ghost btn-sm" onClick={() => navigate('/')}>Back</button>
        </div>
      </div>
    );
  }
  if (!record) return <div style={{ padding: 40, textAlign: 'center' }}>Loading…</div>;

  const addressLines = (record.customer_address || '').split('\n').filter(Boolean);

  return (
    <div className="preview-shell">
      <div className="preview-toolbar no-print">
        <div className="preview-title">Receipt #{record.invoice_number || '—'} — {record.customer_name || 'Draft'}</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-ghost btn-sm" onClick={() => navigate(`/edit/${id}`)}>Edit</button>
          <button className="btn btn-ghost btn-sm" onClick={() => window.print()}>🖨️ Print</button>
          <button className="btn btn-primary btn-sm" onClick={handleDownloadPdf} disabled={downloading}>
            {downloading ? 'Generating…' : '⬇ Download PDF'}
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => navigate('/')}>Back</button>
        </div>
      </div>

      <div ref={outerRef} style={{ width: '100%', overflow: 'hidden' }}>
        <div ref={docRef}>
          <div className="doc-pages-wrap">
          <div className="doc-page">
            <img src="/letterhead-header.png" alt="" className="doc-lh-img" />

            <div className="doc-content">
              <div className="inv-title">Receipt</div>
              <div className="inv-body">
                <div className="inv-left">
                  <div className="inv-desc-label">Description :</div>
                  <div className="inv-desc-html" dangerouslySetInnerHTML={{ __html: sanitizeHtml(record.description_html) }} />
                  <div className="inv-items">
                    {record.item_name && <div className="inv-item-row"><em>Item: {record.item_name}</em></div>}
                    {record.ring_size && <div className="inv-item-row"><em>Ring Size: {record.ring_size}</em></div>}
                    {record.total_weight && <div className="inv-item-row"><em>Total Weight: {record.total_weight}</em></div>}
                    {record.metal && <div className="inv-item-row"><em>Metal: {record.metal}</em></div>}
                    {record.item_image && (
                      <div className="inv-item-img-wrap">
                        <img src={record.item_image} alt="Item" className="inv-item-img" />
                      </div>
                    )}
                  </div>
                </div>
                <div className="inv-divider" />
                <div className="inv-right">
                  <div className="inv-amount-label">Amount (GBP)</div>
                  <div className="inv-amount">£{formatAmount(record.amount)}</div>
                  <div className="inv-right-section">
                    <div className="inv-right-label">Customer Name:</div>
                    <div className="inv-customer-name">{record.customer_name}</div>
                    {addressLines.map((line: string, i: number) => (
                      <div key={i} className="inv-customer-addr">{line}</div>
                    ))}
                  </div>
                  <div className="inv-right-section">
                    <div className="inv-right-label">Date of Issue:</div>
                    <div className="inv-date">{formatDate(record.date_of_issue)}</div>
                  </div>
                  <div className="inv-vat">VAT NO 275322603.</div>
                </div>
              </div>
            </div>

            <img src="/letterhead-footer.png" alt="" className="doc-lf-img" />
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}
