import React, { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { api } from '../api';
import { useLanguage } from '../context/LanguageContext';

const COUNT = 3;
const BLOG_HOME = '/blog';

const formatDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

// Home page: the newest blog posts, with a link to the whole blog. Shows nothing until there is a post.
export default function LatestPosts() {
  const { t, language } = useLanguage();
  const [posts, setPosts] = useState([]);

  // Newest posts in the reader's language; any language when there are none in it
  useEffect(() => {
    let alive = true;
    api.getBlogPosts({ limit: COUNT, offset: 0, lang: language })
      .then(res => (res.posts?.length ? res : api.getBlogPosts({ limit: COUNT, offset: 0 })))
      .then(res => { if (alive) setPosts(res.posts || []); })
      .catch(() => { /* the home page works without the blog */ });
    return () => { alive = false; };
  }, [language]);

  if (!posts.length) return null;

  return (
    <section id="blog" className="py-20 bg-slate-900 border-t border-slate-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-2">
            <span className="text-xs font-black uppercase tracking-wider text-emerald-400 bg-emerald-950/60 px-3 py-1 rounded-full border border-emerald-800/60">
              {t('landing.blog')}
            </span>
            <h2 className="text-3xl sm:text-4xl font-black text-white tracking-tight">{t('blog.latestTitle')}</h2>
            <p className="text-slate-400 text-sm">{t('blog.subheading')}</p>
          </div>
          <a href={BLOG_HOME} className="inline-flex items-center gap-1.5 text-sm font-bold text-emerald-400 hover:text-emerald-300">
            {t('blog.viewAll')} <ArrowRight className="w-4 h-4" />
          </a>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {posts.map(p => (
            <a
              key={p.slug}
              href={`${BLOG_HOME}/${p.slug}`}
              className="group bg-slate-950 rounded-2xl border border-slate-800 overflow-hidden hover:border-emerald-600 transition-colors flex flex-col"
            >
              {p.coverImage ? (
                <img src={p.coverImage} alt="" loading="lazy" className="w-full aspect-[16/9] object-cover bg-slate-800" />
              ) : (
                <div className="w-full aspect-[16/9] bg-gradient-to-br from-emerald-700 to-teal-800 flex items-center justify-center text-4xl" aria-hidden="true">🌾</div>
              )}
              <div className="p-5 flex-1 flex flex-col gap-2">
                <div className="text-[11px] text-slate-500 font-semibold">{formatDate(p.publishedAt)}</div>
                <h3 className="text-base font-black text-white leading-snug group-hover:text-emerald-400">{p.title}</h3>
                {p.excerpt && <p className="text-sm text-slate-400 line-clamp-3">{p.excerpt}</p>}
                <span className="mt-auto pt-2 text-xs font-bold text-emerald-400 inline-flex items-center gap-1">
                  {t('blog.readMore')} <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}
