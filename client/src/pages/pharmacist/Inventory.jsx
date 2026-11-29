import { useState } from 'react';
import { api } from '../../api';
import { ErrorBox, Loading, useLoad } from '../../components/ui';
import Icon from '../../components/Icon';

export default function Inventory() {
  const { data, error, loading } = useLoad(() => api.get('/pharmacy/inventory'), []);
  const [q, setQ] = useState('');
  const rows = data ? data.inventory.filter((r) => r.name.toLowerCase().includes(q.toLowerCase())) : [];
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Stock</h1>
          <p className="muted">Formulary stock levels (fictional demo inventory). Updated automatically on dispensing.</p>
        </div>
      </div>
      <div className="card">
        <div className="search" style={{ marginBottom: '0.8rem' }}><Icon name="search" size={18} /><input placeholder="Search medicine" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <ErrorBox error={error} />
        {loading ? <Loading /> : (
          <table className="table">
            <thead><tr><th>Medicine</th><th>Form</th><th>Strength</th><th>In stock</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.id}-${r.strength}`}>
                  <td><b>{r.name}</b></td>
                  <td>{r.form}</td>
                  <td>{r.strength}</td>
                  <td><span className={`badge ${r.stock_qty === 0 ? 'red' : r.stock_qty < 100 ? 'amber' : 'green'}`}>{r.stock_qty}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
