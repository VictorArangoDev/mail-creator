import { useState, useEffect } from 'react';
import { useContextStore } from '../../../compared/presentation/useContextStore';
import { useEnvironmentStore } from '../../../compared/presentation/hooks/useEnvironmentStore';
import { CustomerAutocomplete } from '../ui/CustomerAutocomplete';
import type { CustomerOption, ProductOption } from '../../../compared/domain/ports/ICatalogRepository';

interface Props {
  onClose: () => void;
}

export function ContextSelectorModal({ onClose }: Props) {
  const { context, setCustomer, setProduct, setSubProduct } = useContextStore();
  const sourceId = useEnvironmentStore(s => s.selection.sourceId);

  const [customer, setLocalCustomer] = useState<CustomerOption | null>(
    context.customer
      ? { nit: context.customer.nit, name: context.customer.name, description: '', label: `${context.customer.nit} - ${context.customer.name}` }
      : null
  );
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [product, setLocalProduct] = useState<ProductOption | null>(
    context.product
      ? { productId: context.product.productId, customerNit: context.product.customerNit, name: context.product.name, description: '', type: null, label: context.product.name }
      : null
  );

  const [subProducts, setSubProducts] = useState<any[]>([]);
  const [subProductId, setSubProductId] = useState<number | null>(context.subProduct?.subProductId ?? null);

 

  // Estados de carga para evitar "selects vacíos" mientras responde la API
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [loadingDetails, setLoadingDetails] = useState(false);

  useEffect(() => {
    if (!customer) {
      setProducts([]);
      setLocalProduct(null);
      return;
    }
    setLoadingProducts(true);
    fetch(`/api/catalogs/products?nit=${encodeURIComponent(customer.nit)}&sourceId=${encodeURIComponent(sourceId)}`)
      .then(r => r.json())
      .then(data => setProducts(Array.isArray(data) ? data : []))
      .finally(() => setLoadingProducts(false));
  }, [customer, sourceId]);

  useEffect(() => {
    if (!product) {
      setSubProducts([]);
      setSubProductId(null);
      return;
    }

    setLoadingDetails(true);
    const encodedSourceId = encodeURIComponent(sourceId);
    Promise.all([
      fetch(`/api/catalogs/subproducts?productId=${product.productId}&sourceId=${encodedSourceId}`).then(r => r.json()),
      fetch(`/api/catalogs/resources?productId=${product.productId}&sourceId=${encodedSourceId}`).then(r => r.json()),
    ])
      .then(([subs, res]) => {
        setSubProducts(Array.isArray(subs) ? subs : []);
      })
      .catch(() => {
        setSubProducts([]);
      })
      .finally(() => setLoadingDetails(false));
  }, [product, sourceId]);

  const handleSave = () => {
    setCustomer(customer ? { nit: customer.nit, name: customer.name } : null);
    setProduct(
      product
        ? { productId: product.productId, name: product.name, customerNit: product.customerNit }
        : null
    );

    // Soporte seguro para camelCase o PascalCase según devuelva tu backend
    const sp = subProducts.find(s => (s.subProductId ?? s.SubProductId) === subProductId);
    setSubProduct(
      sp
        ? {
            subProductId: sp.subProductId ?? sp.SubProductId,
            name: sp.name ?? sp.Name,
            productId: sp.productId ?? sp.ProductId,
          }
        : null
    );

    

    onClose();
  };

  const selectedSubProductObj = subProducts.find(s => (s.subProductId ?? s.SubProductId) === subProductId);
  
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      {/* Contenedor proporcionado: max-w-xl y altura ajustada al contenido */}
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
        
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-white">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <span className="material-symbols-outlined text-[20px]">tune</span>
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-800 leading-tight">Configurar contexto</h2>
              <p className="text-xs text-slate-500">Define el alcance de trabajo para las consultas</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
            aria-label="Cerrar"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* Vista previa tipo Breadcrumb de la selección actual */}
        <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-200/70 flex items-center gap-1.5 text-xs overflow-x-auto whitespace-nowrap">
          <span className="material-symbols-outlined text-[15px] text-slate-400">account_tree</span>
          {!customer ? (
            <span className="text-slate-400 italic">Ningún cliente seleccionado</span>
          ) : (
            <>
              <span className="font-semibold text-slate-700 bg-white px-2 py-0.5 rounded border border-slate-200">
                {customer.name}
              </span>
              {product && (
                <>
                  <span className="text-slate-400">/</span>
                  <span className="font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                    {product.name}
                  </span>
                </>
              )}
              {selectedSubProductObj && (
                <>
                  <span className="text-slate-400">/</span>
                  <span className="font-medium text-violet-700 bg-violet-50 px-2 py-0.5 rounded border border-violet-200">
                    {selectedSubProductObj.name ?? selectedSubProductObj.Name}
                  </span>
                </>
              )}
              
            </>
          )}
        </div>

        {/* Cuerpo con pasos conectados (sin saltos bruscos de layout) */}
        <div className="p-6 overflow-y-auto space-y-5">
          
          {/* Paso 1: Cliente */}
          <div className="relative pl-7">
            <span className="absolute left-0 top-0.5 w-5 h-5 rounded-full bg-blue-600 text-white text-[11px] font-bold flex items-center justify-center">
              1
            </span>
            <div className="absolute left-2.5 top-6 -bottom-5 w-px bg-slate-200" />
            
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-slate-700">
                Cliente <span className="text-red-500">*</span>
              </label>
              {customer && (
                <button
                  type="button"
                  onClick={() => setLocalCustomer(null)}
                  className="text-[11px] text-slate-400 hover:text-red-600 transition-colors"
                >
                  Limpiar
                </button>
              )}
            </div>
            <CustomerAutocomplete onSelect={setLocalCustomer} />
          </div>

          {/* Paso 2: Producto */}
          <div className={`relative pl-7 transition-opacity ${!customer ? 'opacity-50' : 'opacity-100'}`}>
            <span
              className={`absolute left-0 top-0.5 w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center ${
                customer ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-500'
              }`}
            >
              2
            </span>
            <div className="absolute left-2.5 top-6 -bottom-5 w-px bg-slate-200" />

            <label className="text-xs font-semibold mb-1.5 text-slate-700 flex items-center justify-between">
              <span>
                Producto <span className="text-red-500">*</span>
              </span>
              {loadingProducts && <span className="text-[11px] text-blue-600 font-normal">Cargando productos...</span>}
            </label>
            <select
              disabled={!customer || loadingProducts}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white focus:ring-2 focus:ring-blue-500 focus:border-blue-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
              value={product?.productId ?? ''}
              onChange={(e) => {
                const p = products.find(x => String(x.productId) === e.target.value) || null;
                setLocalProduct(p);
              }}
            >
              <option value="">
                {!customer
                  ? 'Selecciona primero un cliente'
                  : loadingProducts
                  ? 'Cargando...'
                  : products.length === 0
                  ? 'No hay productos disponibles'
                  : '-- Selecciona un producto --'}
              </option>
              {products.map(p => (
                <option key={p.productId} value={String(p.productId)}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          {/* Paso 3: SubProducto y Recurso (Segmentación opcional) */}
          <div className={`relative pl-7 transition-opacity ${!product ? 'opacity-50' : 'opacity-100'}`}>
            <span
              className={`absolute left-0 top-0.5 w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center ${
                product ? 'bg-slate-700 text-white' : 'bg-slate-200 text-slate-500'
              }`}
            >
              3
            </span>

            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">
                Segmentación adicional <span className="text-slate-400 font-normal">(opcional)</span>
              </span>
              {loadingDetails && <span className="text-[11px] text-blue-600">Cargando detalles...</span>}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50/80 border border-slate-200/80">
              {/* SubProducto */}
              <div className="flex flex-col">
                <label className="text-xs font-medium mb-1 text-slate-600 flex items-center gap-1">
                  <span className="material-symbols-outlined text-violet-500 text-[15px]">account_tree</span>
                  SubProducto
                </label>
                <select
                  className="border border-slate-300 rounded-lg px-2.5 py-2 text-sm bg-white disabled:bg-slate-100 disabled:text-slate-400 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  value={subProductId ?? ''}
                  onChange={(e) => setSubProductId(e.target.value ? Number(e.target.value) : null)}
                  disabled={!product || loadingDetails || subProducts.length === 0}
                >
                  <option value="">
                    {!product
                      ? 'Requiere producto'
                      : subProducts.length === 0
                      ? 'Sin subproductos'
                      : '-- Ninguno --'}
                  </option>
                  {subProducts.map((s: any) => {
                    const id = s.subProductId ?? s.SubProductId;
                    const name = s.name ?? s.Name;
                    return (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    );
                  })}
                </select>
              </div>

            
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50/50 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 text-sm font-medium transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!customer || !product}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium shadow-xs transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[18px]">check</span>
            Aplicar contexto
          </button>
        </div>
      </div>
    </div>
  );
}