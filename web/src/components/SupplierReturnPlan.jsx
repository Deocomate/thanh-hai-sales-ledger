// Xem trước: hàng khách trả sẽ trả cho nhà cung cấp nào, theo phiếu nhập nào, giá bao nhiêu (giá nhập, không trừ phí trả hàng của khách)
import React from 'react';
import { useRpcData } from '../lib/store.jsx';
import { money, qty as fq } from '../lib/format.js';
import { ErrorBox, Table } from './ui.jsx';

export function SupplierReturnPlan({ params }) {
  const { data, error } = useRpcData('supplier_return_plan', params);
  if (error) return <ErrorBox error={error} />;
  if (!data) return null;
  const showCost = data.lines.some((l) => l.unit_cost != null);
  const sum = data.lines.reduce((s, l) => s + Math.round(l.qty * (l.unit_cost || 0)), 0);
  return (
    <div className="stack">
      {data.lines.length > 0 && <Table dense rows={data.lines} foot={showCost ? { s: 'Tổng giảm nợ nhà cung cấp', t: money(sum) } : null} columns={[
        { key: 's', label: 'Trả nhà cung cấp', render: (l) => <>{l.supplier_name}<div className="cell-sub">phiếu nhập {l.po_code}</div></> },
        { key: 'p', label: 'Mặt hàng', render: (l) => `${l.sku} · ${l.name}` },
        { key: 'q', label: 'Số lượng', align: 'right', render: (l) => `${fq(l.qty)} ${l.unit}` },
        ...(showCost ? [{ key: 'c', label: 'Giá nhập', align: 'right', render: (l) => money(l.unit_cost) },
          { key: 't', label: 'Thành tiền', align: 'right', render: (l) => <b>{money(Math.round(l.qty * l.unit_cost))}</b> }] : []),
      ]} />}
      {data.missing.length > 0 && <div className="small warn">Không tìm thấy phiếu nhập nên không trả nhà cung cấp được: {data.missing.map((m) => `${m.sku} (${fq(m.qty)} ${m.unit})`).join(', ')}.</div>}
    </div>
  );
}
