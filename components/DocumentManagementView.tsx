'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Cloud,
  Download,
  ExternalLink,
  FileText,
  FolderLock,
  Plus,
  Search,
  ShieldCheck,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  DocumentCategory,
  DocumentEntityType,
  DocumentItem,
  ErpSnapshot,
  ModulePermissions,
} from '@/lib/types';
import { erpFetch } from '@/lib/client-auth';

interface DocumentManagementViewProps {
  data: ErpSnapshot;
  onRefresh: () => Promise<void>;
  permissions: ModulePermissions;
}

function isSafeHref(url: string | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/') ||
    /^data:(application\/pdf|image\/(png|jpeg|webp)|text\/plain);base64,/i.test(trimmed)
  );
}

export function DocumentManagementView({
  data,
  onRefresh,
  permissions,
}: DocumentManagementViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('Todas');
  const [entityTypeFilter, setEntityTypeFilter] = useState<string>('todos');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<DocumentItem | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [actionError, setActionError] = useState('');

  // Form states
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<DocumentCategory>('Calidad');
  const [entityType, setEntityType] = useState<DocumentEntityType>('cantera');
  const [entityId, setEntityId] = useState<number | ''>('');
  const [entityName, setEntityName] = useState('');
  const [issueDate, setIssueDate] = useState(new Date().toISOString().slice(0, 10));
  const [expiryDate, setExpiryDate] = useState('');
  const [fileName, setFileName] = useState('documento_tecnico.pdf');
  const [fileSizeKb, setFileSizeKb] = useState(1200);
  const [fileUrl, setFileUrl] = useState('');
  const [tagsInput, setTagsInput] = useState('Calidad, Normativa');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const documents = data.documents ?? [];
  const workCenters = data.settings.general.work_centers ?? [];
  const fleetUnits = data.fleetUnits ?? [];

  const todayStr = new Date().toISOString().slice(0, 10);

  function openCreateModal() {
    setEditingDoc(null);
    setTitle('');
    setCategory('Calidad');
    setEntityType('cantera');
    setEntityId('');
    setEntityName(workCenters[0] ?? 'Cantera Principal');
    setIssueDate(new Date().toISOString().slice(0, 10));
    setExpiryDate('');
    setFileName('documento_cantera.pdf');
    setFileSizeKb(1250);
    setFileUrl('');
    setTagsInput('Calidad, Normativa');
    setNotes('');
    setErrorMsg('');
    setIsModalOpen(true);
  }

  function openEditModal(doc: DocumentItem) {
    setEditingDoc(doc);
    setTitle(doc.title);
    setCategory(doc.category);
    setEntityType(doc.entity_type);
    setEntityId(doc.entity_id ?? '');
    setEntityName(doc.entity_name);
    setIssueDate(doc.issue_date);
    setExpiryDate(doc.expiry_date ?? '');
    setFileName(doc.file_name);
    setFileSizeKb(doc.file_size_kb);
    setFileUrl(doc.file_url ?? '');
    setTagsInput((doc.tags ?? []).join(', '));
    setNotes(doc.notes);
    setErrorMsg('');
    setIsModalOpen(true);
  }

  function handleLocalFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg('El archivo seleccionado supera el tamaño máximo de 5 MB.');
      return;
    }
    setErrorMsg('');
    setFileName(file.name);
    setFileSizeKb(Math.max(1, Math.round(file.size / 1024)));
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setFileUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setErrorMsg('El título del documento es obligatorio.');
      return;
    }
    setSubmitting(true);
    setErrorMsg('');

    try {
      const payload = {
        id: editingDoc?.id,
        title: title.trim(),
        category,
        entity_type: entityType,
        entity_id: entityId !== '' ? Number(entityId) : null,
        entity_name: entityName.trim() || 'General',
        issue_date: issueDate,
        expiry_date: expiryDate.trim() ? expiryDate : null,
        file_name: fileName.trim() || 'documento.pdf',
        file_size_kb: Number(fileSizeKb) || 500,
        file_url: fileUrl.trim() || undefined,
        tags: tagsInput,
        notes: notes.trim(),
      };

      const res = await erpFetch('/api/erp/documents', {
        method: editingDoc ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al guardar el documento.');

      await onRefresh();
      setIsModalOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al procesar la solicitud.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmDelete(id: number) {
    setDeletingId(id);
    setActionError('');
    try {
      const res = await erpFetch('/api/erp/documents', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al eliminar');
      setConfirmDeleteId(null);
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Error al eliminar el documento.');
    } finally {
      setDeletingId(null);
    }
  }

  const filteredDocuments = documents.filter((doc) => {
    const matchesSearch =
      doc.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      doc.entity_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      doc.file_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (doc.tags ?? []).some((t) => t.toLowerCase().includes(searchQuery.toLowerCase()));

    const matchesCategory = categoryFilter === 'Todas' || doc.category === categoryFilter;
    const matchesEntity = entityTypeFilter === 'todos' || doc.entity_type === entityTypeFilter;

    return matchesSearch && matchesCategory && matchesEntity;
  });

  const countCalidad = documents.filter((d) => d.category === 'Calidad').length;
  const countAmbiental = documents.filter((d) => d.category === 'Ambiental').length;
  const countPermisos = documents.filter((d) => d.category === 'Permisos').length;
  const countPrl = documents.filter((d) => d.category === 'PRL').length;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-amber-950 text-white rounded-xl p-6 shadow-md flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-amber-500/20 text-amber-300 text-xs font-medium border border-amber-500/30">
            <Cloud className="h-3.5 w-3.5" />
            <span>Minetrace Cloud Docs · Sincronizado</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight">
            Gestión Documental y Certificados
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 max-w-2xl">
            Centraliza certificados de calidad, documentos ambientales, permisos y registros de PRL. Vincula cada archivo con su cantera, máquina o cliente para consulta instantánea en la nube.
          </p>
        </div>
        {permissions.create && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-amber-600 hover:bg-amber-500 text-white text-xs sm:text-sm font-medium rounded-lg shadow transition-all shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Subir Documento</span>
          </button>
        )}
      </div>

      {actionError && (
        <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md flex items-center justify-between">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError('')}
            className="text-red-500 hover:text-red-700"
            aria-label="Cerrar aviso"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* KPI Stats Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setCategoryFilter(categoryFilter === 'Calidad' ? 'Todas' : 'Calidad')}
          className={`text-left bg-white border rounded-lg p-4 shadow-xs cursor-pointer transition-all ${
            categoryFilter === 'Calidad'
              ? 'border-amber-500 ring-1 ring-amber-500'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Calidad & CE</span>
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1 font-mono tabular-nums">
            {countCalidad}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Certificados y ensayos</div>
        </button>

        <button
          type="button"
          onClick={() => setCategoryFilter(categoryFilter === 'Ambiental' ? 'Todas' : 'Ambiental')}
          className={`text-left bg-white border rounded-lg p-4 shadow-xs cursor-pointer transition-all ${
            categoryFilter === 'Ambiental'
              ? 'border-amber-500 ring-1 ring-amber-500'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Ambiental & DIA</span>
            <FolderLock className="h-4 w-4 text-blue-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1 font-mono tabular-nums">
            {countAmbiental}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Declaraciones y vertidos</div>
        </button>

        <button
          type="button"
          onClick={() => setCategoryFilter(categoryFilter === 'Permisos' ? 'Todas' : 'Permisos')}
          className={`text-left bg-white border rounded-lg p-4 shadow-xs cursor-pointer transition-all ${
            categoryFilter === 'Permisos'
              ? 'border-amber-500 ring-1 ring-amber-500'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Permisos & Legal</span>
            <FileText className="h-4 w-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1 font-mono tabular-nums">
            {countPermisos}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Concesiones y contratos</div>
        </button>

        <button
          type="button"
          onClick={() => setCategoryFilter(categoryFilter === 'PRL' ? 'Todas' : 'PRL')}
          className={`text-left bg-white border rounded-lg p-4 shadow-xs cursor-pointer transition-all ${
            categoryFilter === 'PRL'
              ? 'border-amber-500 ring-1 ring-amber-500'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Registros PRL</span>
            <AlertTriangle className="h-4 w-4 text-purple-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1 font-mono tabular-nums">
            {countPrl}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Seguridad y salud minera</div>
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="relative w-full md:w-80">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="Buscar por título, entidad o etiqueta..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-md text-xs">
            {['Todas', 'Calidad', 'Ambiental', 'Permisos', 'PRL', 'Otro'].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-3 py-1.5 rounded-sm font-medium transition-colors ${
                  categoryFilter === cat
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <select
            value={entityTypeFilter}
            onChange={(e) => setEntityTypeFilter(e.target.value)}
            aria-label="Filtrar por tipo de entidad"
            className="px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-md bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-amber-500"
          >
            <option value="todos">Todas las entidades</option>
            <option value="cantera">Cantera / Centro</option>
            <option value="maquina">Máquina / Flota</option>
            <option value="cliente">Cliente / Contrata</option>
            <option value="general">General</option>
          </select>
        </div>
      </div>

      {/* Document Grid */}
      {filteredDocuments.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center space-y-3">
          <FileText className="h-10 w-10 text-slate-400 mx-auto" />
          <h3 className="text-sm font-semibold text-slate-900">No se encontraron documentos</h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            No hay documentos que coincidan con los filtros seleccionados o la búsqueda actual.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredDocuments.map((doc) => {
            const isExpired = Boolean(doc.expiry_date && doc.expiry_date < todayStr);
            const hasValidUrl = isSafeHref(doc.file_url);
            const isDataUrl = Boolean(doc.file_url?.startsWith('data:'));

            const catColor =
              doc.category === 'Calidad'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : doc.category === 'Ambiental'
                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                  : doc.category === 'Permisos'
                    ? 'bg-amber-50 text-amber-700 border-amber-200'
                    : doc.category === 'PRL'
                      ? 'bg-purple-50 text-purple-700 border-purple-200'
                      : 'bg-slate-100 text-slate-700 border-slate-200';

            const entityBadgeColor =
              doc.entity_type === 'cantera'
                ? 'bg-amber-100 text-amber-800'
                : doc.entity_type === 'maquina'
                  ? 'bg-sky-100 text-sky-800'
                  : doc.entity_type === 'cliente'
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-slate-200 text-slate-800';

            return (
              <div
                key={doc.id}
                className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs hover:shadow-md transition-shadow flex flex-col justify-between space-y-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-semibold border ${catColor}`}
                    >
                      {doc.category}
                    </span>
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium uppercase tracking-wide ${entityBadgeColor}`}
                    >
                      {doc.entity_type}
                    </span>
                  </div>

                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 leading-snug">
                      {doc.title}
                    </h3>
                    <div className="flex items-center gap-1.5 text-xs text-slate-600 mt-1 font-medium">
                      <span>Vinculado:</span>
                      <span className="text-slate-900 truncate">{doc.entity_name}</span>
                    </div>
                  </div>

                  {doc.notes && (
                    <p className="text-xs text-slate-500 line-clamp-2 bg-slate-50 p-2 rounded border border-slate-100">
                      {doc.notes}
                    </p>
                  )}

                  {doc.tags && doc.tags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1 pt-1">
                      {doc.tags.map((tag, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1 px-2 py-0.5 bg-slate-100 text-slate-600 text-[10px] rounded-sm"
                        >
                          <Tag className="h-2.5 w-2.5 text-slate-400" />
                          <span>{tag}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-3 pt-3 border-t border-slate-100">
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <div className="flex items-center gap-1">
                      <Calendar className="h-3 w-3 text-slate-400" />
                      <span>Emitido: {doc.issue_date}</span>
                    </div>
                    {doc.expiry_date ? (
                      <span
                        className={`font-medium ${isExpired ? 'text-red-600 font-bold' : 'text-slate-600'}`}
                      >
                        {isExpired ? 'Vencido: ' : 'Expira: '}
                        {doc.expiry_date}
                      </span>
                    ) : (
                      <span className="text-emerald-600 font-medium">Vigencia indefinida</span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-1 text-[11px] text-slate-500 min-w-0">
                      <FileText className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <span className="truncate max-w-[130px]">{doc.file_name}</span>
                      <span className="text-slate-400 shrink-0">
                        ({Math.round(doc.file_size_kb)} KB)
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {hasValidUrl && (
                        <a
                          href={doc.file_url}
                          download={isDataUrl ? doc.file_name : undefined}
                          target={isDataUrl ? undefined : '_blank'}
                          rel={isDataUrl ? undefined : 'noreferrer'}
                          title={isDataUrl ? 'Descargar archivo adjunto' : 'Abrir archivo en Cloud'}
                          className="p-1.5 bg-slate-100 hover:bg-amber-50 hover:text-amber-600 text-slate-700 rounded-md transition-colors"
                        >
                          {isDataUrl ? (
                            <Download className="h-3.5 w-3.5" />
                          ) : (
                            <ExternalLink className="h-3.5 w-3.5" />
                          )}
                        </a>
                      )}
                      {permissions.modify && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditModal(doc)}
                            className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium rounded-md transition-colors"
                          >
                            Editar
                          </button>
                          {confirmDeleteId === doc.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={deletingId === doc.id}
                                onClick={() => handleConfirmDelete(doc.id)}
                                className="px-2 py-1 bg-red-600 hover:bg-red-700 text-white text-[11px] font-medium rounded-md transition-colors disabled:opacity-60"
                              >
                                {deletingId === doc.id ? '...' : 'Confirmar'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-1.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] rounded-md"
                              >
                                No
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(doc.id)}
                              title="Eliminar documento"
                              className="p-1.5 bg-slate-100 hover:bg-red-50 hover:text-red-600 text-slate-700 rounded-md transition-colors"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Upload / Edit Document Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl shadow-xl max-w-xl w-full p-6 space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                {editingDoc ? 'Editar Documento Cloud' : 'Subir Nuevo Documento / Certificado'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600"
                aria-label="Cerrar ventana"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {errorMsg && (
              <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  Título del Documento *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej: Certificado CE Árido Zahorra ZA-20"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">Categoría</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as DocumentCategory)}
                    className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                  >
                    <option value="Calidad">Calidad & Marcado CE</option>
                    <option value="Ambiental">Documentos Ambientales (DIA / AAI)</option>
                    <option value="Permisos">Permisos y Concesiones</option>
                    <option value="PRL">Registros PRL y Seguridad</option>
                    <option value="Otro">Otro</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">
                    Tipo de Entidad Vinculada
                  </label>
                  <select
                    value={entityType}
                    onChange={(e) => {
                      const val = e.target.value as DocumentEntityType;
                      setEntityType(val);
                      setEntityId('');
                      if (val === 'cantera') setEntityName(workCenters[0] ?? 'Cantera General');
                      else if (val === 'maquina' && fleetUnits.length > 0) {
                        setEntityName(`${fleetUnits[0].internal_code} · ${fleetUnits[0].brand_model}`);
                        setEntityId(fleetUnits[0].id);
                      } else if (val === 'cliente') setEntityName('Cliente / Obra Principal');
                      else setEntityName('Corporativo Minetrace');
                    }}
                    className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                  >
                    <option value="cantera">Cantera / Centro de Trabajo</option>
                    <option value="maquina">Máquina / Flota</option>
                    <option value="cliente">Cliente / Contrata / Obra</option>
                    <option value="general">General / Corporativo</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  Nombre de la Entidad / Cantera / Máquina
                </label>
                {entityType === 'cantera' && workCenters.length > 0 ? (
                  <select
                    value={entityName}
                    onChange={(e) => setEntityName(e.target.value)}
                    className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                  >
                    {workCenters.map((wc, i) => (
                      <option key={i} value={wc}>
                        {wc}
                      </option>
                    ))}
                  </select>
                ) : entityType === 'maquina' && fleetUnits.length > 0 ? (
                  <select
                    value={entityName}
                    onChange={(e) => {
                      const name = e.target.value;
                      setEntityName(name);
                      const found = fleetUnits.find(
                        (u) => `${u.internal_code} · ${u.brand_model}` === name,
                      );
                      if (found) setEntityId(found.id);
                    }}
                    className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                  >
                    {fleetUnits.map((u) => {
                      const label = `${u.internal_code} · ${u.brand_model}`;
                      return (
                        <option key={u.id} value={label}>
                          {label}
                        </option>
                      );
                    })}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={entityName}
                    onChange={(e) => setEntityName(e.target.value)}
                    placeholder="Ej: UTE Corredor Atlántico Tramo IV"
                    className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">
                    Fecha de Emisión
                  </label>
                  <input
                    type="date"
                    value={issueDate}
                    onChange={(e) => setIssueDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">
                    Fecha de Vencimiento (opcional)
                  </label>
                  <input
                    type="date"
                    value={expiryDate}
                    onChange={(e) => setExpiryDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              </div>

              <div className="space-y-2 p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-700">
                    Adjuntar archivo (PDF / Imagen, máx. 5 MB)
                  </span>
                  <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-medium rounded-md cursor-pointer transition-colors">
                    <Upload className="h-3.5 w-3.5" />
                    <span>Seleccionar archivo</span>
                    <input
                      type="file"
                      accept=".pdf,image/png,image/jpeg,image/webp,text/plain"
                      onChange={handleLocalFileSelected}
                      className="hidden"
                    />
                  </label>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-600">
                      Nombre de Archivo
                    </label>
                    <input
                      type="text"
                      value={fileName}
                      onChange={(e) => setFileName(e.target.value)}
                      placeholder="ej: certificado_calidad.pdf"
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-600">
                      O enlace externo Cloud (https://...)
                    </label>
                    <input
                      type="text"
                      value={fileUrl.startsWith('data:') ? '' : fileUrl}
                      onChange={(e) => setFileUrl(e.target.value)}
                      placeholder={
                        fileUrl.startsWith('data:')
                          ? 'Archivo local adjuntado correctamente'
                          : 'https://cloud.minetrace.es/docs/...'
                      }
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  Etiquetas (separadas por comas)
                </label>
                <input
                  type="text"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="Calidad, ISO9001, AENOR"
                  className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  Notas u Observaciones
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Detalles adicionales del documento, organismo emisor o condiciones..."
                  className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 text-slate-700 text-xs sm:text-sm font-medium rounded-md hover:bg-slate-50 transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 bg-amber-600 hover:bg-amber-500 text-white text-xs sm:text-sm font-medium rounded-md shadow transition-colors disabled:opacity-60"
                >
                  {submitting ? 'Guardando...' : editingDoc ? 'Guardar Cambios' : 'Subir a Cloud'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
