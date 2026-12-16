import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  Plus, Pencil, Trash2, ExternalLink, ArrowLeft, Save, Image as ImageIcon, CheckCircle,
  AlertTriangle, FileText, X, Copy, CalendarClock, Send, RotateCcw
} from 'lucide-react';
import { api } from '../api';
import { useLanguage } from '../context/LanguageContext';
import { useSite } from '../context/SiteContext';
import { publicSiteUrl } from './SuperAdminWebsite';
import { formatDateTime } from './SuperAdminEnquiries';
import MarkdownEditor from './MarkdownEditor';

const EMPTY_POST = {
  title: '', slug: '', excerpt: '', postBody: '', coverImage: '', language: 'en', status: 'draft', seoTitle: '', seoDescription: ''
};
const MAX_UPLOAD_BYTES = 140 * 1024; // an uploaded cover is stored in the post; bigger pictures need a link
const inputCls = 'w-full px-3 py-2 border border-slate-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-indigo-500 bg-white';
const BLOG_PATH = '/blog/';
const postUrl = (slug) => `${publicSiteUrl()}blog/${slug}`;
const BACKUP_PREFIX = 'blog_editor_backup_';

// draft | scheduled (published, time still ahead) | live
export function postState(post, now = Date.now()) {
  if (!post || post.status !== 'published') return 'draft';
  const at = post.published_at ? new Date(post.published_at).getTime() : 0;
  return at > now ? 'scheduled' : 'live';
}

// ISO time <-> the value of an <input type="datetime-local"> (the computer's own time zone)
const pad = (n) => String(n).padStart(2, '0');
function toLocalInput(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function fromLocalInput(value) {
  if (!value) return '';
  const d = new Date(value);
  return isNaN(d.getTime()) ? '' : d.toISOString();
}
// Tomorrow 9:00 in the morning: the usual time for a daily post
function defaultScheduleTime() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return toLocalInput(d.toISOString());
}

const STATE_BADGE = {
  draft: 'bg-slate-100 text-slate-600',
  scheduled: 'bg-amber-100 text-amber-800',
  live: 'bg-emerald-100 text-emerald-800'
};

