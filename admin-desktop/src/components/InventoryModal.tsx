import React, { useState, useEffect, useCallback } from 'react';
import { Package, Plus, AlertTriangle, X } from 'lucide-react';
import { api } from '../services/api';
import { BarProductItem } from '../types';

interface InventoryModalProps {
  onClose: () => void;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', message: string) => void;
  onUpdated: () => void;
}

export default function InventoryModal({ onClose, onNotify, onUpdated }: InventoryModalProps) {
  const [products, setProducts] = useState<BarProductItem[]>([]);
  const [lowStockReport, setLowStockReport] = useState<{
    total_inventory_kzt: number;
    low_stock_count: number;
    out_of_stock_count: number;
    items: Array<{ id: string; name: string; emoji: string; stock_qty: number }>;
  } | null>(null);
  const [salesBreakdown, setSalesBreakdown] = useState<{
    total_orders: number;
    total_revenue_kzt: number;
    categories: Array<{ category: string; units_sold: number; revenue_kzt: number; share_pct: number }>;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Drinks');
  const [priceKzt, setPriceKzt] = useState('1200');
  const [stockQty, setStockQty] = useState('20');
  const [emoji, setEmoji] = useState('🥤');
  const [description, setDescription] = useState('');

  const loadProducts = useCallback(async () => {
    setLoading(true);
    const [rows, report, brk] = await Promise.all([
      api.fetchBarProducts(),
      api.fetchBarLowStock(5),
      api.fetchBarSalesBreakdown(),
    ]);
    setProducts(rows);
    setLowStockReport(report);
    setSalesBreakdown(brk);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const handleRestock = async (prod: BarProductItem, delta: number) => {
    const res = await api.restockBarProduct(prod.id, delta);
    if (res.ok) {
      onNotify('success', res.detail || `Updated ${prod.name} stock`);
      await loadProducts();
      onUpdated();
    } else {
      onNotify('error', 'Failed to adjust stock');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await api.createBarProduct({
      name: name.trim(),
      category,
      price_kzt: Math.max(50, Number(priceKzt) || 500),
      stock_qty: Math.max(0, Number(stockQty) || 10),
      low_stock_threshold: 5,
      emoji: emoji.trim() || '🥤',
      description: description.trim() || 'Fresh club bar item',
    });
    if (res.ok) {
      onNotify('success', `Added "${name.trim()}" to Club Bar POS`);
      setName('');
      setDescription('');
      setShowAdd(false);
      await loadProducts();
      onUpdated();
    } else {
      onNotify('error', res.detail || 'Could not add product');
    }
  };

  const lowCount = products.filter((p) => p.is_active && p.low_stock).length;

  return (
    <div style={styles.overlay} onClick={onClose}>
      <div style={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div style={styles.header}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Package size={20} color="#00f0ff" />
            <div>
              <h2 style={styles.title} className="font-orbitron">
                BAR POS INVENTORY & STOCK CONTROL
              </h2>
              <span style={{ fontSize: '12px', color: lowCount > 0 ? '#ffaa00' : '#94a3b8' }}>
                {products.length} SKU items • {lowStockReport ? `📦 ${lowStockReport.total_inventory_kzt.toLocaleString()} ₸ STOCK VALUE • ` : ''}{lowCount > 0 ? `⚠️ ${lowCount} item(s) low on stock` : 'All stock levels healthy'}
              </span>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
            <button onClick={() => setShowAdd((v) => !v)} className="cyber-button" style={{ padding: '7px 12px', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <Plus size={13} /> {showAdd ? 'HIDE FORM' : 'NEW PRODUCT'}
            </button>
            <button onClick={onClose} style={styles.closeBtn}>
              <X size={20} />
            </button>
          </div>
        </div>

        <div style={styles.body}>
          {lowStockReport && lowStockReport.low_stock_count > 0 && (
            <div style={{
              padding: '10px 14px',
              borderRadius: '10px',
              backgroundColor: 'rgba(255,170,0,0.1)',
              border: '1px solid rgba(255,170,0,0.4)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '8px',
            }}>
              <div style={{ fontSize: '12px', color: '#ffdd88', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <AlertTriangle size={15} color="#ffaa00" />
                <span>
                  RESTOCK WATCH: {lowStockReport.low_stock_count} low ({lowStockReport.out_of_stock_count} out of stock) — {lowStockReport.items.slice(0, 4).map((i) => `${i.emoji} ${i.name} (${i.stock_qty})`).join(', ')}
                </span>
              </div>
              <span className="font-orbitron" style={{ fontSize: '11px', fontWeight: 800, color: '#00ff88' }}>
                VALUATION: {lowStockReport.total_inventory_kzt.toLocaleString()} ₸
              </span>
            </div>
          )}

          {salesBreakdown && (
            <div style={{
              padding: '10px 14px',
              borderRadius: '10px',
              backgroundColor: 'rgba(0,240,255,0.06)',
              border: '1px solid rgba(0,240,255,0.22)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <span style={{ fontSize: '11px', fontWeight: 800, color: '#00f0ff', letterSpacing: '0.8px' }}>
                  📊 BAR SALES BREAKDOWN BY CATEGORY (v4.1)
                </span>
                <span style={{ fontSize: '11px', color: '#cbd5e1' }}>
                  {salesBreakdown.total_orders} orders •{' '}
                  <strong style={{ color: '#00ff88' }}>{salesBreakdown.total_revenue_kzt.toLocaleString()} ₸</strong>
                </span>
              </div>
              {salesBreakdown.categories.length > 0 && (
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {salesBreakdown.categories.map((c) => (
                    <div
                      key={c.category}
                      style={{
                        padding: '5px 10px',
                        borderRadius: '8px',
                        backgroundColor: 'rgba(7,9,19,0.65)',
                        border: '1px solid rgba(255,255,255,0.08)',
                        fontSize: '11px',
                        display: 'flex',
                        gap: '6px',
                        alignItems: 'center',
                      }}
                    >
                      <span style={{ color: '#e2e8f0', fontWeight: 700 }}>{c.category}</span>
                      <span style={{ color: '#00ff88', fontWeight: 800 }}>{c.revenue_kzt.toLocaleString()} ₸</span>
                      <span style={{ color: '#94a3b8' }}>({c.share_pct}%)</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {showAdd && (
            <form onSubmit={handleCreate} style={styles.addForm}>
              <div style={styles.addGrid}>
                <input className="cyber-input" value={emoji} onChange={(e) => setEmoji(e.target.value)} placeholder="Emoji" style={{ width: '60px', textAlign: 'center', padding: '8px' }} />
                <input className="cyber-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Product Name *" required style={{ flex: 2, padding: '8px 10px' }} />
                <select className="cyber-input" value={category} onChange={(e) => setCategory(e.target.value)} style={{ flex: 1, padding: '8px' }}>
                  <option value="Drinks">Drinks</option>
                  <option value="Snacks">Snacks</option>
                  <option value="Hot Meals">Hot Meals</option>
                  <option value="Combos">Combos</option>
                </select>
                <input type="number" className="cyber-input" value={priceKzt} onChange={(e) => setPriceKzt(e.target.value)} placeholder="Price ₸" required style={{ width: '95px', padding: '8px' }} />
                <input type="number" className="cyber-input" value={stockQty} onChange={(e) => setStockQty(e.target.value)} placeholder="Stock" required style={{ width: '80px', padding: '8px' }} />
              </div>
              <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                <input className="cyber-input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Short menu description..." style={{ flex: 1, padding: '8px 10px' }} />
                <button type="submit" className="cyber-button" style={{ padding: '8px 16px', fontSize: '12px' }}>SAVE SKU</button>
              </div>
            </form>
          )}

          {loading ? (
            <div style={{ textAlign: 'center', padding: '30px', color: '#94a3b8' }}>Loading POS inventory...</div>
          ) : (
            <div style={styles.list}>
              {products.map((prod) => (
                <div
                  key={prod.id}
                  style={{
                    ...styles.row,
                    borderColor: prod.stock_qty === 0 ? 'rgba(255,0,85,0.45)' : prod.low_stock ? 'rgba(255,170,0,0.45)' : 'rgba(255,255,255,0.07)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1, minWidth: 0 }}>
                    <span style={{ fontSize: '24px' }}>{prod.emoji}</span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontWeight: 800, color: '#fff', fontSize: '14px' }}>{prod.name}</span>
                        <span style={styles.catBadge}>{prod.category}</span>
                        {prod.stock_qty === 0 ? (
                          <span style={{ ...styles.stockPill, backgroundColor: 'rgba(255,0,85,0.2)', color: '#ff4d88' }}>OUT OF STOCK</span>
                        ) : prod.low_stock ? (
                          <span style={{ ...styles.stockPill, backgroundColor: 'rgba(255,170,0,0.2)', color: '#ffaa00' }}>
                            <AlertTriangle size={10} /> LOW STOCK
                          </span>
                        ) : null}
                      </div>
                      <div style={{ fontSize: '11px', color: '#94a3b8' }}>{prod.description}</div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                    <span className="font-orbitron" style={{ fontWeight: 900, color: '#00ff88', fontSize: '14px' }}>
                      {prod.price_kzt.toLocaleString()} ₸
                    </span>
                    <div style={{ textAlign: 'center', minWidth: '58px' }}>
                      <div style={{ fontSize: '9px', color: '#94a3b8', fontWeight: 700 }}>STOCK</div>
                      <div
                        className="font-orbitron"
                        style={{
                          fontSize: '18px',
                          fontWeight: 900,
                          color: prod.stock_qty === 0 ? '#ff0055' : prod.low_stock ? '#ffaa00' : '#00f0ff',
                        }}
                      >
                        {prod.stock_qty}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '5px' }}>
                      <button onClick={() => handleRestock(prod, -1)} className="cyber-button secondary" style={styles.qtyBtn} title="Deduct 1">-1</button>
                      <button onClick={() => handleRestock(prod, 5)} className="cyber-button secondary" style={{ ...styles.qtyBtn, color: '#00ff88', borderColor: 'rgba(0,255,136,0.4)' }} title="Restock +5">+5</button>
                      <button onClick={() => handleRestock(prod, 20)} className="cyber-button" style={styles.qtyBtn} title="Restock +20">+20</button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  overlay: { position: 'fixed', inset: 0, backgroundColor: 'rgba(5, 7, 16, 0.85)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: '20px' },
  modal: { width: '860px', maxWidth: '96vw', maxHeight: '85vh', backgroundColor: '#0d1226', border: '1px solid var(--border-neon)', borderRadius: '16px', boxShadow: '0 0 38px rgba(0,240,255,0.22)', display: 'flex', flexDirection: 'column', overflow: 'hidden' },
  header: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 22px', borderBottom: '1px solid var(--border-subtle)', backgroundColor: '#090d1e' },
  title: { margin: 0, fontSize: '16px', color: '#00f0ff', fontWeight: 900, letterSpacing: '1px' },
  closeBtn: { background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' },
  body: { padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: '14px', overflowY: 'auto' },
  addForm: { padding: '14px', borderRadius: '12px', backgroundColor: 'rgba(7,9,19,0.65)', border: '1px solid rgba(0,240,255,0.25)' },
  addGrid: { display: 'flex', gap: '8px', flexWrap: 'wrap' },
  list: { display: 'flex', flexDirection: 'column', gap: '8px' },
  row: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', padding: '12px 14px', borderRadius: '10px', backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid' },
  catBadge: { fontSize: '10px', padding: '2px 6px', borderRadius: '4px', backgroundColor: 'rgba(0,240,255,0.12)', color: '#00f0ff', fontWeight: 700 },
  stockPill: { fontSize: '9px', padding: '2px 6px', borderRadius: '4px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '3px' },
  qtyBtn: { padding: '5px 9px', fontSize: '11px', fontWeight: 800 },
};
