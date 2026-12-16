import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Plus, Pencil, Trash2, ExternalLink, ArrowLeft, Save, Eye, EyeOff, Image as ImageIcon, CheckCircle,
  AlertTriangle, FileText, X
} from 'lucide-react';
import { api } from '../api';
import { useLanguage } from '../context/LanguageContext';
import { useSite } from '../context/SiteContext';
import { publicSiteUrl } from './SuperAdminWebsite';
import Markdown from '../utils/markdown';

const EMPTY_POST = {
  title: '', slug: '', excerpt: '', postBody: '', coverImage: '', language: 'en', status: 'draft', seoTitle: '', seoDescription: ''
};
const MAX_UPLOAD_BYTES = 140 * 1024; // an uploaded cover is stored in the post; bigger pictures need a link
const inputCls = 'w-full px-3 py-2 border border-slate-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-indigo-500 bg-white';

const formatDate = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};
const BLOG_PATH = '/blog/';
const postUrl = (slug) => `${publicSiteUrl()}blog/${slug}`;

// Super admin: write, edit, publish and remove blog posts (public at /blog)
export default function SuperAdminBlog() {
  const { t } = useLanguage();
  const { reload: reloadSite } = useSite();
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null); // null = list, 'new', or a post id
  const [notice, setNotice] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setPosts(await api.getAdminPosts());
    } catch (err) {
      setError(err.message || t('blogAdmin.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { load(); }, [load]);

  const remove = async (post) => {
    if (!window.confirm(t('blogAdmin.deleteConfirm', { title: post.title }))) return;
    try {
      await api.deletePost(post.id);
      setNotice({ type: 'success', text: t('blogAdmin.deleted') });
      load();
      reloadSite();
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    }
  };

  if (editing) {
    return (
      <PostEditor
        postId={editing === 'new' ? null : editing}
        onClose={(saved) => {
          setEditing(null);
          if (saved) setNotice({ type: 'success', text: t('blogAdmin.savedNotice') });
          load();
          reloadSite();
        }}
      />
    );
  }

  const published = posts.filter(p => p.status === 'published').length;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-xs text-slate-500 max-w-2xl">{t('blogAdmin.intro', { published, drafts: posts.length - published })}</p>
        <div className="flex gap-2 shrink-0">
          <a
            href={`${publicSiteUrl()}blog`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-xs font-bold text-slate-700"
          >
            <ExternalLink className="w-3.5 h-3.5" /> {t('blogAdmin.openBlog')}
          </a>
          <button
            type="button"
            onClick={() => { setNotice(null); setEditing('new'); }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
          >
            <Plus className="w-4 h-4" /> {t('blogAdmin.newPost')}
          </button>
        </div>
      </div>

      {notice && (
        <div className={`p-3 rounded-lg flex items-center gap-2 text-xs font-semibold ${
          notice.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
        }`}>
          {notice.type === 'success' ? <CheckCircle className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
          {notice.text}
        </div>
      )}
      {error && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">{error}</div>}

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {!loading && posts.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-sm flex flex-col items-center gap-2">
            <FileText className="w-8 h-8" />
            {t('blogAdmin.empty')}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="text-left px-4 py-3">{t('blogAdmin.colTitle')}</th>
                  <th className="text-left px-4 py-3">{t('blogAdmin.colStatus')}</th>
                  <th className="text-left px-4 py-3">{t('blogAdmin.colLanguage')}</th>
                  <th className="text-left px-4 py-3">{t('blogAdmin.colDate')}</th>
                  <th className="text-right px-4 py-3">{t('blogAdmin.colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && posts.length === 0 && (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-400">{t('blogAdmin.loading')}</td></tr>
                )}
                {posts.map(p => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-900">{p.title}</div>
                      <div className="text-[11px] text-slate-400 font-mono">{BLOG_PATH}{p.slug}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        p.status === 'published' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
                      }`}>
                        {t(`blogAdmin.status_${p.status}`)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs">{t(`blogAdmin.lang_${p.language || 'en'}`)}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">{formatDate(p.published_at || p.updated_at)}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                      {p.status === 'published' && (
                        <a href={postUrl(p.slug)} target="_blank" rel="noopener noreferrer" className="inline-flex p-2 rounded-lg text-slate-500 hover:bg-slate-100" title={t('blogAdmin.view')} aria-label={t('blogAdmin.view')}>
                          <ExternalLink className="w-4 h-4" />
                        </a>
                      )}
                      <button type="button" onClick={() => { setNotice(null); setEditing(p.id); }} className="inline-flex p-2 rounded-lg text-indigo-600 hover:bg-indigo-50" title={t('blogAdmin.edit')} aria-label={t('blogAdmin.edit')}>
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button type="button" onClick={() => remove(p)} className="inline-flex p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" title={t('blogAdmin.delete')} aria-label={t('blogAdmin.delete')}>
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function PostEditor({ postId, onClose }) {
  const { t } = useLanguage();
  const [form, setForm] = useState(EMPTY_POST);
  const [loaded, setLoaded] = useState(!postId);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [preview, setPreview] = useState(false);
  const [currentId, setCurrentId] = useState(postId);
  const [savedSlug, setSavedSlug] = useState('');
  const fileRef = useRef(null);

  useEffect(() => {
    if (!postId) return;
    api.getAdminPost(postId)
      .then(p => {
        setForm({
          title: p.title || '', slug: p.slug || '', excerpt: p.excerpt || '', postBody: p.body || '',
          coverImage: p.cover_image || '', language: p.language || 'en', status: p.status || 'draft',
          seoTitle: p.seo_title || '', seoDescription: p.seo_description || ''
        });
        setSavedSlug(p.status === 'published' ? p.slug : '');
        setLoaded(true);
      })
      .catch(err => { setMessage({ type: 'error', text: err.message }); setLoaded(true); });
  }, [postId]);

  const set = (name) => (e) => setForm(prev => ({ ...prev, [name]: e.target.value }));

  const pickImage = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp|gif)$/.test(file.type)) {
      setMessage({ type: 'error', text: t('blogAdmin.imageType') });
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setMessage({ type: 'error', text: t('blogAdmin.imageTooBig') });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setForm(prev => ({ ...prev, coverImage: String(reader.result) }));
    reader.readAsDataURL(file);
  };

  const save = async (statusOverride) => {
    setBusy(true);
    setMessage(null);
    const payload = { ...form, status: statusOverride || form.status };
    try {
      const res = currentId ? await api.updatePost(currentId, payload) : await api.createPost(payload);
      setCurrentId(res.id);
      setForm(prev => ({ ...prev, slug: res.slug, status: res.status }));
      setSavedSlug(res.status === 'published' ? res.slug : '');
      setMessage({ type: 'success', text: res.status === 'published' ? t('blogAdmin.publishedMsg') : t('blogAdmin.draftSaved') });
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  if (!loaded) return <div className="p-10 text-center text-slate-400 text-sm">{t('blogAdmin.loading')}</div>;

  const isPublished = form.status === 'published';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={() => onClose(!!currentId)} className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-600 hover:text-slate-900">
          <ArrowLeft className="w-4 h-4" /> {t('blogAdmin.backToPosts')}
        </button>
        <div className="flex flex-wrap gap-2">
          {savedSlug && (
            <a href={postUrl(savedSlug)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs font-bold text-slate-700">
              <ExternalLink className="w-3.5 h-3.5" /> {t('blogAdmin.view')}
            </a>
          )}
          <button type="button" onClick={() => setPreview(p => !p)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs font-bold text-slate-700">
            {preview ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />} {preview ? t('blogAdmin.hidePreview') : t('blogAdmin.preview')}
          </button>
          {isPublished ? (
            <>
              <button type="button" disabled={busy} onClick={() => save('draft')} className="px-3 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs font-bold text-slate-700 disabled:opacity-50">
                {t('blogAdmin.unpublish')}
              </button>
              <button type="button" disabled={busy} onClick={() => save('published')} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50">
                <Save className="w-3.5 h-3.5" /> {busy ? t('blogAdmin.saving') : t('blogAdmin.update')}
              </button>
            </>
          ) : (
            <>
              <button type="button" disabled={busy} onClick={() => save('draft')} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs font-bold text-slate-700 disabled:opacity-50">
                <Save className="w-3.5 h-3.5" /> {t('blogAdmin.saveDraft')}
              </button>
              <button type="button" disabled={busy} onClick={() => save('published')} className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50">
                {busy ? t('blogAdmin.saving') : t('blogAdmin.publish')}
              </button>
            </>
          )}
        </div>
      </div>

      {message && (
        <div className={`p-3 rounded-lg flex items-center gap-2 text-xs font-semibold ${
          message.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
        }`}>
          {message.type === 'success' ? <CheckCircle className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
          {message.text}
        </div>
      )}

      <div className={`grid gap-4 ${preview ? 'xl:grid-cols-2' : ''}`}>
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
          <label className="block">
            <span className="text-xs font-bold text-slate-700">{t('blogAdmin.title')}</span>
            <input value={form.title} onChange={set('title')} maxLength={200} className={`${inputCls} mt-1 text-base font-bold`} placeholder={t('blogAdmin.titlePlaceholder')} />
          </label>

          <div className="grid sm:grid-cols-3 gap-3">
            <label className="block sm:col-span-2">
              <span className="text-xs font-bold text-slate-700">{t('blogAdmin.slug')}</span>
              <div className="flex items-center mt-1">
                <span className="px-2 py-2 text-xs text-slate-500 bg-slate-100 border border-r-0 border-slate-300 rounded-l-lg font-mono">{BLOG_PATH}</span>
                <input value={form.slug} onChange={set('slug')} maxLength={80} placeholder={t('blogAdmin.slugPlaceholder')} className="flex-1 min-w-0 px-3 py-2 border border-slate-300 rounded-r-lg text-sm outline-none focus:ring-2 focus:ring-indigo-500 font-mono" />
              </div>
            </label>
            <label className="block">
              <span className="text-xs font-bold text-slate-700">{t('blogAdmin.language')}</span>
              <select value={form.language} onChange={set('language')} className={`${inputCls} mt-1`}>
                <option value="en">{t('blogAdmin.lang_en')}</option>
                <option value="hi">{t('blogAdmin.lang_hi')}</option>
              </select>
            </label>
          </div>

          <label className="block">
            <span className="text-xs font-bold text-slate-700">{t('blogAdmin.excerpt')}</span>
            <textarea value={form.excerpt} onChange={set('excerpt')} maxLength={400} rows={2} className={`${inputCls} mt-1 resize-y`} placeholder={t('blogAdmin.excerptPlaceholder')} />
          </label>

          <div>
            <span className="text-xs font-bold text-slate-700">{t('blogAdmin.cover')}</span>
            <div className="flex flex-col sm:flex-row gap-2 mt-1">
              <input
                value={form.coverImage.startsWith('data:') ? t('blogAdmin.uploadedPicture') : form.coverImage}
                onChange={set('coverImage')}
                readOnly={form.coverImage.startsWith('data:')}
                placeholder={t('blogAdmin.coverPlaceholder')}
                className={`${inputCls} flex-1`}
              />
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={pickImage} className="hidden" />
              <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs font-bold text-slate-700">
                <ImageIcon className="w-3.5 h-3.5" /> {t('blogAdmin.upload')}
              </button>
              {form.coverImage && (
                <button type="button" onClick={() => setForm(prev => ({ ...prev, coverImage: '' }))} className="inline-flex items-center justify-center p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" aria-label={t('blogAdmin.removeCover')} title={t('blogAdmin.removeCover')}>
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <div className="text-[10px] text-slate-400 mt-1">{t('blogAdmin.coverHelp')}</div>
            {form.coverImage && /^(https:\/\/|data:image\/)/.test(form.coverImage) && (
              <img src={form.coverImage} alt="" className="mt-2 max-h-40 rounded-xl border border-slate-200" />
            )}
          </div>

          <label className="block">
            <span className="text-xs font-bold text-slate-700">{t('blogAdmin.body')}</span>
            <textarea value={form.postBody} onChange={set('postBody')} rows={18} className={`${inputCls} mt-1 font-mono text-[13px] leading-relaxed resize-y`} placeholder={t('blogAdmin.bodyPlaceholder')} />
            <span className="text-[10px] text-slate-500 block mt-1">{t('blogAdmin.formatHelp')}</span>
          </label>

          <details className="rounded-xl border border-slate-200 p-3">
            <summary className="text-xs font-bold text-slate-700 cursor-pointer">{t('blogAdmin.seo')}</summary>
            <div className="space-y-3 mt-3">
              <label className="block">
                <span className="text-xs font-bold text-slate-700">{t('blogAdmin.seoTitle')}</span>
                <input value={form.seoTitle} onChange={set('seoTitle')} maxLength={120} className={`${inputCls} mt-1`} />
              </label>
              <label className="block">
                <span className="text-xs font-bold text-slate-700">{t('blogAdmin.seoDescription')}</span>
                <textarea value={form.seoDescription} onChange={set('seoDescription')} maxLength={300} rows={2} className={`${inputCls} mt-1 resize-y`} />
              </label>
              <div className="text-[10px] text-slate-500">{t('blogAdmin.seoHelp')}</div>
            </div>
          </details>
        </div>

        {preview && (
          <div className="bg-slate-50 rounded-2xl border border-slate-200 p-5 sm:p-8 space-y-4 xl:max-h-[calc(100vh-12rem)] xl:overflow-y-auto">
            <div className="text-[10px] font-black text-slate-400 uppercase tracking-wider">{t('blogAdmin.preview')}</div>
            <h1 className="text-3xl font-black text-slate-900 leading-tight">{form.title || t('blogAdmin.titlePlaceholder')}</h1>
            {form.excerpt && <p className="text-lg text-slate-600">{form.excerpt}</p>}
            {form.coverImage && /^(https:\/\/|data:image\/)/.test(form.coverImage) && <img src={form.coverImage} alt="" className="w-full rounded-2xl border border-slate-200" />}
            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <Markdown source={form.postBody} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
