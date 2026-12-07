import React from 'react';
import { X } from '../components/Icons';
import { type GuideCategory, type GuideMode } from '../guides/types';

export function normalizeModuleUrl(raw: string): string {
  let cleaned = raw.trim();
  if (!cleaned) return '';

  const iframeMatch = cleaned.match(/src\s*=\s*["']([^"']+)["']/i);
  if (iframeMatch?.[1]) {
    cleaned = iframeMatch[1].trim();
  }

  if (cleaned.startsWith('/') || /^https?:\/\//i.test(cleaned)) {
    return cleaned;
  }

  return `https://${cleaned}`;
}

export function isAcceptedUrl(value: string): boolean {
  if (!value) return false;
  if (value.startsWith('/')) return value.length > 1;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

interface GuideFormProps {
  editingId: string | null;
  categories: GuideCategory[];
  title: string;
  description: string;
  categoryId: string;
  mode: GuideMode;
  thumbnailUrl: string;
  embedUrl: string;
  externalUrl: string;
  isActive: boolean;
  saving: boolean;
  onTitleChange: (v: string) => void;
  onDescriptionChange: (v: string) => void;
  onCategoryChange: (v: string) => void;
  onModeChange: (v: GuideMode) => void;
  onThumbnailChange: (v: string) => void;
  onEmbedUrlChange: (v: string) => void;
  onExternalUrlChange: (v: string) => void;
  onIsActiveChange: (v: boolean) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

export const GuideForm: React.FC<GuideFormProps> = ({
  editingId,
  categories,
  title,
  description,
  categoryId,
  mode,
  thumbnailUrl,
  embedUrl,
  externalUrl,
  isActive,
  saving,
  onTitleChange,
  onDescriptionChange,
  onCategoryChange,
  onModeChange,
  onThumbnailChange,
  onEmbedUrlChange,
  onExternalUrlChange,
  onIsActiveChange,
  onSubmit,
  onClose,
}) => {
  return (
    <form
      noValidate
      onSubmit={onSubmit}
      className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
    >
      <div className="flex items-center justify-between border-b border-slate-100 pb-3">
        <h3 className="text-sm font-semibold text-slate-900">
          {editingId ? 'Edit Guide' : 'Add Guide'}
        </h3>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded hover:bg-slate-100 text-slate-500"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Title
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => onTitleChange(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Category
          </label>
          <select
            value={categoryId}
            onChange={(e) => onCategoryChange(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">
          Short Description
        </label>
        <textarea
          rows={2}
          value={description}
          onChange={(e) => onDescriptionChange(e.target.value)}
          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Display Mode
          </label>
          <select
            value={mode}
            onChange={(e) => onModeChange(e.target.value as GuideMode)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
          >
            <option value="embed">Embedded Reference (iframe)</option>
            <option value="external">Official External Link</option>
            <option value="builtin">Built-in Interactive Module</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Thumbnail URL (optional)
          </label>
          <input
            type="text"
            value={thumbnailUrl}
            onChange={(e) => onThumbnailChange(e.target.value)}
            placeholder="https://... or leave blank"
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
        </div>
      </div>

      {mode === 'embed' && (
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Embed URL (or paste full &lt;iframe&gt; snippet)
          </label>
          <input
            type="text"
            value={embedUrl}
            onChange={(e) => onEmbedUrlChange(e.target.value)}
            placeholder="https://example.com/embed or <iframe src='...'>"
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
        </div>
      )}

      {mode === 'external' && (
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Official External URL
          </label>
          <input
            type="text"
            value={externalUrl}
            onChange={(e) => onExternalUrlChange(e.target.value)}
            placeholder="https://..."
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
        </div>
      )}

      <label className="inline-flex items-center gap-2 text-xs text-slate-700">
        <input
          type="checkbox"
          checked={isActive}
          onChange={(e) => onIsActiveChange(e.target.checked)}
          className="rounded border-slate-300"
        />
        Visible in library
      </label>

      <div className="flex justify-end gap-2 pt-2">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 rounded-md border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving}
          className="px-4 py-2 rounded-md bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Save Guide'}
        </button>
      </div>
    </form>
  );
};