// Super admin: write, schedule, publish and remove blog posts (public at /blog)
export default function SuperAdminBlog() {
  const { t } = useLanguage();
  const { reload: reloadSite } = useSite();
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null); // null = list, else { id } or { copyFrom }
  const [notice, setNotice] = useState(null);
  const [filter, setFilter] = useState('all');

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

  const counts = useMemo(() => {
    const now = Date.now();
    const c = { all: posts.length, live: 0, scheduled: 0, draft: 0 };
    posts.forEach(p => { c[postState(p, now)]++; });
    return c;
  }, [posts]);

  if (editing) {
    return (
      <PostEditor
        postId={editing.id || null}
        copyFrom={editing.copyFrom || null}
        onClose={(saved) => {
          setEditing(null);
          if (saved) setNotice({ type: 'success', text: t('blogAdmin.savedNotice') });
          load();
          reloadSite();
        }}
      />
    );
  }

  const now = Date.now();
  const shown = filter === 'all' ? posts : posts.filter(p => postState(p, now) === filter);
  const filters = [['all', 'blogAdmin.filter_all'], ['live', 'blogAdmin.filter_live'], ['scheduled', 'blogAdmin.filter_scheduled'], ['draft', 'blogAdmin.filter_draft']];

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-xs text-slate-500 max-w-2xl">{t('blogAdmin.intro', { live: counts.live, scheduled: counts.scheduled, drafts: counts.draft })}</p>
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
            onClick={() => { setNotice(null); setEditing({ id: null }); }}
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

      <div className="flex flex-wrap gap-1.5">
        {filters.map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setFilter(id)}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border ${
              filter === id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
            }`}
          >
            {t(label)} <span className="opacity-60">{counts[id]}</span>
          </button>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {!loading && shown.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-sm flex flex-col items-center gap-2">
            <FileText className="w-8 h-8" />
            {posts.length === 0 ? t('blogAdmin.empty') : t('blogAdmin.emptyFilter')}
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
                {shown.map(p => {
                  const state = postState(p, now);
                  return (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <button type="button" onClick={() => { setNotice(null); setEditing({ id: p.id }); }} className="font-bold text-slate-900 hover:text-indigo-700 text-left">
                          {p.title}
                        </button>
                        <div className="text-[11px] text-slate-400 font-mono">{BLOG_PATH}{p.slug}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${STATE_BADGE[state]}`}>
                          {state === 'scheduled' && <CalendarClock className="w-3 h-3" />}
                          {t(`blogAdmin.state_${state}`)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs">{t(`blogAdmin.lang_${p.language || 'en'}`)}</td>
                      <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                        {state === 'draft' ? formatDateTime(p.updated_at) : formatDateTime(p.published_at)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                        {state === 'live' && (
                          <a href={postUrl(p.slug)} target="_blank" rel="noopener noreferrer" className="inline-flex p-2 rounded-lg text-slate-500 hover:bg-slate-100" title={t('blogAdmin.view')} aria-label={t('blogAdmin.view')}>
                            <ExternalLink className="w-4 h-4" />
                          </a>
                        )}
                        <button type="button" onClick={() => { setNotice(null); setEditing({ id: p.id }); }} className="inline-flex p-2 rounded-lg text-indigo-600 hover:bg-indigo-50" title={t('blogAdmin.edit')} aria-label={t('blogAdmin.edit')}>
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button type="button" onClick={() => { setNotice(null); setEditing({ copyFrom: p.id }); }} className="inline-flex p-2 rounded-lg text-slate-500 hover:bg-slate-100" title={t('blogAdmin.duplicate')} aria-label={t('blogAdmin.duplicate')}>
                          <Copy className="w-4 h-4" />
                        </button>
                        <button type="button" onClick={() => remove(p)} className="inline-flex p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" title={t('blogAdmin.delete')} aria-label={t('blogAdmin.delete')}>
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function PostEditor({ postId, copyFrom, onClose }) {
  const { t } = useLanguage();
  const [form, setForm] = useState(EMPTY_POST);
  const [savedSnapshot, setSavedSnapshot] = useState(JSON.stringify(EMPTY_POST));
  const [loaded, setLoaded] = useState(!postId && !copyFrom);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [currentId, setCurrentId] = useState(postId);
  const [publishedAt, setPublishedAt] = useState(null); // saved publish time (null = never published)
  const [whenMode, setWhenMode] = useState('now'); // now | schedule
  const [scheduleAt, setScheduleAt] = useState(defaultScheduleTime);
  const [backup, setBackup] = useState(null); // unsaved text found from an earlier visit
  const fileRef = useRef(null);
  const backupKey = `${BACKUP_PREFIX}${currentId || 'new'}`;

  // Load the post (or the one being duplicated)
  useEffect(() => {
    const sourceId = postId || copyFrom;
    if (!sourceId) return;
    api.getAdminPost(sourceId)
      .then(p => {
        const next = {
          title: copyFrom ? t('blogAdmin.copyTitle', { title: p.title || '' }) : (p.title || ''),
          slug: copyFrom ? '' : (p.slug || ''),
          excerpt: p.excerpt || '', postBody: p.body || '',
          coverImage: p.cover_image || '', language: p.language || 'en',
          status: copyFrom ? 'draft' : (p.status || 'draft'),
          seoTitle: copyFrom ? '' : (p.seo_title || ''), seoDescription: copyFrom ? '' : (p.seo_description || '')
        };
        setForm(next);
        if (copyFrom) {
          setSavedSnapshot(JSON.stringify(EMPTY_POST));
        } else {
          setSavedSnapshot(JSON.stringify(next));
          setPublishedAt(p.status === 'published' ? p.published_at : null);
          if (postState(p) === 'scheduled') {
            setWhenMode('schedule');
            setScheduleAt(toLocalInput(p.published_at));
          }
        }
        setLoaded(true);
      })
      .catch(err => { setMessage({ type: 'error', text: err.message }); setLoaded(true); });
    // Not again on a language switch: that would throw away what is being typed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postId, copyFrom]);

  // Unsaved text left from an earlier visit (browser closed, page refreshed...)
  useEffect(() => {
    if (!loaded || copyFrom) return;
    try {
      const saved = JSON.parse(localStorage.getItem(backupKey) || 'null');
      if (saved && saved.form && JSON.stringify(saved.form) !== savedSnapshot) setBackup(saved);
    } catch {
      localStorage.removeItem(backupKey);
    }
    // Only when the editor opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  const dirty = JSON.stringify(form) !== savedSnapshot;

  // Keep a copy of unsaved changes in this browser, so nothing is lost
  useEffect(() => {
    if (!loaded || backup) return undefined;
    const timer = setTimeout(() => {
      try {
        if (dirty) localStorage.setItem(backupKey, JSON.stringify({ form, at: new Date().toISOString() }));
        else localStorage.removeItem(backupKey);
      } catch {
        // storage full (a large uploaded cover): skip the backup
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [form, dirty, loaded, backup, backupKey]);

  // Warn before closing the tab with unsaved changes
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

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

  const state = postState({ status: form.status, published_at: publishedAt });
  const scheduleIso = whenMode === 'schedule' ? fromLocalInput(scheduleAt) : '';
  const schedulingAhead = !!scheduleIso && new Date(scheduleIso).getTime() > Date.now();

  const save = async (target) => {
    if (busy) return;
    if (target === 'published' && whenMode === 'schedule' && !scheduleIso) {
      setMessage({ type: 'error', text: t('blogAdmin.scheduleRequired') });
      return;
    }
    setBusy(true);
    setMessage(null);
    const payload = { ...form, status: target, publishAt: target === 'published' ? scheduleIso : '' };
    try {
      const res = currentId ? await api.updatePost(currentId, payload) : await api.createPost(payload);
      const next = { ...form, slug: res.slug, status: res.status };
      if (!currentId) localStorage.removeItem(`${BACKUP_PREFIX}new`);
      localStorage.removeItem(`${BACKUP_PREFIX}${res.id}`);
      setCurrentId(res.id);
      setForm(next);
      setSavedSnapshot(JSON.stringify(next));
      setPublishedAt(res.status === 'published' ? res.published_at : null);
      const saved = postState(res);
      if (saved === 'live' && whenMode === 'schedule') setWhenMode('now');
      setMessage({
        type: 'success',
        text: saved === 'scheduled' ? t('blogAdmin.scheduledMsg', { date: formatDateTime(res.published_at) })
          : saved === 'live' ? t('blogAdmin.publishedMsg') : t('blogAdmin.draftSaved')
      });
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  // Ctrl+S: save as it is (a live or scheduled post stays so; a draft stays a draft)
  const quickSave = () => save(form.status === 'published' ? 'published' : 'draft');

  const close = () => {
    if (dirty && !window.confirm(t('blogAdmin.unsavedLeave'))) return;
    if (!dirty) localStorage.removeItem(backupKey);
    onClose(!!currentId);
  };

  const restoreBackup = () => {
    setForm({ ...EMPTY_POST, ...backup.form });
    setBackup(null);
  };
  const discardBackup = () => {
    localStorage.removeItem(backupKey);
    setBackup(null);
  };

  if (!loaded) return <div className="p-10 text-center text-slate-400 text-sm">{t('blogAdmin.loading')}</div>;

  const primaryLabel = schedulingAhead ? t('blogAdmin.schedule') : state === 'draft' ? t('blogAdmin.publish') : t('blogAdmin.update');
  const PrimaryIcon = schedulingAhead ? CalendarClock : Send;

  return (
    <div className="space-y-4">
      {/* Top bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button type="button" onClick={close} className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-600 hover:text-slate-900">
            <ArrowLeft className="w-4 h-4" /> {t('blogAdmin.backToPosts')}
          </button>
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${STATE_BADGE[state]}`}>
            {t(`blogAdmin.state_${state}`)}
          </span>
          <span className={`text-[11px] ${dirty ? 'text-amber-600 font-bold' : 'text-slate-400'}`}>
            {dirty ? t('blogAdmin.unsaved') : t('blogAdmin.allSaved')}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {state === 'live' && form.slug && (
            <a href={postUrl(form.slug)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs font-bold text-slate-700">
              <ExternalLink className="w-3.5 h-3.5" /> {t('blogAdmin.view')}
            </a>
          )}
          <button type="button" disabled={busy} onClick={() => save('draft')} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs font-bold text-slate-700 disabled:opacity-50">
            <Save className="w-3.5 h-3.5" /> {state === 'draft' ? t('blogAdmin.saveDraft') : t('blogAdmin.unpublish')}
          </button>
          <button type="button" disabled={busy} onClick={() => save('published')} className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-xs font-bold disabled:opacity-50 ${
            schedulingAhead ? 'bg-amber-600 hover:bg-amber-700' : 'bg-emerald-600 hover:bg-emerald-700'
          }`}>
            <PrimaryIcon className="w-3.5 h-3.5" /> {busy ? t('blogAdmin.saving') : primaryLabel}
          </button>
        </div>
      </div>

      {backup && (
        <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold flex flex-wrap items-center gap-2">
          <RotateCcw className="w-4 h-4" />
          <span className="flex-1">{t('blogAdmin.restoreFound', { date: formatDateTime(backup.at) })}</span>
          <button type="button" onClick={restoreBackup} className="px-3 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white font-bold">{t('blogAdmin.restore')}</button>
          <button type="button" onClick={discardBackup} className="px-3 py-1 rounded-md bg-white border border-amber-300 hover:bg-amber-100 font-bold">{t('blogAdmin.discard')}</button>
        </div>
      )}

      {message && (
        <div className={`p-3 rounded-lg flex items-center gap-2 text-xs font-semibold ${
          message.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
        }`}>
          {message.type === 'success' ? <CheckCircle className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
          {message.text}
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        {/* Writing */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 space-y-4 min-w-0">
          <input
            value={form.title}
            onChange={set('title')}
            maxLength={200}
            aria-label={t('blogAdmin.title')}
            placeholder={t('blogAdmin.titlePlaceholder')}
            className="w-full px-1 py-2 text-2xl font-black text-slate-900 border-0 border-b-2 border-slate-200 focus:border-indigo-500 outline-none bg-transparent"
          />
          <label className="block">
            <span className="text-xs font-bold text-slate-700">{t('blogAdmin.excerpt')}</span>
            <textarea value={form.excerpt} onChange={set('excerpt')} maxLength={400} rows={2} className={`${inputCls} mt-1 resize-y`} placeholder={t('blogAdmin.excerptPlaceholder')} />
          </label>
          <div>
            <span className="text-xs font-bold text-slate-700 block mb-1">{t('blogAdmin.body')}</span>
            <MarkdownEditor
              value={form.postBody}
              onChange={(v) => setForm(prev => ({ ...prev, postBody: v }))}
              onSave={quickSave}
              placeholder={t('blogAdmin.bodyPlaceholder')}
            />
            <span className="text-[10px] text-slate-500 block mt-1">{t('blogAdmin.formatHelp')}</span>
          </div>
        </div>

        {/* Settings */}
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
            <div className="text-xs font-black text-slate-800 uppercase tracking-wider">{t('blogAdmin.publishing')}</div>
            {state !== 'draft' && publishedAt && (
              <div className="text-xs text-slate-600">
                {state === 'scheduled'
                  ? t('blogAdmin.scheduledFor', { date: formatDateTime(publishedAt) })
                  : t('blogAdmin.liveSince', { date: formatDateTime(publishedAt) })}
              </div>
            )}
            {state !== 'live' && (
              <>
                <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input type="radio" name="when" checked={whenMode === 'now'} onChange={() => setWhenMode('now')} />
                  {t('blogAdmin.publishNow')}
                </label>
                <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input type="radio" name="when" checked={whenMode === 'schedule'} onChange={() => setWhenMode('schedule')} />
                  {t('blogAdmin.publishLater')}
                </label>
                {whenMode === 'schedule' && (
                  <div className="space-y-1">
                    <input
                      type="datetime-local"
                      value={scheduleAt}
                      onChange={(e) => setScheduleAt(e.target.value)}
                      aria-label={t('blogAdmin.publishAt')}
                      className={inputCls}
                    />
                    <div className="text-[10px] text-slate-500">{t('blogAdmin.scheduleHelp')}</div>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
            <div className="text-xs font-black text-slate-800 uppercase tracking-wider">{t('blogAdmin.settings')}</div>
            <label className="block">
              <span className="text-xs font-bold text-slate-700">{t('blogAdmin.language')}</span>
              <select value={form.language} onChange={set('language')} className={`${inputCls} mt-1`}>
                <option value="en">{t('blogAdmin.lang_en')}</option>
                <option value="hi">{t('blogAdmin.lang_hi')}</option>
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-bold text-slate-700">{t('blogAdmin.slug')}</span>
              <div className="flex items-center mt-1">
                <span className="px-2 py-2 text-xs text-slate-500 bg-slate-100 border border-r-0 border-slate-300 rounded-l-lg font-mono">{BLOG_PATH}</span>
                <input value={form.slug} onChange={set('slug')} maxLength={80} placeholder={t('blogAdmin.slugPlaceholder')} className="flex-1 min-w-0 px-3 py-2 border border-slate-300 rounded-r-lg text-sm outline-none focus:ring-2 focus:ring-indigo-500 font-mono" />
              </div>
            </label>
            <div>
              <span className="text-xs font-bold text-slate-700">{t('blogAdmin.cover')}</span>
              <div className="flex gap-2 mt-1">
                <input
                  value={form.coverImage.startsWith('data:') ? t('blogAdmin.uploadedPicture') : form.coverImage}
                  onChange={set('coverImage')}
                  readOnly={form.coverImage.startsWith('data:')}
                  placeholder={t('blogAdmin.coverPlaceholder')}
                  className={`${inputCls} flex-1 min-w-0`}
                />
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={pickImage} className="hidden" />
                <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center justify-center p-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-700" title={t('blogAdmin.upload')} aria-label={t('blogAdmin.upload')}>
                  <ImageIcon className="w-4 h-4" />
                </button>
                {form.coverImage && (
                  <button type="button" onClick={() => setForm(prev => ({ ...prev, coverImage: '' }))} className="inline-flex items-center justify-center p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" aria-label={t('blogAdmin.removeCover')} title={t('blogAdmin.removeCover')}>
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <div className="text-[10px] text-slate-400 mt-1">{t('blogAdmin.coverHelp')}</div>
              {form.coverImage && /^(https:\/\/|data:image\/)/.test(form.coverImage) && (
                <img src={form.coverImage} alt="" className="mt-2 max-h-36 w-full object-cover rounded-xl border border-slate-200" />
              )}
            </div>
          </div>

          <details className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
            <summary className="text-xs font-black text-slate-800 uppercase tracking-wider cursor-pointer">{t('blogAdmin.seo')}</summary>
            <div className="space-y-3 mt-3">
              <label className="block">
                <span className="text-xs font-bold text-slate-700">{t('blogAdmin.seoTitle')}</span>
                <input value={form.seoTitle} onChange={set('seoTitle')} maxLength={120} className={`${inputCls} mt-1`} />
              </label>
              <label className="block">
                <span className="text-xs font-bold text-slate-700">{t('blogAdmin.seoDescription')}</span>
                <textarea value={form.seoDescription} onChange={set('seoDescription')} maxLength={300} rows={3} className={`${inputCls} mt-1 resize-y`} />
              </label>
              <div className="text-[10px] text-slate-500">{t('blogAdmin.seoHelp')}</div>
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}
