import React, { useState, useEffect, useCallback } from 'react';
import { ArrowLeft, ArrowRight, Calendar, User, BookOpen } from 'lucide-react';
import { api } from '../api';
import { useLanguage, SUPPORTED_LANGUAGES } from '../context/LanguageContext';
import Markdown from '../utils/markdown';
import { LegalLinks } from './LegalPage';

const PAGE_SIZE = 12;

// "/blog" → null, "/blog/my-post" → "my-post"
const slugFromPath = (path) => {
  const m = /^\/blog\/([^/?#]+)\/?$/i.exec(path);
  return m ? decodeURIComponent(m[1]).toLowerCase() : null;
};

export const isBlogPath = (path = window.location.pathname) => /^\/blog(\/[^/]+)?\/?$/i.test(path);

const formatDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
};

// Public blog: /blog (all posts) and /blog/<slug> (one post). Moves between them without reloading.
export default function BlogPage() {
  const { t, language, setLanguage } = useLanguage();
  const [path, setPath] = useState(window.location.pathname);

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((to) => (e) => {
    if (e && (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1)) return; // new tab: let the browser do it
    e?.preventDefault();
    window.history.pushState({}, '', to);
    setPath(to);
    window.scrollTo(0, 0);
  }, []);

  const slug = slugFromPath(path);

  return (
    <div className="min-h-screen bg-[#fbf9f4] text-stone-800 flex flex-col">
      <header className="border-b border-stone-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <a href="/" className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-md bg-emerald-800 text-white flex items-center justify-center shrink-0" aria-hidden="true"><BookOpen className="w-5 h-5" /></span>
            <span className="font-semibold text-lg text-stone-900 truncate">{t('landing.arhatpro')}</span>
            <span className="hidden sm:inline text-stone-400">/</span>
            <span className="hidden sm:inline text-stone-600">{t('blog.title')}</span>
          </a>
          <div className="flex items-center gap-2">
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="bg-white border border-stone-300 rounded-md px-2 py-1.5 text-sm text-stone-700 focus:outline-none focus:ring-2 focus:ring-emerald-700"
              aria-label={t('landing.selectLanguage')}
            >
              {SUPPORTED_LANGUAGES.map(l => <option key={l.code} value={l.code}>{l.nativeName}</option>)}
            </select>
            <a href="/" className="hidden sm:inline-flex items-center gap-1 px-3.5 py-2 rounded-md bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold">
              {t('blog.tryFree')} <ArrowRight className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        {slug ? <PostView slug={slug} navigate={navigate} /> : <PostList navigate={navigate} />}
      </main>

      <footer className="border-t border-stone-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 text-xs text-stone-500 flex flex-col sm:flex-row justify-between gap-2">
          <span>{t('landing.copyright', { year: new Date().getFullYear() })}</span>
          <LegalLinks />
          <a href="/" className="font-semibold text-emerald-800 hover:underline">{t('blog.backToSite')}</a>
        </div>
      </footer>
    </div>
  );
}

function PostList({ navigate }) {
  const { t, language } = useLanguage();
  const [posts, setPosts] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // Posts in the reader's language; all posts when there are none in it
  const [langFilter, setLangFilter] = useState(language);

  const load = useCallback(async (offset, lang) => {
    setLoading(true);
    setError('');
    try {
      let res = await api.getBlogPosts({ limit: PAGE_SIZE, offset, lang });
      if (!offset && lang && !(res.total > 0)) {
        lang = '';
        res = await api.getBlogPosts({ limit: PAGE_SIZE, offset });
      }
      setLangFilter(lang);
      setPosts(prev => (offset ? [...prev, ...(res.posts || [])] : (res.posts || [])));
      setTotal(res.total || 0);
    } catch (err) {
      setError(err.message || t('blog.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    document.title = `${t('blog.title')} | ${t('landing.arhatpro')}`;
    load(0, language);
  }, [load, t, language]);

  return (
    <div className="space-y-8">
      <div className="max-w-2xl space-y-2">
        <h1 className="font-serif text-3xl sm:text-4xl text-stone-900">{t('blog.heading')}</h1>
        <p className="text-stone-600">{t('blog.subheading')}</p>
      </div>

      {error && <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm text-center">{error}</div>}

      {!loading && !error && posts.length === 0 && (
        <div className="py-16 text-center text-slate-400 flex flex-col items-center gap-2">
          <BookOpen className="w-10 h-10" />
          {t('blog.noPosts')}
        </div>
      )}

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
        {posts.map(p => (
          <a
            key={p.slug}
            href={`/blog/${p.slug}`}
            onClick={navigate(`/blog/${p.slug}`)}
            className="group bg-white rounded-md border border-stone-300 overflow-hidden hover:border-emerald-800 transition-colors flex flex-col"
          >
            {p.coverImage && (
              <img src={p.coverImage} alt="" loading="lazy" className="w-full aspect-[16/9] object-cover bg-stone-100" />
            )}
            <div className="p-5 flex-1 flex flex-col gap-2">
              <div className="text-xs text-stone-500">{formatDate(p.publishedAt)}</div>
              <h2 className="font-semibold text-stone-900 leading-snug group-hover:text-emerald-800">{p.title}</h2>
              {p.excerpt && <p className="text-sm text-stone-600 line-clamp-3">{p.excerpt}</p>}
              <span className="mt-auto pt-2 text-sm font-semibold text-emerald-800 inline-flex items-center gap-1">
                {t('blog.readMore')} <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </div>
          </a>
        ))}
      </div>

      {posts.length < total && (
        <div className="text-center">
          <button
            type="button"
            onClick={() => load(posts.length, langFilter)}
            disabled={loading}
            className="px-5 py-2.5 rounded-md border border-stone-300 bg-white hover:bg-stone-50 text-stone-800 text-sm font-semibold disabled:opacity-50"
          >
            {loading ? t('blog.loading') : t('blog.loadMore')}
          </button>
        </div>
      )}
      {loading && posts.length === 0 && <div className="text-center text-slate-400 text-sm">{t('blog.loading')}</div>}
    </div>
  );
}

function setMeta(name, content) {
  let tag = document.querySelector(`meta[name="${name}"]`);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute('name', name);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', content);
}

function PostView({ slug, navigate }) {
  const { t } = useLanguage();
  const [post, setPost] = useState(null);
  const [state, setState] = useState('loading');

  useEffect(() => {
    let alive = true;
    setState('loading');
    api.getBlogPost(slug)
      .then(p => {
        if (!alive) return;
        setPost(p);
        setState('ready');
        document.title = p.seoTitle || `${p.title} | ${t('landing.arhatpro')}`;
        if (p.seoDescription || p.excerpt) setMeta('description', p.seoDescription || p.excerpt);
      })
      .catch(() => { if (alive) setState('missing'); });
    return () => { alive = false; };
  }, [slug, t]);

  const back = (
    <a href="/blog" onClick={navigate('/blog')} className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-800 hover:underline">
      <ArrowLeft className="w-4 h-4" /> {t('blog.allPosts')}
    </a>
  );

  if (state === 'loading') return <div className="text-center text-slate-400 text-sm py-16">{t('blog.loading')}</div>;
  if (state === 'missing') {
    return (
      <div className="py-16 text-center space-y-4">
        <div className="text-slate-500">{t('blog.notFound')}</div>
        {back}
      </div>
    );
  }

  return (
    <article className="max-w-3xl mx-auto space-y-6">
      {back}
      <header className="space-y-3">
        <h1 className="font-serif text-3xl sm:text-4xl text-stone-900 leading-tight">{post.title}</h1>
        <div className="flex flex-wrap items-center gap-4 text-xs text-stone-500">
          {post.publishedAt && <span className="inline-flex items-center gap-1"><Calendar className="w-3.5 h-3.5" />{formatDate(post.publishedAt)}</span>}
          {post.authorName && <span className="inline-flex items-center gap-1"><User className="w-3.5 h-3.5" />{post.authorName}</span>}
        </div>
        {post.excerpt && <p className="text-lg text-stone-600 leading-relaxed">{post.excerpt}</p>}
      </header>
      {post.coverImage && <img src={post.coverImage} alt="" className="w-full rounded-md border border-stone-200" />}
      <div className="bg-white rounded-md border border-stone-200 p-5 sm:p-8">
        <Markdown source={post.body} />
      </div>
      <div className="rounded-md border-2 border-emerald-800 bg-white p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="font-semibold text-lg text-stone-900">{t('blog.ctaTitle')}</div>
          <div className="text-sm text-stone-600">{t('blog.ctaText')}</div>
        </div>
        <a href="/" className="shrink-0 inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-md bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold">
          {t('blog.tryFree')} <ArrowRight className="w-4 h-4" />
        </a>
      </div>
      {back}
    </article>
  );
}
